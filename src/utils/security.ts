/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Client & shared security utilities:
 * - XSS-safe text/URL sanitization
 * - CSPRNG OTP generation
 * - Web Crypto PBKDF2-SHA256 salted password hashing & constant-time verification
 * - Sensitive user field stripping before caching or React state storage
 */

import { User } from '../types';

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const DANGEROUS_TAG_BLOCK_RE = /<\s*(script|style|iframe|object|embed|svg|math|applet|form)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi;
const ANY_HTML_TAG_RE = /<[^>]*>/g;
const EVENT_HANDLER_RE = /\bon[a-z]+\s*=/gi;

/**
 * Strips control characters, script/style/iframe blocks, and HTML tags from single-line user input.
 */
export function sanitizeText(value: unknown, maxLength = 500): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(CONTROL_CHARS_RE, '')
    .replace(DANGEROUS_TAG_BLOCK_RE, '')
    .replace(ANY_HTML_TAG_RE, '')
    .replace(EVENT_HANDLER_RE, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/**
 * Strips dangerous HTML/script tags while preserving intentional line breaks.
 */
export function sanitizeMultilineText(value: unknown, maxLength = 5000): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(CONTROL_CHARS_RE, '')
    .replace(DANGEROUS_TAG_BLOCK_RE, '')
    .replace(ANY_HTML_TAG_RE, '')
    .replace(EVENT_HANDLER_RE, '')
    .trim()
    .slice(0, maxLength);
}

/**
 * Escapes HTML special characters for safe interpolation.
 */
export function escapeHtml(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Validates and sanitizes a URL to prevent javascript:, vbscript:, and data:text/html XSS.
 */
export function sanitizeUrl(rawUrl: unknown, allowMailAndTel = false): string {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.replace(CONTROL_CHARS_RE, '').trim();
  if (!trimmed) return '';

  // Allow root-relative paths (e.g. /xeeroo.jpg), preventing protocol-relative //evil.com
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    const protocol = parsed.protocol.toLowerCase();
    if (protocol === 'https:' || protocol === 'http:') {
      return parsed.toString();
    }
    if (allowMailAndTel && (protocol === 'mailto:' || protocol === 'tel:')) {
      return trimmed;
    }
    return '';
  } catch {
    return '';
  }
}

/**
 * Validates image URLs (allows https/http, root-relative paths, or safe raster data URIs).
 */
export function isSafeImageUrl(rawUrl: unknown): boolean {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) return true;
  return Boolean(sanitizeUrl(trimmed, false));
}

/**
 * Generates a cryptographically secure 6-digit OTP using Web Crypto CSPRNG (never Math.random()).
 */
export function generateSecureOtp(): string {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const buf = new Uint32Array(1);
    // Rejection sampling avoids modulo bias across [0, 900000)
    const maxUnbiased = Math.floor(0xffffffff / 900000) * 900000;
    let rand = 0;
    do {
      crypto.getRandomValues(buf);
      rand = buf[0];
    } while (rand >= maxUnbiased);
    return String(100000 + (rand % 900000));
  }
  throw new Error('Cryptographically secure random generator is unavailable in this environment.');
}

const PBKDF2_PREFIX = 'pbkdf2_sha256';
const PBKDF2_ITERATIONS = 100000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function isPasswordHashed(value: unknown): boolean {
  return typeof value === 'string' && value.startsWith(`${PBKDF2_PREFIX}$`);
}

/**
 * Hashes a password with PBKDF2-SHA256 + 16-byte random salt via Web Crypto API.
 * Format: pbkdf2_sha256$<iterations>$<base64Salt>$<base64Hash>
 */
export async function hashPasswordPBKDF2(password: string): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('Web Crypto SubtleCrypto API is required for secure password hashing.');
  }
  const encoder = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  const hashBytes = new Uint8Array(derivedBits);
  return `${PBKDF2_PREFIX}$${PBKDF2_ITERATIONS}$${bytesToBase64(salt)}$${bytesToBase64(hashBytes)}`;
}

/**
 * Verifies a password against a stored PBKDF2-SHA256 hash using constant-time comparison.
 */
export async function verifyPasswordPBKDF2(password: string, storedHash: string): Promise<boolean> {
  if (!password || !isPasswordHashed(storedHash)) return false;
  if (typeof crypto === 'undefined' || !crypto.subtle) return false;

  try {
    const parts = storedHash.split('$');
    if (parts.length !== 4 || parts[0] !== PBKDF2_PREFIX) return false;
    const iterations = parseInt(parts[1], 10);
    if (!Number.isFinite(iterations) || iterations < 10000 || iterations > 1000000) return false;
    const salt = base64ToBytes(parts[2]);
    const expected = base64ToBytes(parts[3]);

    const encoder = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      encoder.encode(password),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );
    const derivedBits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: salt as unknown as BufferSource,
        iterations,
        hash: 'SHA-256',
      },
      keyMaterial,
      expected.length * 8
    );
    return constantTimeEqual(new Uint8Array(derivedBits), expected);
  } catch {
    return false;
  }
}

/**
 * Removes password/hash secrets from a User object before storing in React state or localStorage.
 */
export function stripSensitiveUserFields<T extends Partial<User> & { passwordHash?: string }>(
  user: T
): Omit<T, 'password' | 'passwordHash'> {
  const { password: _p, passwordHash: _h, ...safe } = user as T & { password?: string; passwordHash?: string };
  return safe;
}
