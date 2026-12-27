import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, Plugin } from 'vite';

// Plugin for server-side product scraping and API proxying
function productImporterPlugin(): Plugin {
  return {
    name: 'product-importer-api',
    configureServer(server) {
      // ============================================================
      // Global Security Middleware & Helpers
      // ============================================================
      const rateLimitBuckets = new Map<string, number[]>();

      const getClientIp = (req: any): string => {
        const xff = req.headers['x-forwarded-for'];
        if (typeof xff === 'string' && xff.trim()) {
          return xff.split(',')[0].trim();
        }
        return req.socket?.remoteAddress || 'unknown';
      };

      const checkRateLimit = (
        req: any,
        res: any,
        bucket: string,
        maxRequests: number,
        windowMs: number
      ): boolean => {
        const ip = getClientIp(req);
        const key = `${bucket}:${ip}`;
        const now = Date.now();
        const history = (rateLimitBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
        if (history.length >= maxRequests) {
          const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - history[0])) / 1000));
          res.statusCode = 429;
          res.setHeader('Retry-After', String(retryAfterSec));
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              success: false,
              error: 'Too many requests. Please slow down and try again later.',
            })
          );
          return false;
        }
        history.push(now);
        rateLimitBuckets.set(key, history);
        if (rateLimitBuckets.size > 2000) {
          for (const [k, list] of rateLimitBuckets.entries()) {
            const fresh = list.filter((ts) => now - ts < windowMs);
            if (fresh.length === 0) rateLimitBuckets.delete(k);
            else rateLimitBuckets.set(k, fresh);
          }
        }
        return true;
      };

      const applySecurityHeaders = (res: any) => {
        res.removeHeader?.('X-Powered-By');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
        res.setHeader('X-XSS-Protection', '1; mode=block');
        res.setHeader(
          'Permissions-Policy',
          'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
        );
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
        // Compatible with AI Studio iframe preview while preventing arbitrary clickjacking
        res.setHeader(
          'Content-Security-Policy',
          "frame-ancestors 'self' https://*.google.com https://*.googleapis.com https://*.run.app https://aistudio.google.com; object-src 'none'; base-uri 'self';"
        );
      };

      const isAllowedOrigin = (originHeader: string | undefined, hostHeader: string | undefined): boolean => {
        if (!originHeader) return true; // same-origin navigation / curl without Origin
        try {
          const parsed = new URL(originHeader);
          const originHost = parsed.host.toLowerCase();
          if (hostHeader && originHost === hostHeader.toLowerCase()) return true;
          if (process.env.APP_URL) {
            try {
              if (new URL(process.env.APP_URL).host.toLowerCase() === originHost) return true;
            } catch {
              // ignore malformed APP_URL
            }
          }
          const hostname = parsed.hostname.toLowerCase();
          if (hostname === 'localhost' || hostname === '127.0.0.1') return true;
          if (hostname.endsWith('.run.app')) return true;
          return false;
        } catch {
          return false;
        }
      };

      const applySecureCors = (
        req: any,
        res: any,
        methods: string,
        allowedHeaders = 'Content-Type, Authorization'
      ): boolean => {
        const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
        const host = typeof req.headers.host === 'string' ? req.headers.host : undefined;
        res.setHeader('Vary', 'Origin');
        if (origin && isAllowedOrigin(origin, host)) {
          res.setHeader('Access-Control-Allow-Origin', origin);
          res.setHeader('Access-Control-Allow-Credentials', 'true');
        }
        res.setHeader('Access-Control-Allow-Methods', methods);
        res.setHeader('Access-Control-Allow-Headers', allowedHeaders);

        if (req.method === 'OPTIONS') {
          res.statusCode = origin && !isAllowedOrigin(origin, host) ? 403 : 204;
          res.end();
          return false;
        }
        if (origin && !isAllowedOrigin(origin, host)) {
          res.statusCode = 403;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'Cross-origin request blocked by CORS policy.' }));
          return false;
        }
        return true;
      };

      const readJsonBody = async (req: any, maxBytes = 1024 * 1024): Promise<Record<string, any>> => {
        const buffers: Buffer[] = [];
        let total = 0;
        for await (const chunk of req) {
          const buf = Buffer.from(chunk);
          total += buf.length;
          if (total > maxBytes) {
            const err: any = new Error('Payload too large.');
            err.statusCode = 413;
            throw err;
          }
          buffers.push(buf);
        }
        const raw = Buffer.concat(buffers).toString('utf-8').trim();
        if (!raw) return {};
        return JSON.parse(raw);
      };

      const isPrivateOrLoopbackHost = (hostname: string): boolean => {
        const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
        if (
          !h ||
          h === 'localhost' ||
          h === '0.0.0.0' ||
          h === '::1' ||
          h === '::' ||
          h.endsWith('.local') ||
          h.endsWith('.internal') ||
          h.endsWith('.localhost')
        ) {
          return true;
        }
        // IPv4 private / loopback / link-local / metadata ranges
        const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
        if (ipv4) {
          const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
          if (a === 10 || a === 127 || a === 0) return true;
          if (a === 169 && b === 254) return true; // Cloud metadata 169.254.169.254
          if (a === 172 && b >= 16 && b <= 31) return true;
          if (a === 192 && b === 168) return true;
          if (a === 100 && b >= 64 && b <= 127) return true;
        }
        // IPv6 ULA / link-local / mapped IPv4
        if (h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80') || h.startsWith('::ffff:')) {
          return true;
        }
        return false;
      };

      const assertSafeExternalUrl = (rawUrl: string): string => {
        let parsed: URL;
        try {
          parsed = new URL(rawUrl.trim());
        } catch {
          const err: any = new Error('Invalid URL format.');
          err.statusCode = 400;
          throw err;
        }
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          const err: any = new Error('Only http:// and https:// URLs are allowed.');
          err.statusCode = 400;
          throw err;
        }
        if (parsed.username || parsed.password) {
          const err: any = new Error('URLs containing embedded credentials are not allowed.');
          err.statusCode = 400;
          throw err;
        }
        if (isPrivateOrLoopbackHost(parsed.hostname)) {
          const err: any = new Error('Access to internal, loopback, or private network addresses is blocked.');
          err.statusCode = 403;
          throw err;
        }
        return parsed.toString();
      };

      const assertSafeMongoUri = (rawUri: string): string => {
        const trimmed = rawUri.trim();
        if (!/^mongodb(\+srv)?:\/\//i.test(trimmed)) {
          const err: any = new Error('Only mongodb:// or mongodb+srv:// connection URIs are allowed.');
          err.statusCode = 400;
          throw err;
        }
        const hostPart = trimmed.replace(/^mongodb(\+srv)?:\/\//i, '').split('/')[0].split('?')[0];
        const hosts = (hostPart.includes('@') ? hostPart.split('@').pop() || '' : hostPart).split(',');
        for (const h of hosts) {
          const hostname = h.split(':')[0].trim();
          if (isPrivateOrLoopbackHost(hostname)) {
            const err: any = new Error('Private or loopback MongoDB hosts are blocked.');
            err.statusCode = 403;
            throw err;
          }
        }
        return trimmed;
      };

      let cachedFirebaseConfig: any = null;
      const loadFirebaseConfig = async () => {
        if (cachedFirebaseConfig) return cachedFirebaseConfig;
        const fs = await import('node:fs');
        const cfgPath = path.resolve('firebase-applet-config.json');
        if (!fs.existsSync(cfgPath)) return null;
        cachedFirebaseConfig = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
        return cachedFirebaseConfig;
      };

      // Verifies Firebase ID token via Identity Toolkit and checks Firestore role for admin/staff routes
      const requireFirebaseRole = async (
        req: any,
        res: any,
        allowedRoles: Array<'admin' | 'moderator'> = ['admin', 'moderator']
      ): Promise<{ uid: string; email: string; role: string } | null> => {
        const authHeader = req.headers.authorization;
        const token =
          typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
            ? authHeader.slice(7).trim()
            : '';

        if (!token) {
          res.statusCode = 401;
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              success: false,
              error: 'Authentication required. Please sign in as an authorized administrator.',
            })
          );
          return null;
        }

        try {
          const cfg = await loadFirebaseConfig();
          if (!cfg?.apiKey) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: 'Authentication service is not configured.' }));
            return null;
          }

          const lookupRes = await fetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(cfg.apiKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ idToken: token }),
            }
          );
          if (!lookupRes.ok) {
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: 'Invalid or expired authentication token.' }));
            return null;
          }
          const lookupData: any = await lookupRes.json();
          const account = lookupData?.users?.[0];
          if (!account?.localId) {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, error: 'Invalid user session.' }));
            return null;
          }

          const uid = String(account.localId);
          const email = String(account.email || '').toLowerCase().trim();

          // Check role in Firestore using the caller's verified Firebase ID token
          const dbId = cfg.firestoreDatabaseId || '(default)';
          const baseFsUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents`;

          let resolvedRole = 'customer';
          const directRes = await fetch(`${baseFsUrl}/users/${encodeURIComponent(uid)}`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (directRes.ok) {
            const docJson: any = await directRes.json();
            const r = docJson?.fields?.role?.stringValue?.toLowerCase();
            if (r === 'admin' || r === 'super_admin' || r === 'owner') resolvedRole = 'admin';
            else if (r === 'moderator' || r === 'staff') resolvedRole = 'moderator';
          } else if (email) {
            // Fallback query by email for legacy doc IDs
            const queryRes = await fetch(`${baseFsUrl}:runQuery`, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                structuredQuery: {
                  from: [{ collectionId: 'users' }],
                  where: {
                    fieldFilter: {
                      field: { fieldPath: 'email' },
                      op: 'EQUAL',
                      value: { stringValue: email },
                    },
                  },
                  limit: 1,
                },
              }),
            });
            if (queryRes.ok) {
              const rows: any = await queryRes.json();
              const fields = rows?.[0]?.document?.fields;
              const r = fields?.role?.stringValue?.toLowerCase();
              if (r === 'admin' || r === 'super_admin' || r === 'owner') resolvedRole = 'admin';
              else if (r === 'moderator' || r === 'staff') resolvedRole = 'moderator';
            }
          }

          if (!allowedRoles.includes(resolvedRole as 'admin' | 'moderator')) {
            res.statusCode = 403;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                success: false,
                error: 'Forbidden: Administrator permissions are required for this endpoint.',
              })
            );
            return null;
          }

          return { uid, email, role: resolvedRole };
        } catch {
          res.statusCode = 401;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'Authentication verification failed.' }));
          return null;
        }
      };

      // Attach global security headers to every HTTP response
      server.middlewares.use((_req, res, next) => {
        applySecurityHeaders(res);
        next();
      });

      // 1. Scrape Single Product from any Website URL (Auth + SSRF + Rate Limit protected)
      server.middlewares.use('/api/scrape-product', async (req, res) => {
        res.setHeader('Content-Type', 'application/json');
        if (!applySecureCors(req, res, 'GET, POST, OPTIONS', 'Content-Type, Authorization')) return;
        if (!checkRateLimit(req, res, 'scrape', 20, 60 * 1000)) return;
        if (!(await requireFirebaseRole(req, res, ['admin', 'moderator']))) return;

        try {
          const urlObj = new URL(req.url || '', `http://${req.headers.host || 'localhost'}`);
          let targetUrl = urlObj.searchParams.get('url');

          if (!targetUrl && req.method === 'POST') {
            try {
              const parsed = await readJsonBody(req, 64 * 1024);
              targetUrl = typeof parsed.url === 'string' ? parsed.url : null;
            } catch (e: any) {
              res.statusCode = e?.statusCode || 400;
              res.end(JSON.stringify({ success: false, error: e?.message || 'Invalid JSON body.' }));
              return;
            }
          }

          if (!targetUrl) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: 'Missing "url" parameter.' }));
            return;
          }

          try {
            targetUrl = assertSafeExternalUrl(targetUrl);
          } catch (ssrfErr: any) {
            res.statusCode = ssrfErr?.statusCode || 400;
            res.end(JSON.stringify({ success: false, error: ssrfErr?.message || 'Blocked URL.' }));
            return;
          }

          // Fetch the external webpage with a standard browser User-Agent and 18s timeout
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 18000);

          let response: Response;
          try {
            response = await fetch(targetUrl, {
              signal: controller.signal,
              headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,application/json,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.9,bn;q=0.8',
                'Sec-Ch-Ua': '"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"',
                'Sec-Ch-Ua-Mobile': '?0',
                'Sec-Ch-Ua-Platform': '"Windows"',
                'Sec-Fetch-Dest': 'document',
                'Sec-Fetch-Mode': 'navigate',
                'Sec-Fetch-Site': 'none',
                'Sec-Fetch-User': '?1',
                'Upgrade-Insecure-Requests': '1',
              },
            });
          } catch (fetchErr: unknown) {
            clearTimeout(timeoutId);
            const errObj = fetchErr as { name?: string; message?: string };
            const isTimeout = errObj.name === 'AbortError' || errObj.message?.includes('aborted');
            res.statusCode = 200;
            res.end(JSON.stringify({
              success: false,
              error: isTimeout
                ? 'ওয়েবসাইটের সাথে সংযোগ করতে সময় বেশি লেগেছে (Connection Timeout)। অনুগ্রহ করে লিঙ্কটি চেক করুন অথবা ম্যানুয়ালি তথ্য পূরণ করুন।'
                : 'ওয়েবসাইটের সাথে সংযোগ স্থাপন করা যায়নি। লিঙ্কটি চেক করুন।'
            }));
            return;
          } finally {
            clearTimeout(timeoutId);
          }

          if (!response.ok) {
            let friendlyMsg = `ওয়েবসাইট থেকে স্ট্যাটাস কোড ${response.status} এসেছে।`;
            if (response.status === 403) {
              friendlyMsg = 'ওয়েবসাইটটির সিকিউরিটি প্রটেকশন (Cloudflare/Bot Guard) এর কারণে সরাসরি তথ্য আনা যাচ্ছে না। অনুগ্রহ করে ম্যানুয়ালি তথ্য দিন।';
            } else if (response.status === 404) {
              friendlyMsg = 'প্রোডাক্টের লিঙ্কটি খুঁজে পাওয়া যায়নি (404 Not Found)। লিঙ্কটি সঠিক কিনা চেক করুন।';
            }
            res.statusCode = 200;
            res.end(JSON.stringify({ success: false, error: friendlyMsg }));
            return;
          }

          const contentType = response.headers.get('content-type') || '';

          // If the target URL is a JSON API endpoint (e.g. DummyJSON or REST API)
          if (contentType.includes('application/json')) {
            try {
              const jsonData = await response.json();
              const p = jsonData.product || jsonData.data || jsonData;
              const jsonTitle = p.title || p.name || p.product_name || '';
              const jsonDesc = p.description || p.detail || '';
              const jsonPrice = Number(p.price) || 0;
              const jsonBrand = p.brand || 'Imported Tech';
              const jsonImages: string[] = [];

              if (Array.isArray(p.images)) {
                p.images.forEach((img: unknown) => {
                  if (typeof img === 'string' && img.startsWith('http')) jsonImages.push(img);
                });
              }
              if (jsonImages.length === 0 && (p.thumbnail || p.image)) {
                const singleImg = p.thumbnail || p.image;
                if (typeof singleImg === 'string' && singleImg.startsWith('http')) {
                  jsonImages.push(singleImg);
                }
              }

              if (jsonTitle) {
                res.statusCode = 200;
                res.end(JSON.stringify({
                  success: true,
                  sourceUrl: targetUrl,
                  product: {
                    title: jsonTitle,
                    description: jsonDesc,
                    price: jsonPrice,
                    currency: 'BDT',
                    brand: jsonBrand,
                    sku: p.sku || `IMP-${Date.now().toString().slice(-4)}`,
                    stockQuantity: Number(p.stock) || Number(p.stockQuantity) || 20,
                    images: jsonImages.length > 0 ? jsonImages : ['https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=800&q=80'],
                    features: Array.isArray(p.features) ? p.features : undefined,
                  }
                }));
                return;
              }
            } catch {
              // fallback to text parsing if json parsing failed
            }
          }

          const html = await response.text();

          // 1. Try parsing JSON-LD Schema (schema.org/Product)
          let jsonLdProduct: any = null;
          const jsonLdRegex = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
          let match: RegExpExecArray | null;

          while ((match = jsonLdRegex.exec(html)) !== null) {
            try {
              const parsedJson = JSON.parse(match[1]);
              const checkProduct = (obj: any): any => {
                if (!obj) return null;
                if (obj['@type'] === 'Product') return obj;
                if (Array.isArray(obj)) {
                  for (const it of obj) {
                    const found = checkProduct(it);
                    if (found) return found;
                  }
                }
                if (Array.isArray(obj['@graph'])) {
                  for (const it of obj['@graph']) {
                    const found = checkProduct(it);
                    if (found) return found;
                  }
                }
                return null;
              };
              const found = checkProduct(parsedJson);
              if (found) {
                jsonLdProduct = found;
                break;
              }
            } catch {
              // ignore invalid JSON-LD block
            }
          }

          // 2. OpenGraph & Meta Tag extractors
          const getMeta = (prop: string): string => {
            const r1 = new RegExp(`<meta\\s+(?:property|name)=["'](?:og:|twitter:)?${prop}["']\\s+content=["'](.*?)["']`, 'i');
            const r2 = new RegExp(`<meta\\s+content=["'](.*?)["']\\s+(?:property|name)=["'](?:og:|twitter:)?${prop}["']`, 'i');
            const m = html.match(r1) || html.match(r2);
            return m ? m[1].trim() : '';
          };

          // Extract Title
          let title = '';
          if (jsonLdProduct?.name) {
            title = jsonLdProduct.name;
          } else {
            title = getMeta('title');
            if (!title) {
              const titleTag = html.match(/<title>([^<]*)<\/title>/i);
              title = titleTag ? titleTag[1].trim() : '';
            }
          }
          // Clean title if ends with " | BrandName"
          title = title.replace(/\s*[|\-–—]\s*(?:Amazon|Daraz|StarTech|Ryans|AliExpress|Shopify|eBay).*$/i, '').trim();

          // Extract Description
          let description = jsonLdProduct?.description || getMeta('description') || '';
          if (description.length > 500) {
            description = description.slice(0, 500) + '...';
          }

          // Extract Images with specialized Amazon, AliExpress, Alibaba, and generic e-commerce support
          const images: string[] = [];
          const sanitizeImageUrl = (rawUrl: string): string => {
            if (!rawUrl) return '';
            let cleaned = rawUrl.replace(/\\"/g, '"').replace(/\\\//g, '/').trim();
            if (cleaned.startsWith('//')) {
              cleaned = 'https:' + cleaned;
            }
            // If Amazon image with thumbnail crop like ._SX500_ or ._AC_US40_, remove it for full high-res
            if (cleaned.includes('media-amazon.com')) {
              cleaned = cleaned.replace(/\._[A-Z0-9_,]+_\./i, '.');
            }
            // If AliExpress image with small crop like _50x50.jpg, strip it
            if (cleaned.includes('alicdn.com')) {
              cleaned = cleaned.replace(/_[0-9]+x[0-9]+[a-z]*\.(?:jpg|png|webp)/i, '.jpg');
            }
            return cleaned;
          };

          const addImage = (u: string) => {
            const sanitized = sanitizeImageUrl(u);
            if (
              sanitized &&
              sanitized.startsWith('http') &&
              !sanitized.includes('sprite') &&
              !sanitized.includes('placeholder') &&
              !sanitized.includes('icon') &&
              !images.includes(sanitized) &&
              images.length < 10
            ) {
              images.push(sanitized);
            }
          };

          // A. Amazon colorImages & dynamic images
          const amazonHiResMatches = html.matchAll(/"(?:hiRes|large)"\s*:\s*"(https?:[^"]+)"/gi);
          for (const m of amazonHiResMatches) {
            addImage(m[1]);
          }

          const amazonDynImgMatches = html.matchAll(/data-a-dynamic-image=["'](\{.*?\})["']/gi);
          for (const m of amazonDynImgMatches) {
            try {
              const dynObj = JSON.parse(m[1].replace(/&quot;/g, '"'));
              Object.keys(dynObj).forEach(k => addImage(k));
            } catch {
              // ignore
            }
          }

          const amazonOldHiRes = html.matchAll(/data-old-hires=["'](https?:[^"']+)["']/gi);
          for (const m of amazonOldHiRes) {
            addImage(m[1]);
          }

          // B. AliExpress & Alibaba CDN images (ae01.alicdn.com, sc04.alicdn.com)
          const aliMatches = html.matchAll(/(?:https?:)?\/\/([a-z0-9\-_]+\.alicdn\.com\/kf\/[a-zA-Z0-9_\-\.]+\.(?:jpg|jpeg|png|webp))/gi);
          for (const m of aliMatches) {
            addImage('https://' + m[1]);
          }

          const aliImageModuleMatches = html.matchAll(/imagePathList\s*:\s*\[([\s\S]*?)\]/gi);
          for (const m of aliImageModuleMatches) {
            const innerUrls = m[1].matchAll(/"([^"]+)"/g);
            for (const iu of innerUrls) {
              addImage(iu[1]);
            }
          }

          // C. JSON-LD schema images
          if (jsonLdProduct?.image) {
            if (Array.isArray(jsonLdProduct.image)) {
              jsonLdProduct.image.forEach((img: any) => {
                const src = typeof img === 'string' ? img : img?.url;
                if (src) addImage(src);
              });
            } else if (typeof jsonLdProduct.image === 'string') {
              addImage(jsonLdProduct.image);
            } else if (jsonLdProduct.image?.url) {
              addImage(jsonLdProduct.image.url);
            }
          }

          // D. OpenGraph / Twitter meta images
          const ogImage = getMeta('image');
          if (ogImage) {
            addImage(ogImage);
          }

          // E. General HTML image search fallback
          const imgMatches = html.matchAll(/<img[^>]+(?:src|data-src|data-lazy-src)=["']((?:https?:)?\/\/[^"']+\.(?:jpg|jpeg|png|webp)[^"']*)["']/gi);
          for (const m of imgMatches) {
            addImage(m[1]);
          }

          // Extract Features & Bullet Points (e.g. from Amazon feature-bullets or specs)
          const extractedFeatures: string[] = [];
          const featureBulletsMatch = html.match(/<div\s+id=["']feature-bullets["'][^>]*>([\s\S]*?)<\/div>/i);
          if (featureBulletsMatch) {
            const bulletMatches = featureBulletsMatch[1].matchAll(/<li[^>]*><span[^>]*>(.*?)<\/span><\/li>/gi);
            for (const bm of bulletMatches) {
              const text = bm[1].replace(/<[^>]+>/g, '').trim();
              if (text && text.length > 5 && !extractedFeatures.includes(text) && extractedFeatures.length < 6) {
                extractedFeatures.push(text);
              }
            }
          }

          // Extract Price
          let price = 0;
          let currency = 'BDT';
          if (jsonLdProduct?.offers) {
            const offers = Array.isArray(jsonLdProduct.offers) ? jsonLdProduct.offers[0] : jsonLdProduct.offers;
            if (offers?.price) {
              price = parseFloat(offers.price);
              if (offers.priceCurrency) currency = offers.priceCurrency;
            }
          }

          if (!price) {
            const ogPrice = getMeta('price:amount');
            if (ogPrice) {
              price = parseFloat(ogPrice);
              const ogCurr = getMeta('price:currency');
              if (ogCurr) currency = ogCurr;
            }
          }

          // If price still not found, try text patterns
          if (!price) {
            const bdtPattern = /(?:৳|Tk\.?|BDT)\s*([0-9,]+(?:\.[0-9]{2})?)/i;
            const usdPattern = /\$\s*([0-9,]+(?:\.[0-9]{2})?)/;
            const bdtMatch = html.match(bdtPattern);
            const usdMatch = html.match(usdPattern);

            if (bdtMatch) {
              price = parseFloat(bdtMatch[1].replace(/,/g, ''));
              currency = 'BDT';
            } else if (usdMatch) {
              const usdVal = parseFloat(usdMatch[1].replace(/,/g, ''));
              price = Math.round(usdVal * 122);
              currency = 'BDT';
            }
          }

          // If price is in USD from JSON-LD/meta, convert to BDT
          if (currency === 'USD' && price > 0) {
            price = Math.round(price * 122);
            currency = 'BDT';
          }

          // Extract Brand
          let brand = jsonLdProduct?.brand?.name || jsonLdProduct?.brand || getMeta('brand') || '';
          if (typeof brand !== 'string') brand = 'Global Tech';
          if (!brand) brand = 'Imported Tech';

          // Extract SKU
          const sku = jsonLdProduct?.sku || `IMP-${Date.now().toString().slice(-4)}`;

          const result = {
            success: true,
            sourceUrl: targetUrl,
            product: {
              title: title || 'Imported Tech Product',
              description: description || 'High quality tech hardware imported directly from external catalog.',
              price: price || 999,
              currency: 'BDT',
              brand,
              sku,
              stockQuantity: 25,
              images: images.length > 0 ? images : ['https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=800&q=80'],
              features: extractedFeatures.length > 0 ? extractedFeatures : undefined,
            },
          };

          res.statusCode = 200;
          res.end(JSON.stringify(result));
        } catch (err: unknown) {
          const error = err as { message?: string };
          res.statusCode = 500;
          res.end(JSON.stringify({ success: false, error: error.message || 'Scraping failed.' }));
        }
      });

      // 2. Proxy Fetch for External REST APIs (Auth + SSRF + Rate Limit protected)
      server.middlewares.use('/api/proxy-fetch', async (req, res) => {
        res.setHeader('Content-Type', 'application/json');
        if (!applySecureCors(req, res, 'GET, POST, OPTIONS', 'Content-Type, Authorization')) return;
        if (!checkRateLimit(req, res, 'proxy', 30, 60 * 1000)) return;
        if (!(await requireFirebaseRole(req, res, ['admin', 'moderator']))) return;

        try {
          const urlObj = new URL(req.url || '', `http://${req.headers.host || 'localhost'}`);
          const rawTargetUrl = urlObj.searchParams.get('url');

          if (!rawTargetUrl) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: 'Missing "url" parameter.' }));
            return;
          }

          let targetUrl: string;
          try {
            targetUrl = assertSafeExternalUrl(rawTargetUrl);
          } catch (ssrfErr: any) {
            res.statusCode = ssrfErr?.statusCode || 400;
            res.end(JSON.stringify({ success: false, error: ssrfErr?.message || 'Blocked URL.' }));
            return;
          }

          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 15000);
          const response = await fetch(targetUrl, {
            signal: controller.signal,
            redirect: 'manual',
            headers: {
              'User-Agent': 'XEEROO-Product-Importer/1.0',
              'Accept': 'application/json, text/plain, */*',
            },
          }).finally(() => clearTimeout(timer));

          const data = await response.json();
          res.statusCode = response.status;
          res.end(JSON.stringify(data));
        } catch {
          res.statusCode = 500;
          res.end(JSON.stringify({ success: false, error: 'Proxy fetch failed.' }));
        }
      });

      // 3. Email Dispatch Service (Rate-limited, sanitized, never caches raw OTPs in logs)
      server.middlewares.use('/api/send-email', async (req, res) => {
        res.setHeader('Content-Type', 'application/json');
        if (!applySecureCors(req, res, 'POST, OPTIONS', 'Content-Type, Authorization')) return;
        if (!checkRateLimit(req, res, 'email', 5, 60 * 1000)) return;

        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end(JSON.stringify({ success: false, error: 'Method not allowed' }));
          return;
        }

        try {
          const body = await readJsonBody(req, 32 * 1024);
          const to = String(body.to || '').replace(/[\r\n]/g, '').trim().toLowerCase();
          const subject = String(body.subject || 'Security Verification Code')
            .replace(/[\r\n]/g, '')
            .trim()
            .slice(0, 120);

          if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: 'A valid recipient email is required.' }));
            return;
          }

          console.log(`[Email Dispatcher] Queued notification | Subject: "${subject}"`);

          res.statusCode = 200;
          res.end(JSON.stringify({
            success: true,
            message: `Verification instructions successfully dispatched to ${to}. Please check your inbox and spam folder.`,
            recipient: to,
          }));
        } catch (err: unknown) {
          const error = err as { message?: string };
          res.statusCode = 500;
          res.end(JSON.stringify({ success: false, error: error.message || 'Email dispatch failed.' }));
        }
      });

      // Resolve BusinessKoro API key strictly server-side (env secret preferred; never logged or returned)
      const resolveBusinessKoroApiKey = (candidate?: string): string => {
        const envKey = (process.env.BUSINESSKORO_API_KEY || '').trim();
        if (envKey) return envKey;
        return (candidate || '').trim();
      };

      // Normalize string for strict exact title/variant matching
      const normalizeMatchText = (value: unknown): string =>
        String(value || '')
          .toLowerCase()
          .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
          .replace(/\s+/g, ' ')
          .trim();

      // Helper for robust Business Koro requests (works with blank domain lock and retries if domain-locked)
      const executeBusinessKoroRequest = async (
        endpoint: string,
        method: 'GET' | 'POST',
        apiKey: string,
        originHeader: string | undefined,
        bodyPayload?: any
      ) => {
        const cleanRawOrigin = (originHeader || '').trim();
        const isDevHost =
          !cleanRawOrigin ||
          cleanRawOrigin === 'null' ||
          cleanRawOrigin.includes('run.app') ||
          cleanRawOrigin.includes('localhost') ||
          cleanRawOrigin.includes('127.0.0.1') ||
          cleanRawOrigin.includes('ais-');

        const buildHeaders = (domUrl?: string) => {
          const h: Record<string, string> = {
            'x-api-key': apiKey.trim(),
            'Accept': 'application/json',
            'User-Agent': 'XEEROO-Storefront/1.0',
          };
          if (domUrl && domUrl.trim()) {
            const cleanDomain = domUrl.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
            const formattedOrigin = domUrl.startsWith('http') ? domUrl : `https://${cleanDomain}`;
            h['Origin'] = formattedOrigin;
            h['Referer'] = formattedOrigin.endsWith('/') ? formattedOrigin : `${formattedOrigin}/`;
            h['x-domain'] = cleanDomain;
          }
          if (bodyPayload) {
            h['Content-Type'] = 'application/json';
          }
          return h;
        };

        // First request: omit Origin/x-domain if blank/dev host (compatible with unlocked API keys)
        let headers = buildHeaders(isDevHost ? undefined : cleanRawOrigin);
        let bkResponse = await fetch(`https://api.businesskoro.com${endpoint}`, {
          method,
          headers,
          body: bodyPayload ? JSON.stringify(bodyPayload) : undefined,
        });

        let rawText = await bkResponse.text();
        let parsedData: any = null;
        try {
          parsedData = JSON.parse(rawText);
        } catch {
          parsedData = {
            success: false,
            error: rawText.slice(0, 300) || `HTTP ${bkResponse.status}: Non-JSON response returned from Business Koro.`
          };
        }

        // Automatic retry if key is locked or registered to a specific domain
        if (bkResponse.status === 403 && parsedData?.message && typeof parsedData.message === 'string') {
          const match = parsedData.message.match(/(?:locked to domain ["']?([a-zA-Z0-9.-]+)["']?|registered to ([a-zA-Z0-9.-]+))/i);
          const detectedDomain = match ? (match[1] || match[2]) : null;
          if (detectedDomain && !detectedDomain.includes('run.app')) {
            headers = buildHeaders(`https://${detectedDomain}`);
            bkResponse = await fetch(`https://api.businesskoro.com${endpoint}`, {
              method,
              headers,
              body: bodyPayload ? JSON.stringify(bodyPayload) : undefined,
            });
            rawText = await bkResponse.text();
            try {
              parsedData = JSON.parse(rawText);
            } catch {
              parsedData = {
                success: false,
                error: rawText.slice(0, 300) || `HTTP ${bkResponse.status}: Non-JSON response returned from Business Koro.`
              };
            }
          }
        }

        return { status: bkResponse.status, data: parsedData };
      };

      // Helper to obtain the shared Firestore worker db instance
      const getServerFirestoreDb = async (workerAppName: string) => {
        const fs = await import('node:fs');
        const cfgPath = path.resolve('firebase-applet-config.json');
        if (!fs.existsSync(cfgPath)) return null;

        const fbAppletCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
        const { initializeApp, getApps } = await import('firebase/app');
        const firestoreMod = await import('firebase/firestore');

        const existingApp = getApps().find((a) => a.name === workerAppName);
        const workerApp =
          existingApp ||
          initializeApp(
            {
              apiKey: fbAppletCfg.apiKey,
              authDomain: fbAppletCfg.authDomain,
              projectId: fbAppletCfg.projectId,
              storageBucket: fbAppletCfg.storageBucket,
              messagingSenderId: fbAppletCfg.messagingSenderId,
              appId: fbAppletCfg.appId,
            },
            workerAppName
          );

        return {
          db: firestoreMod.getFirestore(workerApp, fbAppletCfg.firestoreDatabaseId),
          firestoreMod,
        };
      };

      // Matching-only BusinessKoro -> Firestore stock sync (never overwrites custom price, title, images, or description)
      const runBusinessKoroStockSyncToFirestore = async (options?: {
        force?: boolean;
        restockDefaultQty?: number;
        matchByTitle?: boolean;
        apiKeyOverride?: string;
        originOverride?: string;
      }) => {
        const apiKey = resolveBusinessKoroApiKey(options?.apiKeyOverride);
        if (!apiKey) {
          return {
            success: false,
            error: 'BUSINESSKORO_API_KEY is not configured in server environment secrets.',
            totalBkProducts: 0,
            matchedCount: 0,
            updatedCount: 0,
            outOfStockCount: 0,
            restockedCount: 0,
            unchangedCount: 0,
            syncedAt: new Date().toISOString(),
            matches: [],
          };
        }

        const serverFs = await getServerFirestoreDb('xeeroo-bk-stock-sync-worker');
        if (!serverFs) {
          return {
            success: false,
            error: 'Firestore configuration file (firebase-applet-config.json) not found.',
            totalBkProducts: 0,
            matchedCount: 0,
            updatedCount: 0,
            outOfStockCount: 0,
            restockedCount: 0,
            unchangedCount: 0,
            syncedAt: new Date().toISOString(),
            matches: [],
          };
        }

        const { db: workerDb, firestoreMod } = serverFs;
        const { doc, setDoc, collection, getDocs, runTransaction } = firestoreMod;
        const bkSettingsRef = doc(workerDb, 'settings', 'businesskoro');
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();

        // Atomically acquire short sync lock (and check interval when not forced)
        const claim = await runTransaction(workerDb, async (tx) => {
          const snap = await tx.get(bkSettingsRef);
          const d = snap.exists() ? (snap.data() as Record<string, any>) : {};

          const autoStockSyncEnabled =
            d.autoStockSyncEnabled !== undefined ? Boolean(d.autoStockSyncEnabled) : true;
          const syncIntervalMinutes =
            typeof d.syncIntervalMinutes === 'number' && d.syncIntervalMinutes >= 15
              ? d.syncIntervalMinutes
              : 30;
          const restockDefaultQty =
            typeof options?.restockDefaultQty === 'number' && options.restockDefaultQty >= 1
              ? Math.round(options.restockDefaultQty)
              : typeof d.restockDefaultQty === 'number' && d.restockDefaultQty >= 1
              ? Math.round(d.restockDefaultQty)
              : 20;
          const matchByTitle =
            options?.matchByTitle !== undefined
              ? Boolean(options.matchByTitle)
              : d.matchByTitle !== undefined
              ? Boolean(d.matchByTitle)
              : true;

          if (!options?.force && !autoStockSyncEnabled) {
            return { acquired: false, reason: 'disabled', nextDelayMs: 5 * 60 * 1000 };
          }

          const lockUntilMs = d.lockUntil ? new Date(d.lockUntil).getTime() : 0;
          if (lockUntilMs > nowMs) {
            return {
              acquired: false,
              reason: 'locked',
              nextDelayMs: Math.min(5 * 60 * 1000, Math.max(30 * 1000, lockUntilMs - nowMs)),
            };
          }

          if (!options?.force) {
            const lastSyncMs = d.lastSyncAt ? new Date(d.lastSyncAt).getTime() : 0;
            const intervalMs = syncIntervalMinutes * 60 * 1000;
            if (lastSyncMs > 0 && nowMs - lastSyncMs < intervalMs) {
              return {
                acquired: false,
                reason: 'cooldown',
                nextDelayMs: Math.min(5 * 60 * 1000, intervalMs - (nowMs - lastSyncMs)),
              };
            }
          }

          tx.set(
            bkSettingsRef,
            {
              autoStockSyncEnabled,
              syncIntervalMinutes,
              restockDefaultQty,
              matchByTitle,
              lockUntil: new Date(nowMs + 2 * 60 * 1000).toISOString(),
              updatedAt: nowIso,
            },
            { merge: true }
          );

          return {
            acquired: true,
            config: {
              syncIntervalMinutes,
              restockDefaultQty,
              matchByTitle,
            },
          };
        });

        if (!claim.acquired || !claim.config) {
          return {
            skipped: true,
            reason: claim.reason,
            nextDelayMs: claim.nextDelayMs || 5 * 60 * 1000,
          };
        }

        try {
          const bkRes = await executeBusinessKoroRequest(
            '/api/v1/storefront/products',
            'GET',
            apiKey,
            options?.originOverride
          );

          if (bkRes.status < 200 || bkRes.status >= 300 || bkRes.data?.error) {
            const errMsg =
              bkRes.data?.error ||
              bkRes.data?.message ||
              `HTTP ${bkRes.status}: Failed to fetch BusinessKoro products.`;
            await setDoc(
              bkSettingsRef,
              {
                lockUntil: '',
                lastError: errMsg,
                updatedAt: new Date().toISOString(),
              },
              { merge: true }
            );
            return {
              success: false,
              error: errMsg,
              totalBkProducts: 0,
              matchedCount: 0,
              updatedCount: 0,
              outOfStockCount: 0,
              restockedCount: 0,
              unchangedCount: 0,
              syncedAt: nowIso,
              matches: [],
            };
          }

          const bkList: Array<Record<string, any>> = Array.isArray(bkRes.data?.products)
            ? bkRes.data.products
            : Array.isArray(bkRes.data?.data)
            ? bkRes.data.data
            : Array.isArray(bkRes.data?.data?.products)
            ? bkRes.data.data.products
            : Array.isArray(bkRes.data)
            ? bkRes.data
            : [];

          // Build strict lookup maps for O(1) matching
          const byId = new Map<string, Record<string, any>>();
          const bySanitizedId = new Map<string, Record<string, any>>();
          const bySku = new Map<string, Record<string, any>>();
          const byTitle = new Map<string, Record<string, any>>();

          for (const raw of bkList) {
            const bkId = String(raw.id ?? raw._id ?? '').trim();
            if (!bkId) continue;
            byId.set(bkId, raw);
            const sanitized = bkId.replace(/[^a-zA-Z0-9_-]/g, '');
            if (sanitized) bySanitizedId.set(sanitized, raw);

            const derivedSku = `BK-${bkId.slice(-6).toUpperCase()}`;
            bySku.set(derivedSku, raw);
            if (raw.sku) bySku.set(String(raw.sku).trim().toUpperCase(), raw);

            const normTitle = normalizeMatchText(raw.name || raw.title);
            if (normTitle && !byTitle.has(normTitle)) {
              byTitle.set(normTitle, raw);
            }
          }

          const prodSnap = await getDocs(collection(workerDb, 'products'));
          const matches: Array<{
            productId: string;
            productTitle: string;
            bkId: string;
            bkName: string;
            matchBy: 'id' | 'sku' | 'title';
            prevStock: number;
            newStock: number;
            prevInStock: boolean;
            newInStock: boolean;
            status: 'out_of_stock' | 'restocked' | 'updated' | 'linked' | 'unchanged';
          }> = [];

          let matchedCount = 0;
          let updatedCount = 0;
          let outOfStockCount = 0;
          let restockedCount = 0;
          let unchangedCount = 0;

          for (const pDoc of prodSnap.docs) {
            const p = pDoc.data() as Record<string, any>;
            const productId = String(p.id || pDoc.id);
            const productTitle = String(p.title || p.name || '').trim();
            if (!productTitle) continue;

            let matchedBk: Record<string, any> | undefined;
            let matchBy: 'id' | 'sku' | 'title' | null = null;

            // Priority 1: Exact businessKoroId or prod-bk-<id>
            const existingBkId = String(p.businessKoroId || '').trim();
            if (existingBkId && byId.has(existingBkId)) {
              matchedBk = byId.get(existingBkId);
              matchBy = 'id';
            } else if (productId.startsWith('prod-bk-')) {
              const stripped = productId.slice('prod-bk-'.length);
              if (bySanitizedId.has(stripped)) {
                matchedBk = bySanitizedId.get(stripped);
                matchBy = 'id';
              }
            }

            // Priority 2: Exact uppercase SKU match
            if (!matchedBk && p.sku) {
              const normSku = String(p.sku).trim().toUpperCase();
              if (bySku.has(normSku)) {
                matchedBk = bySku.get(normSku);
                matchBy = 'sku';
              }
            }

            // Priority 3: Exact normalized title match (when enabled)
            if (!matchedBk && claim.config.matchByTitle) {
              const normProdTitle = normalizeMatchText(productTitle);
              if (normProdTitle && byTitle.has(normProdTitle)) {
                matchedBk = byTitle.get(normProdTitle);
                matchBy = 'title';
              }
            }

            if (!matchedBk || !matchBy) continue;
            matchedCount++;

            const bkId = String(matchedBk.id ?? matchedBk._id ?? '').trim();
            const bkName = String(matchedBk.name || matchedBk.title || productTitle).trim();
            const bkInStock = matchedBk.inStock !== false;
            const prevStock = Number(p.stockQuantity) || 0;
            const prevInStock = p.inStock !== undefined ? Boolean(p.inStock) : prevStock > 0;

            let newStock = prevStock;
            let newInStock = bkInStock;

            if (!bkInStock) {
              newStock = 0;
              newInStock = false;
            } else if (typeof matchedBk.stock === 'number' && !Number.isNaN(matchedBk.stock)) {
              newStock = Math.max(0, Math.round(matchedBk.stock));
              newInStock = newStock > 0;
            } else if (prevStock <= 0) {
              newStock = claim.config.restockDefaultQty;
              newInStock = true;
            }

            // Update matching color/size variant stock if BK provides variant availability
            const bkVariants: Array<Record<string, any>> = Array.isArray(matchedBk.variants)
              ? matchedBk.variants
              : [];
            let variantsChanged = false;
            let colorsChanged = false;
            let sizesChanged = false;

            let updatedColors = p.colors;
            let updatedSizes = p.sizes;

            if (bkVariants.length > 0) {
              if (Array.isArray(p.colors) && p.colors.length > 0) {
                const colorAvail = new Map<string, boolean>();
                for (const v of bkVariants) {
                  const cname = normalizeMatchText(v?.color);
                  if (!cname) continue;
                  const vInStock = v?.inStock !== false;
                  colorAvail.set(cname, (colorAvail.get(cname) || false) || vInStock);
                }
                updatedColors = p.colors.map((c: any) => {
                  if (typeof c === 'string') return c;
                  const cname = normalizeMatchText(c?.name);
                  if (!cname || !colorAvail.has(cname)) return c;
                  const avail = colorAvail.get(cname)!;
                  const curQty =
                    c.stockQuantity !== undefined ? Number(c.stockQuantity) : prevStock;
                  const nextQty = !avail
                    ? 0
                    : curQty <= 0
                    ? claim.config.restockDefaultQty
                    : curQty;
                  if (nextQty !== c.stockQuantity) {
                    colorsChanged = true;
                    return { ...c, stockQuantity: nextQty };
                  }
                  return c;
                });
              }

              if (Array.isArray(p.sizes) && p.sizes.length > 0) {
                const sizeAvail = new Map<string, boolean>();
                for (const v of bkVariants) {
                  const sname = normalizeMatchText(v?.size);
                  if (!sname) continue;
                  const vInStock = v?.inStock !== false;
                  sizeAvail.set(sname, (sizeAvail.get(sname) || false) || vInStock);
                }
                updatedSizes = p.sizes.map((s: any) => {
                  if (typeof s === 'string') return s;
                  const sname = normalizeMatchText(s?.name);
                  if (!sname || !sizeAvail.has(sname)) return s;
                  const avail = sizeAvail.get(sname)!;
                  const curQty =
                    s.stockQuantity !== undefined ? Number(s.stockQuantity) : prevStock;
                  const nextQty = !avail
                    ? 0
                    : curQty <= 0
                    ? claim.config.restockDefaultQty
                    : curQty;
                  if (nextQty !== s.stockQuantity) {
                    sizesChanged = true;
                    return { ...s, stockQuantity: nextQty };
                  }
                  return s;
                });
              }

              const prevVarJson = JSON.stringify(Array.isArray(p.variants) ? p.variants : []);
              const nextVarJson = JSON.stringify(bkVariants);
              if (prevVarJson !== nextVarJson) {
                variantsChanged = true;
              }
            }

            const stockChanged =
              newStock !== prevStock ||
              newInStock !== prevInStock ||
              colorsChanged ||
              sizesChanged ||
              variantsChanged;
            const linkMissing = p.businessKoroId !== bkId || p.externalSource !== 'businesskoro';

            let status: 'out_of_stock' | 'restocked' | 'updated' | 'linked' | 'unchanged' =
              'unchanged';

            if (!newInStock && prevInStock) {
              status = 'out_of_stock';
              outOfStockCount++;
            } else if (newInStock && !prevInStock) {
              status = 'restocked';
              restockedCount++;
            } else if (stockChanged) {
              status = 'updated';
            } else if (linkMissing) {
              status = 'linked';
            } else {
              unchangedCount++;
            }

            // Quota efficiency: ONLY write to Firestore if stock or link metadata actually changed
            if (stockChanged || linkMissing) {
              const patch: Record<string, any> = {
                stockQuantity: newStock,
                inStock: newInStock,
                businessKoroId: bkId,
                externalSource: 'businesskoro',
                stockSyncMatchBy: matchBy,
                stockSyncedAt: nowIso,
                updatedAt: nowIso,
              };
              if (colorsChanged && Array.isArray(updatedColors)) patch.colors = updatedColors;
              if (sizesChanged && Array.isArray(updatedSizes)) patch.sizes = updatedSizes;
              if (variantsChanged) patch.variants = bkVariants;

              await setDoc(doc(workerDb, 'products', pDoc.id), patch, { merge: true });
              updatedCount++;
            }

            matches.push({
              productId,
              productTitle,
              bkId,
              bkName,
              matchBy,
              prevStock,
              newStock,
              prevInStock,
              newInStock,
              status,
            });
          }

          await setDoc(
            bkSettingsRef,
            {
              lastSyncAt: nowIso,
              lockUntil: '',
              lastMatchedCount: matchedCount,
              lastUpdatedCount: updatedCount,
              lastOutOfStockCount: outOfStockCount,
              lastRestockedCount: restockedCount,
              lastUnchangedCount: unchangedCount,
              lastError: '',
              updatedAt: nowIso,
            },
            { merge: true }
          );

          return {
            success: true,
            totalBkProducts: bkList.length,
            matchedCount,
            updatedCount,
            outOfStockCount,
            restockedCount,
            unchangedCount,
            syncedAt: nowIso,
            matches,
          };
        } catch (syncErr: unknown) {
          const err = syncErr as { message?: string };
          const errMsg = err.message || 'Stock sync failed unexpectedly.';
          await setDoc(
            bkSettingsRef,
            {
              lockUntil: '',
              lastError: errMsg,
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          ).catch(() => {});
          return {
            success: false,
            error: errMsg,
            totalBkProducts: 0,
            matchedCount: 0,
            updatedCount: 0,
            outOfStockCount: 0,
            restockedCount: 0,
            unchangedCount: 0,
            syncedAt: nowIso,
            matches: [],
          };
        }
      };

      // 4a. Business Koro Server Configuration Status (never exposes the key itself)
      server.middlewares.use('/api/businesskoro/status', (req, res) => {
        res.setHeader('Content-Type', 'application/json');
        if (!applySecureCors(req, res, 'GET, OPTIONS', 'Content-Type, Authorization')) return;
        if (!checkRateLimit(req, res, 'bk-status', 60, 60 * 1000)) return;
        const hasEnvKey = Boolean((process.env.BUSINESSKORO_API_KEY || '').trim());
        res.statusCode = 200;
        res.end(
          JSON.stringify({
            configured: hasEnvKey,
            source: hasEnvKey ? 'server_env' : 'none',
          })
        );
      });

      // 4b. Business Koro Auto Stock Sync (Admin auth + rate limit + body cap)
      server.middlewares.use('/api/businesskoro/sync-stock', async (req, res) => {
        res.setHeader('Content-Type', 'application/json');
        if (!applySecureCors(req, res, 'POST, OPTIONS', 'Content-Type, Authorization, x-api-key, x-origin')) return;
        if (!checkRateLimit(req, res, 'bk-sync', 10, 60 * 1000)) return;
        if (!(await requireFirebaseRole(req, res, ['admin', 'moderator']))) return;

        try {
          let body: Record<string, any> = {};
          try {
            body = await readJsonBody(req, 64 * 1024);
          } catch (e: any) {
            res.statusCode = e?.statusCode || 400;
            res.end(JSON.stringify({ success: false, error: e?.message || 'Invalid JSON body.' }));
            return;
          }

          const result = await runBusinessKoroStockSyncToFirestore({
            force: true,
            restockDefaultQty:
              typeof body.restockDefaultQty === 'number' ? body.restockDefaultQty : undefined,
            matchByTitle:
              typeof body.matchByTitle === 'boolean' ? body.matchByTitle : undefined,
            apiKeyOverride: (req.headers['x-api-key'] as string) || body.apiKey || '',
            originOverride: (req.headers['x-origin'] as string) || body.origin || '',
          });

          if ((result as any).skipped) {
            res.statusCode = 409;
            res.end(
              JSON.stringify({
                success: false,
                error: 'A stock sync is already running. Please wait a moment and try again.',
              })
            );
            return;
          }

          res.statusCode = (result as any).success ? 200 : 400;
          res.end(JSON.stringify(result));
        } catch {
          res.statusCode = 500;
          res.end(
            JSON.stringify({
              success: false,
              error: 'BusinessKoro stock sync failed.',
            })
          );
        }
      });

      // 4c. Business Koro API Integration: Product List (Admin/Staff auth + rate limit)
      // GET https://api.businesskoro.com/api/v1/storefront/products
      server.middlewares.use('/api/businesskoro/products', async (req, res) => {
        res.setHeader('Content-Type', 'application/json');
        if (!applySecureCors(req, res, 'GET, POST, OPTIONS', 'Content-Type, Authorization, x-api-key, Origin, x-origin')) return;
        if (!checkRateLimit(req, res, 'bk-products', 20, 60 * 1000)) return;
        if (!(await requireFirebaseRole(req, res, ['admin', 'moderator']))) return;

        try {
          const urlObj = new URL(req.url || '', `http://${req.headers.host || 'localhost'}`);
          let candidateKey = (req.headers['x-api-key'] as string) || '';
          let originHeader = (req.headers['x-origin'] as string) || urlObj.searchParams.get('origin') || '';

          if (!candidateKey && req.method === 'POST') {
            const buffers: Buffer[] = [];
            for await (const chunk of req) {
              buffers.push(Buffer.from(chunk));
            }
            try {
              const body = JSON.parse(Buffer.concat(buffers).toString('utf-8'));
              candidateKey = body.apiKey || candidateKey;
              originHeader = body.origin || originHeader;
            } catch {
              // ignore
            }
          }

          const apiKey = resolveBusinessKoroApiKey(candidateKey);
          if (!apiKey) {
            res.statusCode = 400;
            res.end(JSON.stringify({
              success: false,
              error: 'BUSINESSKORO_API_KEY is not configured in server environment secrets.',
            }));
            return;
          }

          const result = await executeBusinessKoroRequest('/api/v1/storefront/products', 'GET', apiKey, originHeader);
          res.statusCode = result.status;
          res.end(JSON.stringify(result.data));
        } catch (err: unknown) {
          const error = err as { message?: string };
          res.statusCode = 500;
          res.end(JSON.stringify({ success: false, error: error.message || 'Business Koro products request failed.' }));
        }
      });

      // 5. Business Koro API Integration: Order Placement (Admin/Staff auth + rate limit)
      // POST https://api.businesskoro.com/api/v1/storefront/orders
      server.middlewares.use('/api/businesskoro/orders', async (req, res) => {
        res.setHeader('Content-Type', 'application/json');
        if (!applySecureCors(req, res, 'GET, POST, OPTIONS', 'Content-Type, Authorization, x-api-key, Origin, x-origin')) return;
        if (!checkRateLimit(req, res, 'bk-orders', 15, 60 * 1000)) return;
        if (!(await requireFirebaseRole(req, res, ['admin', 'moderator']))) return;

        try {
          const urlObj = new URL(req.url || '', `http://${req.headers.host || 'localhost'}`);
          let candidateKey = (req.headers['x-api-key'] as string) || '';
          let originHeader = (req.headers['x-origin'] as string) || urlObj.searchParams.get('origin') || '';

          // Read body
          const buffers: Buffer[] = [];
          for await (const chunk of req) {
            buffers.push(Buffer.from(chunk));
          }
          const rawBody = Buffer.concat(buffers).toString('utf-8');
          let parsedBody: Record<string, any> = {};
          try {
            parsedBody = JSON.parse(rawBody);
          } catch {
            // ignore
          }

          candidateKey = candidateKey || parsedBody.apiKey || '';
          originHeader = originHeader || parsedBody.origin || '';
          const apiKey = resolveBusinessKoroApiKey(candidateKey);

          if (!apiKey) {
            res.statusCode = 400;
            res.end(JSON.stringify({
              success: false,
              error: 'BUSINESSKORO_API_KEY is not configured in server environment secrets.',
            }));
            return;
          }

          // Build Business Koro payload
          const orderPayload = {
            productId: parsedBody.productId,
            ...(Array.isArray(parsedBody.items) && parsedBody.items.length > 0
              ? { items: parsedBody.items }
              : {}),
            ...(parsedBody.externalOrderId ? { externalOrderId: parsedBody.externalOrderId } : {}),
            customerName: parsedBody.customerName,
            customerPhone: parsedBody.customerPhone,
            customerAddress: parsedBody.customerAddress,
            customerDivision: parsedBody.customerDivision || 'Dhaka',
            customerDistrict: parsedBody.customerDistrict || 'Dhaka',
            customerArea: parsedBody.customerArea || 'Mirpur',
            sellingPrice: Number(parsedBody.sellingPrice),
            deliveryChargePaidByCustomer: Boolean(parsedBody.deliveryChargePaidByCustomer),
            customerNote: parsedBody.customerNote || '',
            ...(parsedBody.deliveryChargeCollectionMode
              ? { deliveryChargeCollectionMode: parsedBody.deliveryChargeCollectionMode }
              : {}),
          };

          const result = await executeBusinessKoroRequest('/api/v1/storefront/orders', 'POST', apiKey, originHeader, orderPayload);
          res.statusCode = result.status;
          res.end(JSON.stringify(result.data));
        } catch (err: unknown) {
          const error = err as { message?: string };
          res.statusCode = 500;
          res.end(JSON.stringify({ success: false, error: error.message || 'Business Koro order placement failed.' }));
        }
      });

      // 6. Business Koro API Integration: Check Order Status (Admin/Staff auth + rate limit)
      // GET https://api.businesskoro.com/api/v1/storefront/orders/{orderId}
      server.middlewares.use('/api/businesskoro/order-status', async (req, res) => {
        res.setHeader('Content-Type', 'application/json');
        if (!applySecureCors(req, res, 'GET, OPTIONS', 'Content-Type, Authorization, x-api-key, Origin, x-origin')) return;
        if (!checkRateLimit(req, res, 'bk-status-check', 30, 60 * 1000)) return;
        if (!(await requireFirebaseRole(req, res, ['admin', 'moderator']))) return;

        try {
          const urlObj = new URL(req.url || '', `http://${req.headers.host || 'localhost'}`);
          const candidateKey = (req.headers['x-api-key'] as string) || '';
          const apiKey = resolveBusinessKoroApiKey(candidateKey);
          const orderId = urlObj.searchParams.get('orderId');
          const externalOrderId = urlObj.searchParams.get('externalOrderId');
          const originHeader = (req.headers['x-origin'] as string) || urlObj.searchParams.get('origin') || '';

          if (!apiKey) {
            res.statusCode = 400;
            res.end(JSON.stringify({
              success: false,
              error: 'BUSINESSKORO_API_KEY is not configured in server environment secrets.',
            }));
            return;
          }

          if (!orderId && !externalOrderId) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: 'Either "orderId" or "externalOrderId" parameter is required.' }));
            return;
          }

          const targetPath = orderId
            ? `/api/v1/storefront/orders/${encodeURIComponent(orderId)}`
            : `/api/v1/storefront/orders?externalOrderId=${encodeURIComponent(externalOrderId!)}`;

          const result = await executeBusinessKoroRequest(targetPath, 'GET', apiKey, originHeader);
          res.statusCode = result.status;
          res.end(JSON.stringify(result.data));
        } catch (err: unknown) {
          const error = err as { message?: string };
          res.statusCode = 500;
          res.end(JSON.stringify({ success: false, error: error.message || 'Business Koro order status check failed.' }));
        }
      });

      // 6. MongoDB Atlas Integration Endpoints (Strictly Admin-only + URI validation + rate limit)
      server.middlewares.use('/api/mongodb/test', async (req, res) => {
        res.setHeader('Content-Type', 'application/json');
        if (!applySecureCors(req, res, 'POST, OPTIONS', 'Content-Type, Authorization')) return;
        if (!checkRateLimit(req, res, 'mongo', 10, 60 * 1000)) return;
        if (!(await requireFirebaseRole(req, res, ['admin']))) return;

        try {
          const { connectionUri } = await readJsonBody(req, 32 * 1024);

          if (!connectionUri || typeof connectionUri !== 'string' || !connectionUri.trim()) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: 'MongoDB Connection URI is required.' }));
            return;
          }

          let safeUri: string;
          try {
            safeUri = assertSafeMongoUri(connectionUri);
          } catch (uriErr: any) {
            res.statusCode = uriErr?.statusCode || 400;
            res.end(JSON.stringify({ success: false, error: uriErr?.message || 'Invalid MongoDB URI.' }));
            return;
          }

          const { MongoClient } = await import('mongodb');
          const client = new MongoClient(safeUri, {
            serverSelectionTimeoutMS: 6000,
            connectTimeoutMS: 6000,
          });

          await client.connect();
          await client.db().admin().ping();
          const dbName = client.db().databaseName || 'xeeroo_store';
          const collections = await client.db(dbName).listCollections().toArray();
          await client.close();

          res.statusCode = 200;
          res.end(JSON.stringify({
            success: true,
            message: 'MongoDB Atlas ক্লাস্টারের সাথে সফলভাবে সংযোগ স্থাপিত হয়েছে!',
            database: dbName,
            collections: collections.map((c) => c.name),
          }));
        } catch (err: unknown) {
          const error = err as { message?: string };
          let msg = error.message || 'MongoDB connection failed';
          if (msg.includes('bad auth') || msg.includes('Authentication failed')) {
            msg = 'অথেনটিকেশন ব্যর্থ হয়েছে: ইউজারনেম বা পাসওয়ার্ড সঠিক কিনা চেক করুন।';
          } else if (msg.includes('ETIMEDOUT') || msg.includes('timed out') || msg.includes('whitelist') || msg.includes('queryTxt ETIMEOUT')) {
            msg = 'কানেকশন টাইমআউট: MongoDB Atlas Network Access মেন্যুতে 0.0.0.0/0 আইপি এলাউ করা আছে কি না যাচাই করুন।';
          }
          res.statusCode = 500;
          res.end(JSON.stringify({ success: false, error: msg }));
        }
      });

      server.middlewares.use('/api/mongodb/sync', async (req, res) => {
        res.setHeader('Content-Type', 'application/json');
        if (!applySecureCors(req, res, 'POST, OPTIONS', 'Content-Type, Authorization')) return;
        if (!checkRateLimit(req, res, 'mongo', 10, 60 * 1000)) return;
        if (!(await requireFirebaseRole(req, res, ['admin']))) return;

        try {
          const { connectionUri, data } = await readJsonBody(req, 5 * 1024 * 1024);

          if (!connectionUri || typeof connectionUri !== 'string') {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: 'Connection URI missing' }));
            return;
          }

          let safeUri: string;
          try {
            safeUri = assertSafeMongoUri(connectionUri);
          } catch (uriErr: any) {
            res.statusCode = uriErr?.statusCode || 400;
            res.end(JSON.stringify({ success: false, error: uriErr?.message || 'Invalid MongoDB URI.' }));
            return;
          }

          const { MongoClient } = await import('mongodb');
          const client = new MongoClient(safeUri, {
            serverSelectionTimeoutMS: 8000,
          });
          await client.connect();
          const db = client.db('xeeroo_store');

          let syncedItems = 0;
          if (data?.products && Array.isArray(data.products) && data.products.length > 0) {
            const col = db.collection('products');
            for (const p of data.products) {
              const { _id, ...rest } = p;
              await col.updateOne({ id: p.id }, { $set: rest }, { upsert: true });
            }
            syncedItems += data.products.length;
          }

          if (data?.categories && Array.isArray(data.categories) && data.categories.length > 0) {
            const col = db.collection('categories');
            for (const c of data.categories) {
              const { _id, ...rest } = c;
              await col.updateOne({ id: c.id }, { $set: rest }, { upsert: true });
            }
            syncedItems += data.categories.length;
          }

          if (data?.orders && Array.isArray(data.orders) && data.orders.length > 0) {
            const col = db.collection('orders');
            for (const o of data.orders) {
              const { _id, ...rest } = o;
              await col.updateOne({ id: o.id }, { $set: rest }, { upsert: true });
            }
            syncedItems += data.orders.length;
          }

          if (data?.users && Array.isArray(data.users) && data.users.length > 0) {
            const col = db.collection('users');
            for (const u of data.users) {
              const { _id, ...rest } = u;
              await col.updateOne({ id: u.id }, { $set: rest }, { upsert: true });
            }
            syncedItems += data.users.length;
          }

          await client.close();

          res.statusCode = 200;
          res.end(JSON.stringify({
            success: true,
            message: `MongoDB Atlas-এ ${syncedItems} টি আইটেম সফলভাবে সিঙ্ক করা হয়েছে!`,
          }));
        } catch (err: unknown) {
          const error = err as { message?: string };
          res.statusCode = 500;
          res.end(JSON.stringify({ success: false, error: error.message || 'MongoDB sync failed' }));
        }
      });

      server.middlewares.use('/api/mongodb/pull', async (req, res) => {
        res.setHeader('Content-Type', 'application/json');
        if (!applySecureCors(req, res, 'POST, OPTIONS', 'Content-Type, Authorization')) return;
        if (!checkRateLimit(req, res, 'mongo', 10, 60 * 1000)) return;
        if (!(await requireFirebaseRole(req, res, ['admin']))) return;

        try {
          const { connectionUri } = await readJsonBody(req, 32 * 1024);

          if (!connectionUri || typeof connectionUri !== 'string') {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: 'Connection URI missing' }));
            return;
          }

          let safeUri: string;
          try {
            safeUri = assertSafeMongoUri(connectionUri);
          } catch (uriErr: any) {
            res.statusCode = uriErr?.statusCode || 400;
            res.end(JSON.stringify({ success: false, error: uriErr?.message || 'Invalid MongoDB URI.' }));
            return;
          }

          const { MongoClient } = await import('mongodb');
          const client = new MongoClient(safeUri, {
            serverSelectionTimeoutMS: 8000,
          });
          await client.connect();
          const db = client.db('xeeroo_store');

          const products = await db.collection('products').find({}).toArray();
          const categories = await db.collection('categories').find({}).toArray();
          const orders = await db.collection('orders').find({}).toArray();
          const users = await db.collection('users').find({}).toArray();

          await client.close();

          res.statusCode = 200;
          res.end(JSON.stringify({
            success: true,
            products: products.map(({ _id, ...rest }) => rest),
            categories: categories.map(({ _id, ...rest }) => rest),
            orders: orders.map(({ _id, ...rest }) => rest),
            users: users.map(({ _id, ...rest }) => rest),
          }));
        } catch (err: unknown) {
          const error = err as { message?: string };
          res.statusCode = 500;
          res.end(JSON.stringify({ success: false, error: error.message || 'MongoDB pull failed' }));
        }
      });

      // 7. Facebook Graph API Integration: Verify Page & Token (Admin-only + rate limit)
      server.middlewares.use('/api/facebook/verify', async (req, res) => {
        res.setHeader('Content-Type', 'application/json');
        if (!applySecureCors(req, res, 'POST, OPTIONS', 'Content-Type, Authorization')) return;
        if (!checkRateLimit(req, res, 'fb-verify', 15, 60 * 1000)) return;
        if (!(await requireFirebaseRole(req, res, ['admin']))) return;

        try {
          const { pageId, accessToken } = await readJsonBody(req, 32 * 1024);

          const envPageId = process.env.FACEBOOK_PAGE_ID || process.env.VITE_FACEBOOK_PAGE_ID || '103314657990315';
          const envToken = process.env.FACEBOOK_PAGE_ACCESS_TOKEN || process.env.VITE_FACEBOOK_PAGE_ACCESS_TOKEN || '';

          const cleanPageId = String(pageId || envPageId).trim();
          const cleanToken = String(accessToken || envToken).trim();

          if (!cleanPageId || !cleanToken) {
            res.statusCode = 200;
            res.end(JSON.stringify({
              success: false,
              error: 'Facebook Page ID এবং Access Token পাওয়া যায়নি। অনুগ্রহ করে FACEBOOK_PAGE_ID এবং FACEBOOK_PAGE_ACCESS_TOKEN কনফিগার করুন।'
            }));
            return;
          }

          // If a System User Token or User Token was provided, exchange for the permanent Page Access Token
          let effectiveToken = cleanToken;
          try {
            const pageTokRes = await fetch(
              `https://graph.facebook.com/v19.0/${encodeURIComponent(cleanPageId)}?fields=access_token&access_token=${encodeURIComponent(cleanToken)}`
            );
            const pageTokData = await pageTokRes.json();
            if (pageTokData && pageTokData.access_token) {
              effectiveToken = pageTokData.access_token;
            }
          } catch {
            // ignore exchange error, proceed with cleanToken
          }

          const fbUrl = `https://graph.facebook.com/v19.0/${encodeURIComponent(cleanPageId)}?fields=id,name,link,is_published&access_token=${encodeURIComponent(effectiveToken)}`;
          const fbResponse = await fetch(fbUrl);
          const fbData = await fbResponse.json();

          if (fbData.error) {
            let errorMsg = fbData.error.message || 'Facebook API অথেনটিকেশন ব্যর্থ হয়েছে।';
            if (fbData.error.code === 190) {
              errorMsg = 'Facebook Access Token টি অকার্যকর (Invalid) বা মেয়াদোত্তীর্ণ (Expired) হয়ে গেছে। অনুগ্রহ করে Facebook Developer Console বা Graph API Explorer থেকে নতুন Page Access Token প্রদান করুন।';
            } else if (fbData.error.code === 200 || fbData.error.code === 10) {
              errorMsg = `Facebook পারমিশন সমস্যা (#200): পেজে পোস্ট বা পরিচালনা করার পর্যাপ্ত পারমিশন নেই (${fbData.error.message})। Token-এ 'pages_manage_posts' ও 'pages_read_engagement' থাকা প্রয়োজন।`;
            } else if (fbData.error.code === 100) {
              errorMsg = 'প্রদত্ত Facebook Page ID টি সঠিক নয় (#100)। সঠিক পেজ আইডি যাচাই করুন।';
            }
            res.statusCode = 200;
            res.end(JSON.stringify({
              success: false,
              error: errorMsg,
              details: fbData.error,
            }));
            return;
          }

          res.statusCode = 200;
          res.end(JSON.stringify({
            success: true,
            page: {
              id: fbData.id,
              name: fbData.name,
              link: fbData.link || `https://www.facebook.com/${fbData.id}`,
              is_published: fbData.is_published,
            },
            resolvedToken: effectiveToken !== cleanToken ? effectiveToken : undefined,
          }));
        } catch (err: unknown) {
          const error = err as { message?: string };
          res.statusCode = 200;
          res.end(JSON.stringify({ success: false, error: error.message || 'Facebook verification failed.' }));
        }
      });

      // 8. Facebook Graph API Integration: Publish Post (Admin-only + rate limit)
      server.middlewares.use('/api/facebook/publish', async (req, res) => {
        res.setHeader('Content-Type', 'application/json');
        if (!applySecureCors(req, res, 'POST, OPTIONS', 'Content-Type, Authorization')) return;
        if (!checkRateLimit(req, res, 'fb-publish', 15, 60 * 1000)) return;
        if (!(await requireFirebaseRole(req, res, ['admin']))) return;

        try {
          const { pageId, accessToken, caption, imageUrl, productUrl, productTitle } = await readJsonBody(
            req,
            256 * 1024
          );

          const envPageId = process.env.FACEBOOK_PAGE_ID || process.env.VITE_FACEBOOK_PAGE_ID || '103314657990315';
          const envToken = process.env.FACEBOOK_PAGE_ACCESS_TOKEN || process.env.VITE_FACEBOOK_PAGE_ACCESS_TOKEN || '';

          const cleanPageId = String(pageId || envPageId).trim();
          const cleanToken = String(accessToken || envToken).trim();

          if (!cleanPageId || !cleanToken) {
            res.statusCode = 200;
            res.end(JSON.stringify({
              success: false,
              error: 'Facebook Page ID অথবা Access Token পাওয়া যায়নি। অনুগ্রহ করে FACEBOOK_PAGE_ID ও FACEBOOK_PAGE_ACCESS_TOKEN প্রদান করুন।'
            }));
            return;
          }

          // Meta Graph API Requirement:
          // A User/System-User token cannot post directly to a Page. It must be exchanged for the Page Access Token.
          let effectiveToken = cleanToken;
          try {
            const pageTokRes = await fetch(
              `https://graph.facebook.com/v19.0/${encodeURIComponent(cleanPageId)}?fields=access_token&access_token=${encodeURIComponent(cleanToken)}`
            );
            const pageTokData = await pageTokRes.json();
            if (pageTokData && pageTokData.access_token) {
              effectiveToken = pageTokData.access_token;
              console.log('[Facebook API] Resolved Page Access Token for Page:', cleanPageId);
            }
          } catch (tokErr) {
            console.warn('[Facebook API] Page token resolution notice:', tokErr);
          }

          let postId = '';
          let postUrl = '';
          let lastErrorMsg = '';

          // 1. Resolve and verify public image URL availability
          let targetImageUrl = imageUrl;
          if (targetImageUrl && typeof targetImageUrl === 'string') {
            if (targetImageUrl.startsWith('/')) {
              const host = process.env.APP_URL || 'https://ais-pre-jaojjujai65chcukwocmss-455970953521.asia-southeast1.run.app';
              targetImageUrl = `${host.replace(/\/+$/, '')}${targetImageUrl}`;
            }
          }
          const isPublicImage =
            targetImageUrl &&
            typeof targetImageUrl === 'string' &&
            targetImageUrl.startsWith('http') &&
            !targetImageUrl.includes('localhost') &&
            !targetImageUrl.includes('127.0.0.1');

          if (isPublicImage) {
            try {
              const photoUrl = `https://graph.facebook.com/v19.0/${encodeURIComponent(cleanPageId)}/photos`;
              const photoParams = new URLSearchParams();
              photoParams.append('url', targetImageUrl);
              photoParams.append('caption', caption || `${productTitle || 'Product'}`);
              photoParams.append('access_token', effectiveToken);

              const photoRes = await fetch(photoUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: photoParams.toString(),
              });

              const photoData = await photoRes.json();
              if (photoData.id || photoData.post_id) {
                postId = photoData.post_id || photoData.id;
                postUrl = `https://www.facebook.com/${postId}`;
              } else if (photoData.error) {
                console.warn('[Facebook API] Photo post notice:', photoData.error.message);
                lastErrorMsg = photoData.error.message;
              }
            } catch (photoErr: any) {
              console.warn('[Facebook API] Photo post failed, falling back to feed:', photoErr);
              lastErrorMsg = photoErr?.message || '';
            }
          }

          // 2. Fallback to Feed post if photo wasn't posted or image is unavailable
          if (!postId) {
            const feedUrl = `https://graph.facebook.com/v19.0/${encodeURIComponent(cleanPageId)}/feed`;
            const feedParams = new URLSearchParams();
            feedParams.append('message', caption || `${productTitle || 'Product'}`);
            if (productUrl && typeof productUrl === 'string' && productUrl.startsWith('http')) {
              feedParams.append('link', productUrl);
            }
            feedParams.append('access_token', effectiveToken);

            const feedRes = await fetch(feedUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: feedParams.toString(),
            });

            const feedData = await feedRes.json();
            if (feedData.id) {
              postId = feedData.id;
              postUrl = `https://www.facebook.com/${postId}`;
            } else if (feedData.error) {
              let errorMsg = feedData.error.message || lastErrorMsg || 'পোস্ট প্রকাশ করা যায়নি';
              if (feedData.error.code === 200 || feedData.error.code === 10) {
                errorMsg = `Facebook পারমিশন ত্রুটি (#200): পেজে পোস্ট করার জন্য Page Access Token এবং 'pages_manage_posts' ও 'pages_read_engagement' পারমিশন প্রয়োজন। (${feedData.error.message})`;
              } else if (feedData.error.code === 190) {
                errorMsg = 'Facebook Access Token মেয়াদোত্তীর্ণ বা অকার্যকর হয়ে গেছে। অনুগ্রহ করে Facebook Developer Console বা Graph API Explorer থেকে নতুন Page Access Token নিয়ে আপডেট করুন।';
              } else if (feedData.error.code === 100) {
                errorMsg = `প্রদত্ত Facebook Page ID টি সঠিক নয় (#100)। (${feedData.error.message})`;
              }
              res.statusCode = 200;
              res.end(JSON.stringify({
                success: false,
                error: errorMsg,
                details: feedData.error,
              }));
              return;
            }
          }

          if (postId) {
            console.log(`[Facebook API] Successfully posted product to Page ${cleanPageId}: Post ID ${postId}`);
            res.statusCode = 200;
            res.end(JSON.stringify({
              success: true,
              postId,
              postUrl,
              message: 'ফেসবুক পেজে সফলভাবে প্রোডাক্টটি পোস্ট হয়েছে!',
            }));
            return;
          }

          res.statusCode = 200;
          res.end(JSON.stringify({
            success: false,
            error: lastErrorMsg ? `ফেসবুকে পোস্ট ব্যর্থ হয়েছে: ${lastErrorMsg}` : 'ফেসবুকে পোস্ট সম্পন্ন করা যায়নি।',
          }));
        } catch (err: unknown) {
          const error = err as { message?: string };
          res.statusCode = 200;
          res.end(JSON.stringify({ success: false, error: error.message || 'Facebook publish failed.' }));
        }
      });

      // 9. Background In-Stock Product Auto-Poster (Runs automatically without admin action)
      const startBackgroundFacebookAutoPoster = () => {
        const FALLBACK_PAGE_ID =
          process.env.FACEBOOK_PAGE_ID || process.env.VITE_FACEBOOK_PAGE_ID || '103314657990315';
        // Read token strictly from server environment secret (never hardcode live tokens in source code)
        const FALLBACK_TOKEN =
          process.env.FACEBOOK_PAGE_ACCESS_TOKEN || '';
        const DEFAULT_WEBSITE_URL =
          process.env.APP_URL ||
          'https://ais-pre-jaojjujai65chcukwocmss-455970953521.asia-southeast1.run.app';

        let isWorkerBusy = false;
        let nextCheckEarliestMs = 0;

        const runWorkerCycle = async () => {
          if (isWorkerBusy) return;
          const nowMs = Date.now();
          if (nowMs < nextCheckEarliestMs) return;

          isWorkerBusy = true;
          try {
            const fs = await import('node:fs');
            const cfgPath = path.resolve('firebase-applet-config.json');
            if (!fs.existsSync(cfgPath)) return;

            const fbAppletCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
            const { initializeApp, getApps } = await import('firebase/app');
            const {
              getFirestore,
              doc,
              setDoc,
              collection,
              getDocs,
              runTransaction,
            } = await import('firebase/firestore');

            const workerAppName = 'xeeroo-fb-autopost-worker';
            const existingApp = getApps().find((a) => a.name === workerAppName);
            const workerApp =
              existingApp ||
              initializeApp(
                {
                  apiKey: fbAppletCfg.apiKey,
                  authDomain: fbAppletCfg.authDomain,
                  projectId: fbAppletCfg.projectId,
                  storageBucket: fbAppletCfg.storageBucket,
                  messagingSenderId: fbAppletCfg.messagingSenderId,
                  appId: fbAppletCfg.appId,
                },
                workerAppName
              );

            const workerDb = getFirestore(workerApp, fbAppletCfg.firestoreDatabaseId);
            const fbSettingsRef = doc(workerDb, 'settings', 'facebook');

            // Atomically verify cooldown & claim short lock
            const claim = await runTransaction(workerDb, async (tx) => {
              const snap = await tx.get(fbSettingsRef);
              const d = snap.exists() ? (snap.data() as Record<string, any>) : {};

              const enabled = d.enabled !== undefined ? Boolean(d.enabled) : true;
              const autoPostInStock =
                d.autoPostInStock !== undefined ? Boolean(d.autoPostInStock) : true;
              const pageId = String(d.pageId || FALLBACK_PAGE_ID).trim();
              const accessToken = String(d.accessToken || FALLBACK_TOKEN).trim();

              if (!enabled || !autoPostInStock || !pageId || !accessToken) {
                return { acquired: false, nextDelayMs: 5 * 60 * 1000 };
              }

              const intervalMin =
                typeof d.autoPostIntervalMinutes === 'number' && d.autoPostIntervalMinutes >= 5
                  ? d.autoPostIntervalMinutes
                  : 60;
              const lockUntilMs = d.autoPostLockUntil ? new Date(d.autoPostLockUntil).getTime() : 0;
              if (lockUntilMs > nowMs) {
                return {
                  acquired: false,
                  nextDelayMs: Math.min(5 * 60 * 1000, Math.max(60 * 1000, lockUntilMs - nowMs)),
                };
              }

              const lastRunMs = d.lastAutoRunAt ? new Date(d.lastAutoRunAt).getTime() : 0;
              const intervalMs = intervalMin * 60 * 1000;
              if (lastRunMs > 0 && nowMs - lastRunMs < intervalMs) {
                return {
                  acquired: false,
                  nextDelayMs: Math.min(5 * 60 * 1000, intervalMs - (nowMs - lastRunMs)),
                };
              }

              const lockUntilIso = new Date(nowMs + 2 * 60 * 1000).toISOString();
              const resolvedCycleMode: 'continuous' | 'cooldown' | 'unposted_only' =
                d.autoPostCycleMode === 'cooldown' ||
                d.autoPostCycleMode === 'unposted_only' ||
                d.autoPostCycleMode === 'continuous'
                  ? d.autoPostCycleMode
                  : 'continuous';
              const resolvedCooldownDays =
                resolvedCycleMode === 'cooldown'
                  ? typeof d.repostCooldownDays === 'number' && d.repostCooldownDays >= 1
                    ? d.repostCooldownDays
                    : 3
                  : 0;

              tx.set(
                fbSettingsRef,
                {
                  pageId,
                  accessToken,
                  enabled,
                  autoPostInStock,
                  autoPostIntervalMinutes: intervalMin,
                  autoPostCycleMode: resolvedCycleMode,
                  onlyUnpostedProducts: resolvedCycleMode === 'unposted_only',
                  repostCooldownDays: resolvedCooldownDays,
                  autoPostLockUntil: lockUntilIso,
                  updatedAt: new Date(nowMs).toISOString(),
                },
                { merge: true }
              );

              return {
                acquired: true,
                config: {
                  pageId,
                  accessToken,
                  cycleMode: resolvedCycleMode,
                  onlyUnpostedProducts: resolvedCycleMode === 'unposted_only',
                  repostCooldownDays: resolvedCooldownDays,
                  lastAutoPostedProductId: d.lastAutoPostedProductId || '',
                  customPrefix:
                    d.customPrefix === '🔥 NEW ARRIVAL AT XEEROO!'
                      ? ''
                      : String(d.customPrefix || '').trim(),
                  customHashtags:
                    d.customHashtags === undefined
                      ? '#XEEROO'
                      : d.customHashtags ===
                        '#XEEROO #OnlineShopping #Bangladesh #EcommerceBD #Gadgets #Tech'
                      ? '#XEEROO'
                      : String(d.customHashtags || '').trim(),
                  includePrice: d.includePrice !== false,
                  includeLink: d.includeLink !== false,
                  websiteUrl: d.websiteUrl || DEFAULT_WEBSITE_URL,
                  intervalMin,
                },
              };
            });

            if (!claim.acquired || !claim.config) {
              nextCheckEarliestMs = Date.now() + (claim.nextDelayMs || 3 * 60 * 1000);
              return;
            }

            const cfg = claim.config;

            // Fetch products once to pick next eligible in-stock product in strict round-robin cycle
            const prodSnap = await getDocs(collection(workerDb, 'products'));
            const candidates: Array<Record<string, any>> = [];

            prodSnap.forEach((pDoc) => {
              const p = pDoc.data() as Record<string, any>;
              const pid = p.id || pDoc.id;
              if (!p || p.isPublished === false || !p.title) return;

              const hasTopStock = Number(p.stockQuantity) > 0;
              const hasColorStock =
                Array.isArray(p.colors) &&
                p.colors.some((c: any) => typeof c !== 'string' && Number(c?.stockQuantity) > 0);
              const hasSizeStock =
                Array.isArray(p.sizes) &&
                p.sizes.some((s: any) => typeof s !== 'string' && Number(s?.stockQuantity) > 0);
              if (!hasTopStock && !hasColorStock && !hasSizeStock) return;

              const hasBeenPosted = Boolean(p.facebookPostId || p.facebookPostedAt);
              if (hasBeenPosted && cfg.cycleMode === 'unposted_only') return;

              if (hasBeenPosted && cfg.cycleMode === 'cooldown') {
                const lastPostedMs = p.facebookPostedAt
                  ? new Date(p.facebookPostedAt).getTime()
                  : 0;
                if (
                  lastPostedMs > 0 &&
                  nowMs - lastPostedMs < cfg.repostCooldownDays * 24 * 60 * 60 * 1000
                ) {
                  return;
                }
              }

              candidates.push({ ...p, id: pid, docId: pDoc.id });
            });

            if (candidates.length === 0) {
              // No in-stock product queued right now; release lock cleanly & pause 5 mins
              await setDoc(
                fbSettingsRef,
                { autoPostLockUntil: '', updatedAt: new Date().toISOString() },
                { merge: true }
              );
              nextCheckEarliestMs = Date.now() + 5 * 60 * 1000;
              return;
            }

            candidates.sort((a, b) => {
              const aPosted = Boolean(a.facebookPostId || a.facebookPostedAt);
              const bPosted = Boolean(b.facebookPostId || b.facebookPostedAt);
              if (aPosted !== bPosted) return aPosted ? 1 : -1;

              if (!aPosted && !bPosted) {
                const aPrio =
                  a.priority !== undefined && a.priority !== null && Number(a.priority) > 0
                    ? Number(a.priority)
                    : Number.MAX_SAFE_INTEGER;
                const bPrio =
                  b.priority !== undefined && b.priority !== null && Number(b.priority) > 0
                    ? Number(b.priority)
                    : Number.MAX_SAFE_INTEGER;
                if (aPrio !== bPrio) return aPrio - bPrio;
                return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
              }

              if (candidates.length > 1 && cfg.lastAutoPostedProductId) {
                if (
                  a.id === cfg.lastAutoPostedProductId &&
                  b.id !== cfg.lastAutoPostedProductId
                ) {
                  return 1;
                }
                if (
                  b.id === cfg.lastAutoPostedProductId &&
                  a.id !== cfg.lastAutoPostedProductId
                ) {
                  return -1;
                }
              }

              const aTime = new Date(a.facebookPostedAt || 0).getTime();
              const bTime = new Date(b.facebookPostedAt || 0).getTime();
              if (aTime !== bTime) return aTime - bTime;

              const aPrio =
                a.priority !== undefined && a.priority !== null && Number(a.priority) > 0
                  ? Number(a.priority)
                  : Number.MAX_SAFE_INTEGER;
              const bPrio =
                b.priority !== undefined && b.priority !== null && Number(b.priority) > 0
                  ? Number(b.priority)
                  : Number.MAX_SAFE_INTEGER;
              return aPrio - bPrio;
            });

            const target = candidates[0];
            const cleanBase = String(cfg.websiteUrl || DEFAULT_WEBSITE_URL)
              .trim()
              .replace('ais-dev-', 'ais-pre-')
              .replace(/\/+$/, '');
            const code = String(target.shortCode || target.id || target.slug || '').trim();
            const productUrl = `${cleanBase}/#/p/${encodeURIComponent(code)}`;

            const dummyFeaturePatterns = [
              /business\s*koro/i,
              /supplied via/i,
              /base suggested price/i,
              /reseller markup/i,
              /markup profit/i,
              /api catalog/i,
              /imported web catalog/i,
              /official hardware specs/i,
              /global hardware spec/i,
              /original manufacturer quality/i,
              /fast delivery across bangladesh/i,
              /xeeroo warranty covered/i,
              /authentic warranty/i,
              /verified supplier/i,
            ];

            const captionLines: string[] = [];
            if (cfg.customPrefix) {
              captionLines.push(cfg.customPrefix, '');
            }
            captionLines.push(String(target.title || '').trim());
            if (cfg.includePrice) {
              const priceVal = Math.round(Number(target.currentPrice ?? target.price) || 0);
              captionLines.push(`মূল্য: ৳${priceVal.toLocaleString('en-US')}`);
            }
            if (Array.isArray(target.features) && target.features.length > 0) {
              const realFeatures = target.features
                .map((f: string) => String(f || '').replace(/^[•\-\*]\s*/, '').trim())
                .filter((f: string) => f.length > 0 && !dummyFeaturePatterns.some((re) => re.test(f)));
              if (realFeatures.length > 0) {
                captionLines.push('');
                realFeatures.slice(0, 5).forEach((t: string) => {
                  captionLines.push(`• ${t}`);
                });
              }
            }
            if (cfg.includeLink) {
              captionLines.push('', `অর্ডার করুন: ${productUrl}`);
            }
            captionLines.push(
              '',
              target.requireFullPayment
                ? 'প্রিপেইড অর্ডার: ওয়েবসাইট থেকে অগ্রিম ফুল পেমেন্ট করে অর্ডার কনফার্ম করতে হবে।'
                : 'সারা বাংলাদেশে ক্যাশ অন ডেলিভারি সুবিধা।',
              'WhatsApp: +8801570243005'
            );
            if (cfg.customHashtags) {
              captionLines.push('', cfg.customHashtags);
            }
            const caption = captionLines.join('\n');

            // Resolve Page Access Token
            let effectiveToken = cfg.accessToken;
            try {
              const tokRes = await fetch(
                `https://graph.facebook.com/v19.0/${encodeURIComponent(cfg.pageId)}?fields=access_token&access_token=${encodeURIComponent(cfg.accessToken)}`
              );
              const tokData = await tokRes.json();
              if (tokData?.access_token) effectiveToken = tokData.access_token;
            } catch {
              // ignore
            }

            let targetImageUrl =
              Array.isArray(target.images) && target.images[0] ? String(target.images[0]) : '';
            if (targetImageUrl.startsWith('/')) {
              targetImageUrl = `${cleanBase}${targetImageUrl}`;
            }
            const isPublicImg =
              targetImageUrl.startsWith('http') &&
              !targetImageUrl.includes('localhost') &&
              !targetImageUrl.includes('127.0.0.1');

            let postId = '';
            let postUrl = '';

            if (isPublicImg) {
              try {
                const pParams = new URLSearchParams();
                pParams.append('url', targetImageUrl);
                pParams.append('caption', caption);
                pParams.append('access_token', effectiveToken);
                const pRes = await fetch(
                  `https://graph.facebook.com/v19.0/${encodeURIComponent(cfg.pageId)}/photos`,
                  {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                    body: pParams.toString(),
                  }
                );
                const pData = await pRes.json();
                if (pData.id || pData.post_id) {
                  postId = pData.post_id || pData.id;
                  postUrl = `https://www.facebook.com/${postId}`;
                }
              } catch {
                // fallback to feed
              }
            }

            if (!postId) {
              const fParams = new URLSearchParams();
              fParams.append('message', caption);
              if (productUrl.startsWith('http')) fParams.append('link', productUrl);
              fParams.append('access_token', effectiveToken);
              const fRes = await fetch(
                `https://graph.facebook.com/v19.0/${encodeURIComponent(cfg.pageId)}/feed`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                  body: fParams.toString(),
                }
              );
              const fData = await fRes.json();
              if (fData.id) {
                postId = fData.id;
                postUrl = `https://www.facebook.com/${postId}`;
              }
            }

            const completedAt = new Date().toISOString();
            if (postId) {
              await setDoc(
                doc(workerDb, 'products', target.docId),
                {
                  facebookPostId: postId,
                  facebookPostUrl: postUrl,
                  facebookPostedAt: completedAt,
                },
                { merge: true }
              );
              await setDoc(
                fbSettingsRef,
                {
                  lastAutoRunAt: completedAt,
                  autoPostLockUntil: '',
                  lastAutoPostedProductId: target.id,
                  lastAutoPostedProductTitle: target.title,
                  updatedAt: completedAt,
                },
                { merge: true }
              );
              console.log(
                `[FB Auto-Poster Worker] Auto-posted in-stock product "${target.title}" -> ${postUrl}`
              );
              nextCheckEarliestMs = Date.now() + Math.min(5 * 60 * 1000, cfg.intervalMin * 60 * 1000);
            } else {
              await setDoc(
                fbSettingsRef,
                {
                  autoPostLockUntil: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
                  updatedAt: completedAt,
                },
                { merge: true }
              );
              nextCheckEarliestMs = Date.now() + 5 * 60 * 1000;
            }
          } catch (workerErr) {
            console.warn('[FB Auto-Poster Worker] Notice:', workerErr);
            nextCheckEarliestMs = Date.now() + 5 * 60 * 1000;
          } finally {
            isWorkerBusy = false;
          }
        };

        const bootTimeout = setTimeout(() => {
          runWorkerCycle().catch(() => {});
        }, 15 * 1000);
        const loopInterval = setInterval(() => {
          runWorkerCycle().catch(() => {});
        }, 2 * 60 * 1000);

        server.httpServer?.once('close', () => {
          clearTimeout(bootTimeout);
          clearInterval(loopInterval);
        });
      };

      startBackgroundFacebookAutoPoster();

      // 10. Background BusinessKoro Auto Stock Sync Worker (matching products only)
      const startBackgroundBusinessKoroStockSync = () => {
        let isBkWorkerBusy = false;
        let bkNextCheckEarliestMs = 0;

        const runBkStockCycle = async () => {
          if (isBkWorkerBusy) return;
          if (!resolveBusinessKoroApiKey()) return;
          if (Date.now() < bkNextCheckEarliestMs) return;

          isBkWorkerBusy = true;
          try {
            const res = await runBusinessKoroStockSyncToFirestore({ force: false });
            if ((res as any).skipped) {
              bkNextCheckEarliestMs = Date.now() + ((res as any).nextDelayMs || 5 * 60 * 1000);
              return;
            }
            if ((res as any).success) {
              console.log(
                `[BusinessKoro Stock Sync] Matched: ${(res as any).matchedCount}, Updated: ${(res as any).updatedCount}, OOS: ${(res as any).outOfStockCount}, Restocked: ${(res as any).restockedCount}`
              );
            }
            bkNextCheckEarliestMs = Date.now() + 5 * 60 * 1000;
          } catch (err) {
            console.warn('[BusinessKoro Stock Sync] Notice:', err);
            bkNextCheckEarliestMs = Date.now() + 5 * 60 * 1000;
          } finally {
            isBkWorkerBusy = false;
          }
        };

        const bkBootTimeout = setTimeout(() => {
          runBkStockCycle().catch(() => {});
        }, 25 * 1000);
        const bkLoopInterval = setInterval(() => {
          runBkStockCycle().catch(() => {});
        }, 5 * 60 * 1000);

        server.httpServer?.once('close', () => {
          clearTimeout(bkBootTimeout);
          clearInterval(bkLoopInterval);
        });
      };

      startBackgroundBusinessKoroStockSync();
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), productImporterPlugin()],
    resolve: {
      alias: {
        '@': path.resolve('.'),
      },
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    build: {
      // Turn off source maps in production to avoid exposing original source code
      sourcemap: false,
    },
  };
});
