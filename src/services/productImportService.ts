/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BusinessKoroStockSyncResult, Product } from '../types';
import { fetchFirestoreProducts, getFirebaseAuthHeaders, saveFirestoreProduct } from '../lib/firebase';
import { doc, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';

export interface BusinessKoroRawProduct {
  id?: string | number;
  _id?: string | number;
  name?: string;
  title?: string;
  description?: string;
  images?: string[];
  suggestedPrice?: number | string;
  price?: number | string;
  inStock?: boolean;
  stock?: number;
  variants?: any[];
  brand?: string;
  sku?: string;
  category?: string;
  [key: string]: any;
}

export interface BusinessKoroServerStatus {
  configured: boolean;
  source: 'server_env' | 'none';
}

export interface ImportSyncResult {
  success: boolean;
  count: number;
  createdCount?: number;
  updatedStockCount?: number;
  unchangedCount?: number;
  products: Product[];
  message: string;
  error?: string;
}

/**
 * Check whether BUSINESSKORO_API_KEY is configured in server environment secrets.
 * Never returns the API key value itself.
 */
export const fetchBusinessKoroServerStatus = async (): Promise<BusinessKoroServerStatus> => {
  try {
    const res = await fetch('/api/businesskoro/status', {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return { configured: false, source: 'none' };
    const data = await res.json();
    return {
      configured: Boolean(data?.configured),
      source: data?.source === 'server_env' ? 'server_env' : 'none',
    };
  } catch {
    return { configured: false, source: 'none' };
  }
};

/**
 * Trigger server-side matching-only stock sync (BusinessKoro -> Firestore).
 * Updates ONLY stock availability / quantities for matching website products.
 */
export const triggerBusinessKoroStockSync = async (options?: {
  restockDefaultQty?: number;
  matchByTitle?: boolean;
}): Promise<BusinessKoroStockSyncResult> => {
  const headers = await getFirebaseAuthHeaders({
    'Content-Type': 'application/json',
    Accept: 'application/json',
  });
  const res = await fetch('/api/businesskoro/sync-stock', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      ...(typeof options?.restockDefaultQty === 'number'
        ? { restockDefaultQty: options.restockDefaultQty }
        : {}),
      ...(typeof options?.matchByTitle === 'boolean'
        ? { matchByTitle: options.matchByTitle }
        : {}),
    }),
  });

  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('Non-JSON response received from stock sync endpoint.');
  }

  if (!res.ok || !json?.success) {
    throw new Error(
      json?.error || json?.message || `HTTP ${res.status}: Failed to sync matching stock.`
    );
  }

  return json as BusinessKoroStockSyncResult;
};

/**
 * Fetch products from BusinessKoro strictly through the server-side proxy (/api/businesskoro/products).
 * Direct browser calls are intentionally disallowed so API keys stay strictly server-side.
 */
export const fetchBusinessKoroProducts = async (
  apiKey?: string,
  origin?: string
): Promise<BusinessKoroRawProduct[]> => {
  const query = new URLSearchParams();
  const cleanOrigin = (origin || '').trim();
  if (cleanOrigin) {
    query.set('origin', cleanOrigin);
  }

  const headers: Record<string, string> = await getFirebaseAuthHeaders({
    Accept: 'application/json',
  });
  const cleanKey = (apiKey || '').trim();
  if (cleanKey) {
    headers['x-api-key'] = cleanKey;
  }
  if (cleanOrigin) {
    headers['x-origin'] = cleanOrigin;
  }

  const url = query.toString()
    ? `/api/businesskoro/products?${query.toString()}`
    : '/api/businesskoro/products';

  const proxyRes = await fetch(url, { headers });
  const text = await proxyRes.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('Non-JSON response received from BusinessKoro API proxy.');
  }

  if (!proxyRes.ok || json?.error) {
    throw new Error(
      json?.error ||
        json?.message ||
        `HTTP ${proxyRes.status}: Failed to fetch products from BusinessKoro.`
    );
  }

  const list = Array.isArray(json.products)
    ? json.products
    : Array.isArray(json.data)
    ? json.data
    : Array.isArray(json.data?.products)
    ? json.data.products
    : Array.isArray(json)
    ? json
    : [];

  return list;
};

/**
 * Map raw BusinessKoro product to our Firestore Product schema.
 * Intentionally omits wholesale costPrice so it is never exposed on the public storefront.
 */
export const mapBusinessKoroToStoreProduct = (
  raw: BusinessKoroRawProduct,
  defaultCategoryId: string = 'cat-audio'
): Product => {
  const rawId = String(
    raw.id || raw._id || `bk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  ).trim();
  const title = String(raw.name || raw.title || 'BusinessKoro Product').trim();
  const slug =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || `prod-${rawId}`;

  const description = String(
    raw.description || 'Authentic product sourced via BusinessKoro.'
  ).trim();

  // Price mapping: suggestedPrice as initial selling price
  const suggestedPrice = Number(raw.suggestedPrice) || Number(raw.price) || 990;
  const sellingPrice = Math.round(suggestedPrice);

  // In-stock mapping
  const inStock = raw.inStock !== false;
  const stockQuantity = typeof raw.stock === 'number' ? raw.stock : inStock ? 20 : 0;

  // Images mapping
  const images: string[] = [];
  if (Array.isArray(raw.images)) {
    raw.images.forEach((img) => {
      if (typeof img === 'string' && img.trim().startsWith('http')) {
        images.push(img.trim());
      }
    });
  }
  if (images.length === 0) {
    images.push(
      'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=800&q=80'
    );
  }

  // Variants mapping
  const variants = Array.isArray(raw.variants) ? raw.variants : [];
  const nowIso = new Date().toISOString();

  return {
    id: `prod-bk-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`,
    title,
    name: title,
    slug,
    description,
    price: sellingPrice,
    suggestedPrice,
    stockQuantity,
    inStock,
    variants,
    soldCount: 0,
    sku: String(raw.sku || `BK-${rawId.slice(-6)}`).toUpperCase(),
    categoryId: defaultCategoryId,
    images,
    isPublished: true,
    createdAt: nowIso,
    updatedAt: nowIso,
    updatedBy: 'businesskoro_api_sync',
    rating: 0,
    reviewsCount: 0,
    brand: String(raw.brand || 'BusinessKoro').trim(),
    features: [],
    businessKoroId: rawId,
    externalSource: 'businesskoro',
    stockSyncMatchBy: 'id',
    stockSyncedAt: nowIso,
  };
};

/**
 * Import new products from BusinessKoro while preserving existing website products:
 * - For already-existing matching products: updates ONLY stock fields (never overwrites custom price, title, images, description, or Facebook post history).
 * - For brand-new products: creates a full Firestore product doc with businessKoroId attached for future auto stock sync.
 */
export const syncBusinessKoroProductsToFirestore = async (
  apiKey?: string,
  targetCategoryId: string = 'cat-audio',
  onProgress?: (synced: number, total: number) => void
): Promise<ImportSyncResult> => {
  const rawProducts = await fetchBusinessKoroProducts(apiKey);
  if (!rawProducts || rawProducts.length === 0) {
    return {
      success: true,
      count: 0,
      createdCount: 0,
      updatedStockCount: 0,
      unchangedCount: 0,
      products: [],
      message:
        'Connected to BusinessKoro API successfully, but no products were returned in the feed.',
    };
  }

  const existingProducts = await fetchFirestoreProducts();
  const existingByBkId = new Map<string, Product>();
  const existingById = new Map<string, Product>();
  const existingBySku = new Map<string, Product>();

  for (const p of existingProducts) {
    existingById.set(p.id, p);
    if (p.businessKoroId) existingByBkId.set(p.businessKoroId.trim(), p);
    if (p.sku) existingBySku.set(p.sku.trim().toUpperCase(), p);
  }

  const mappedProducts: Product[] = [];
  let createdCount = 0;
  let updatedStockCount = 0;
  let unchangedCount = 0;
  const nowIso = new Date().toISOString();

  for (let i = 0; i < rawProducts.length; i++) {
    const raw = rawProducts[i];
    const mapped = mapBusinessKoroToStoreProduct(raw, targetCategoryId);
    mappedProducts.push(mapped);

    const bkId = mapped.businessKoroId || '';
    const existing =
      (bkId && existingByBkId.get(bkId)) ||
      existingById.get(mapped.id) ||
      (mapped.sku && existingBySku.get(mapped.sku.toUpperCase()));

    if (existing) {
      const bkInStock = raw.inStock !== false;
      const prevStock = Number(existing.stockQuantity) || 0;
      const prevInStock =
        existing.inStock !== undefined ? Boolean(existing.inStock) : prevStock > 0;
      const nextStock = !bkInStock
        ? 0
        : typeof raw.stock === 'number'
        ? Math.max(0, Math.round(raw.stock))
        : prevStock > 0
        ? prevStock
        : 20;

      const changed =
        nextStock !== prevStock ||
        bkInStock !== prevInStock ||
        existing.businessKoroId !== bkId ||
        existing.externalSource !== 'businesskoro';

      if (changed) {
        await setDoc(
          doc(db, 'products', existing.id),
          {
            stockQuantity: nextStock,
            inStock: bkInStock,
            businessKoroId: bkId,
            externalSource: 'businesskoro',
            stockSyncMatchBy: 'id',
            stockSyncedAt: nowIso,
            updatedAt: nowIso,
          },
          { merge: true }
        );
        updatedStockCount++;
      } else {
        unchangedCount++;
      }
    } else {
      await saveFirestoreProduct(mapped);
      createdCount++;
    }

    onProgress?.(i + 1, rawProducts.length);
  }

  return {
    success: true,
    count: createdCount + updatedStockCount,
    createdCount,
    updatedStockCount,
    unchangedCount,
    products: mappedProducts,
    message: `New imported: ${createdCount}, Existing stock updated: ${updatedStockCount}, Unchanged: ${unchangedCount}.`,
  };
};
