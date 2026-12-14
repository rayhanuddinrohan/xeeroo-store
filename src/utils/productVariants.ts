/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CartItem, Product, ProductColor, ProductSize } from '../types';

/**
 * Collects and deduplicates valid trimmed image URLs from an images array and legacy imageUrl.
 */
export const mergeVariantImages = (images?: unknown, imageUrl?: unknown): string[] => {
  const result: string[] = [];
  if (Array.isArray(images)) {
    for (const item of images) {
      if (typeof item === 'string') {
        const clean = item.trim();
        if (clean && !result.includes(clean)) {
          result.push(clean);
        }
      }
    }
  }
  if (typeof imageUrl === 'string') {
    const clean = imageUrl.trim();
    if (clean && !result.includes(clean)) {
      result.unshift(clean);
    }
  }
  return result;
};

/**
 * Returns all valid image URLs attached to a color or size variant.
 */
export const getVariantImages = (
  variant?: { images?: string[]; imageUrl?: string } | null
): string[] => {
  if (!variant) return [];
  return mergeVariantImages(variant.images, variant.imageUrl);
};

/**
 * Normalizes product color entries (string or object) into typed ProductColor objects.
 */
export const normalizeProductColors = (
  colors?: (string | ProductColor)[]
): ProductColor[] => {
  if (!Array.isArray(colors)) return [];
  return colors
    .map((c): ProductColor | null => {
      if (typeof c === 'string') {
        const trimmed = c.trim();
        return trimmed ? { name: trimmed, hex: '#111827' } : null;
      }
      if (!c || !c.name) return null;
      const parsedPrice =
        c.price !== undefined && c.price !== null && !isNaN(Number(c.price)) && Number(c.price) > 0
          ? Number(c.price)
          : undefined;
      const parsedSellingPrice =
        c.sellingPrice !== undefined &&
        c.sellingPrice !== null &&
        !isNaN(Number(c.sellingPrice)) &&
        Number(c.sellingPrice) > 0
          ? Number(c.sellingPrice)
          : undefined;
      const parsedStock =
        c.stockQuantity !== undefined &&
        c.stockQuantity !== null &&
        !isNaN(Number(c.stockQuantity))
          ? Math.max(0, Math.floor(Number(c.stockQuantity)))
          : undefined;
      const mergedImages = mergeVariantImages(c.images, c.imageUrl);

      return {
        name: c.name.trim(),
        hex: c.hex || '#111827',
        ...(parsedPrice !== undefined ? { price: parsedPrice } : {}),
        ...(parsedSellingPrice !== undefined ? { sellingPrice: parsedSellingPrice } : {}),
        ...(parsedStock !== undefined ? { stockQuantity: parsedStock } : {}),
        ...(mergedImages.length > 0 ? { imageUrl: mergedImages[0], images: mergedImages } : {}),
      };
    })
    .filter((c): c is ProductColor => c !== null);
};

/**
 * Normalizes product size entries (string or object) into typed ProductSize objects.
 */
export const normalizeProductSizes = (
  sizes?: (string | ProductSize)[]
): ProductSize[] => {
  if (!Array.isArray(sizes)) return [];
  return sizes
    .map((s): ProductSize | null => {
      if (typeof s === 'string') {
        const trimmed = s.trim();
        return trimmed ? { name: trimmed } : null;
      }
      if (!s || !s.name) return null;
      const parsedPrice =
        s.price !== undefined && s.price !== null && !isNaN(Number(s.price)) && Number(s.price) > 0
          ? Number(s.price)
          : undefined;
      const parsedSellingPrice =
        s.sellingPrice !== undefined &&
        s.sellingPrice !== null &&
        !isNaN(Number(s.sellingPrice)) &&
        Number(s.sellingPrice) > 0
          ? Number(s.sellingPrice)
          : undefined;
      const parsedStock =
        s.stockQuantity !== undefined &&
        s.stockQuantity !== null &&
        !isNaN(Number(s.stockQuantity))
          ? Math.max(0, Math.floor(Number(s.stockQuantity)))
          : undefined;
      const mergedImages = mergeVariantImages(s.images, s.imageUrl);

      return {
        name: s.name.trim(),
        ...(parsedPrice !== undefined ? { price: parsedPrice } : {}),
        ...(parsedSellingPrice !== undefined ? { sellingPrice: parsedSellingPrice } : {}),
        ...(parsedStock !== undefined ? { stockQuantity: parsedStock } : {}),
        ...(mergedImages.length > 0 ? { imageUrl: mergedImages[0], images: mergedImages } : {}),
      };
    })
    .filter((s): s is ProductSize => s !== null);
};

/**
 * Finds the matching ProductColor variant for a given color name.
 */
export const findColorVariant = (
  product: Pick<Product, 'colors'>,
  selectedColor?: string
): ProductColor | undefined => {
  const normalized = normalizeProductColors(product.colors);
  if (normalized.length === 0) return undefined;
  if (!selectedColor || !selectedColor.trim()) return undefined;
  const target = selectedColor.trim().toLowerCase();
  return normalized.find(c => c.name.toLowerCase() === target);
};

/**
 * Finds the matching ProductSize variant for a given size name.
 */
export const findSizeVariant = (
  product: Pick<Product, 'sizes'>,
  selectedSize?: string
): ProductSize | undefined => {
  const normalized = normalizeProductSizes(product.sizes);
  if (normalized.length === 0) return undefined;
  if (!selectedSize || !selectedSize.trim()) return undefined;
  const target = selectedSize.trim().toLowerCase();
  return normalized.find(s => s.name.toLowerCase() === target);
};

/**
 * Picks the first color name that is in stock (if colors define per-color stock),
 * otherwise falls back to the first color name.
 */
export const pickDefaultColorName = (product: Pick<Product, 'colors' | 'stockQuantity'>): string | undefined => {
  const normalized = normalizeProductColors(product.colors);
  if (normalized.length === 0) return undefined;
  const firstInStock = normalized.find(c => {
    if (c.stockQuantity !== undefined) return c.stockQuantity > 0;
    return product.stockQuantity > 0;
  });
  return (firstInStock || normalized[0]).name;
};

/**
 * Picks the first size name that is in stock (if sizes define per-size stock),
 * otherwise falls back to the first size name.
 */
export const pickDefaultSizeName = (product: Pick<Product, 'sizes' | 'stockQuantity'>): string | undefined => {
  const normalized = normalizeProductSizes(product.sizes);
  if (normalized.length === 0) return undefined;
  const firstInStock = normalized.find(s => {
    if (s.stockQuantity !== undefined) return s.stockQuantity > 0;
    return product.stockQuantity > 0;
  });
  return (firstInStock || normalized[0]).name;
};

/**
 * Resolves the active stock quantity for a product + selected color variant.
 */
export const getEffectiveColorStock = (
  product: Pick<Product, 'colors' | 'stockQuantity'>,
  selectedColor?: string
): number => {
  const variant = findColorVariant(product, selectedColor);
  if (variant && variant.stockQuantity !== undefined) {
    return Math.max(0, Math.floor(Number(variant.stockQuantity)));
  }
  return Math.max(0, Math.floor(Number(product.stockQuantity) || 0));
};

/**
 * Resolves the active selling/checkout price for a product + selected color variant.
 */
export const getEffectiveColorPrice = (
  product: Pick<Product, 'colors' | 'price'>,
  selectedColor?: string
): number => {
  const variant = findColorVariant(product, selectedColor);
  if (variant && variant.price !== undefined && Number(variant.price) > 0) {
    return Number(variant.price);
  }
  return Number(product.price) || 0;
};

/**
 * Resolves the regular/MRP strikethrough price for a product + selected color variant.
 */
export const getEffectiveColorSellingPrice = (
  product: Pick<Product, 'colors' | 'sellingPrice' | 'originalPrice'>,
  selectedColor?: string
): number | undefined => {
  const variant = findColorVariant(product, selectedColor);
  if (variant && variant.sellingPrice !== undefined && Number(variant.sellingPrice) > 0) {
    return Number(variant.sellingPrice);
  }
  if (product.sellingPrice !== undefined && product.sellingPrice !== null && Number(product.sellingPrice) > 0) {
    return Number(product.sellingPrice);
  }
  if (product.originalPrice !== undefined && product.originalPrice !== null && Number(product.originalPrice) > 0) {
    return Number(product.originalPrice);
  }
  return undefined;
};

/**
 * Resolves active stock quantity accounting for BOTH color & size variants.
 */
export const getEffectiveVariantStock = (
  product: Pick<Product, 'colors' | 'sizes' | 'stockQuantity'>,
  selectedColor?: string,
  selectedSize?: string
): number => {
  const colorVar = findColorVariant(product, selectedColor);
  const sizeVar = findSizeVariant(product, selectedSize);
  const hasColorStock = colorVar?.stockQuantity !== undefined;
  const hasSizeStock = sizeVar?.stockQuantity !== undefined;

  if (hasColorStock && hasSizeStock) {
    return Math.max(
      0,
      Math.min(
        Math.floor(Number(colorVar!.stockQuantity)),
        Math.floor(Number(sizeVar!.stockQuantity))
      )
    );
  }
  if (hasSizeStock) {
    return Math.max(0, Math.floor(Number(sizeVar!.stockQuantity)));
  }
  if (hasColorStock) {
    return Math.max(0, Math.floor(Number(colorVar!.stockQuantity)));
  }
  return Math.max(0, Math.floor(Number(product.stockQuantity) || 0));
};

/**
 * Resolves active checkout/selling price accounting for color & size variants.
 */
export const getEffectiveVariantPrice = (
  product: Pick<Product, 'colors' | 'sizes' | 'price'>,
  selectedColor?: string,
  selectedSize?: string
): number => {
  const sizeVar = findSizeVariant(product, selectedSize);
  if (sizeVar && sizeVar.price !== undefined && Number(sizeVar.price) > 0) {
    return Number(sizeVar.price);
  }
  const colorVar = findColorVariant(product, selectedColor);
  if (colorVar && colorVar.price !== undefined && Number(colorVar.price) > 0) {
    return Number(colorVar.price);
  }
  return Number(product.price) || 0;
};

/**
 * Resolves regular/MRP strikethrough price accounting for color & size variants.
 */
export const getEffectiveVariantSellingPrice = (
  product: Pick<Product, 'colors' | 'sizes' | 'sellingPrice' | 'originalPrice'>,
  selectedColor?: string,
  selectedSize?: string
): number | undefined => {
  const sizeVar = findSizeVariant(product, selectedSize);
  if (sizeVar && sizeVar.sellingPrice !== undefined && Number(sizeVar.sellingPrice) > 0) {
    return Number(sizeVar.sellingPrice);
  }
  const colorVar = findColorVariant(product, selectedColor);
  if (colorVar && colorVar.sellingPrice !== undefined && Number(colorVar.sellingPrice) > 0) {
    return Number(colorVar.sellingPrice);
  }
  if (product.sellingPrice !== undefined && product.sellingPrice !== null && Number(product.sellingPrice) > 0) {
    return Number(product.sellingPrice);
  }
  if (product.originalPrice !== undefined && product.originalPrice !== null && Number(product.originalPrice) > 0) {
    return Number(product.originalPrice);
  }
  return undefined;
};

/**
 * Resolves the variant-specific image URL (preferring color or size image when set),
 * falling back to the product's primary image.
 */
export const getEffectiveVariantImage = (
  product: Pick<Product, 'colors' | 'sizes' | 'images'>,
  selectedColor?: string,
  selectedSize?: string,
  prefer: 'color' | 'size' = 'color'
): string => {
  const colorVar = findColorVariant(product, selectedColor);
  const sizeVar = findSizeVariant(product, selectedSize);
  const colorImg = getVariantImages(colorVar)[0];
  const sizeImg = getVariantImages(sizeVar)[0];
  const fallback = (Array.isArray(product.images) && product.images[0]) || '';

  if (prefer === 'size') {
    return sizeImg || colorImg || fallback;
  }
  return colorImg || sizeImg || fallback;
};

/**
 * Resolves the unit price of a CartItem accounting for color & size pricing.
 */
export const getCartItemUnitPrice = (
  item: Pick<CartItem, 'product' | 'selectedColor' | 'selectedSize' | 'unitPrice'>
): number => {
  if (item.selectedColor || item.selectedSize) {
    const variantPrice = getEffectiveVariantPrice(item.product, item.selectedColor, item.selectedSize);
    if (variantPrice > 0) return variantPrice;
  }
  if (item.unitPrice !== undefined && item.unitPrice > 0) {
    return item.unitPrice;
  }
  return Number(item.product.price) || 0;
};

/**
 * Resolves the display image URL for a CartItem accounting for variant images.
 */
export const getCartItemImage = (
  item: Pick<CartItem, 'product' | 'selectedColor' | 'selectedSize' | 'variantImage'>,
  liveProduct?: Product
): string => {
  const prod = liveProduct || item.product;
  const resolved = getEffectiveVariantImage(prod, item.selectedColor, item.selectedSize);
  return resolved || item.variantImage || (Array.isArray(prod.images) ? prod.images[0] : '') || '';
};

/**
 * Computes total product stock from color variants when any color variant specifies stockQuantity.
 * Returns null if no color defines its own stockQuantity.
 */
export const computeTotalStockFromColors = (
  colors?: (string | ProductColor)[]
): number | null => {
  const normalized = normalizeProductColors(colors);
  const withStock = normalized.filter(c => c.stockQuantity !== undefined);
  if (withStock.length === 0) return null;
  return normalized.reduce((sum, c) => sum + (c.stockQuantity ?? 0), 0);
};

/**
 * Computes total product stock from size variants when any size variant specifies stockQuantity.
 * Returns null if no size defines its own stockQuantity.
 */
export const computeTotalStockFromSizes = (
  sizes?: (string | ProductSize)[]
): number | null => {
  const normalized = normalizeProductSizes(sizes);
  const withStock = normalized.filter(s => s.stockQuantity !== undefined);
  if (withStock.length === 0) return null;
  return normalized.reduce((sum, s) => sum + (s.stockQuantity ?? 0), 0);
};
