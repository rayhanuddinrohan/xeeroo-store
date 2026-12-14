/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useStore } from '../../context/StoreContext';
import { formatBDT } from '../../utils/currency';
import { calculateDiscount } from '../../utils/pricing';
import {
  normalizeProductColors,
  normalizeProductSizes,
  findColorVariant,
  findSizeVariant,
  getVariantImages,
  pickDefaultColorName,
  pickDefaultSizeName,
  getEffectiveVariantPrice,
  getEffectiveVariantSellingPrice,
  getEffectiveVariantStock,
} from '../../utils/productVariants';
import { XEEROO_CONTACT } from '../../data/mockData';
import { WhatsAppIcon } from '../common/WhatsAppIcon';
import { UserAvatar } from '../common/UserAvatar';
import { ProductReview, Product } from '../../types';
import { findProductByIdentifier, getProductShortPath, getProductShortUrl, getProductShortCode } from '../../utils/productUrl';
import { fetchFirestoreProductByIdentifier } from '../../lib/firebase';
import { trackViewContent } from '../../utils/pixel.js';
import {
  ArrowLeft,
  ShoppingBag,
  Star,
  Check,
  CheckCircle,
  Truck,
  Shield,
  Layers,
  Edit,
  AlertTriangle,
  Package,
  Maximize2,
  X,
  ChevronLeft,
  ChevronRight,
  MessageCircle,
  FileText,
  ShieldCheck,
  Zap,
  RotateCcw,
  Clock,
  Award,
  Flame,
  ThumbsUp,
  Send,
  MessageSquarePlus,
  Pencil,
  Trash2,
  LogIn,
} from 'lucide-react';

export const ProductDetail: React.FC = () => {
  const {
    products,
    isProductsLoading,
    selectedProductId,
    setSelectedProductId,
    setViewMode,
    categories,
    addToCart,
    openCheckoutModal,
    openLoginModal,
    addToast,
    currentUser,
    setDashboardTab,
    addProductReview,
    updateProductReview,
    deleteProductReview,
    navigateToStore,
    navigateToDashboard,
    navigateToProduct,
  } = useStore();

  const [remoteProduct, setRemoteProduct] = useState<Product | null>(null);
  const [isRemoteFetching, setIsRemoteFetching] = useState<boolean>(false);

  const storeMatchedProduct = useMemo(
    () => findProductByIdentifier(products, selectedProductId),
    [products, selectedProductId]
  );

  useEffect(() => {
    let cancelled = false;
    if (!selectedProductId || storeMatchedProduct) {
      setIsRemoteFetching(false);
      return;
    }

    setIsRemoteFetching(true);
    fetchFirestoreProductByIdentifier(selectedProductId)
      .then(found => {
        if (!cancelled) {
          setRemoteProduct(found);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRemoteProduct(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsRemoteFetching(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedProductId, storeMatchedProduct]);

  const product =
    storeMatchedProduct ||
    (remoteProduct && (!selectedProductId || findProductByIdentifier([remoteProduct], selectedProductId))
      ? remoteProduct
      : undefined) ||
    (products.length > 0 && !selectedProductId ? products[0] : undefined);
  const category = categories.find(c => c.id === product?.categoryId);

  // Parsed color & size options
  const productColors = useMemo(() => {
    return normalizeProductColors(product?.colors);
  }, [product?.colors]);

  const productSizes = useMemo(() => {
    return normalizeProductSizes(product?.sizes);
  }, [product?.sizes]);

  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [imageViewMode, setImageViewMode] = useState<'gallery' | 'color' | 'size'>('color');
  const [selectedQuantity, setSelectedQuantity] = useState(1);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'specs' | 'reviews' | 'warranty'>('overview');

  // Multi-Color & Multi-Size variant selection state
  const [selectedColor, setSelectedColor] = useState<string>('');
  const [selectedSize, setSelectedSize] = useState<string>('');

  const activeColorName = useMemo(() => {
    if (!product) return '';
    return selectedColor || pickDefaultColorName(product) || '';
  }, [product, selectedColor]);

  const activeSizeName = useMemo(() => {
    if (!product) return '';
    return selectedSize || pickDefaultSizeName(product) || '';
  }, [product, selectedSize]);

  const activePrice = useMemo(() => {
    if (!product) return 0;
    return getEffectiveVariantPrice(product, activeColorName, activeSizeName);
  }, [product, activeColorName, activeSizeName]);

  const activeSellingPrice = useMemo(() => {
    if (!product) return undefined;
    return getEffectiveVariantSellingPrice(product, activeColorName, activeSizeName);
  }, [product, activeColorName, activeSizeName]);

  const activeStock = useMemo(() => {
    if (!product) return 0;
    return getEffectiveVariantStock(product, activeColorName, activeSizeName);
  }, [product, activeColorName, activeSizeName]);

  // Auto-calculated discount percentage and total savings amount for active variant
  const discount = useMemo(() => {
    if (!product) {
      return calculateDiscount(0, 0);
    }
    return calculateDiscount(activeSellingPrice, activePrice);
  }, [product, activeSellingPrice, activePrice]);

  // Related products dynamically from the exact same category (excluding current product), with priority items first
  const relatedProducts = useMemo(() => {
    if (!product) return [];
    return products
      .filter(p => p.categoryId === product.categoryId && p.id !== product.id && p.isPublished)
      .sort((a, b) => {
        const aPriority = typeof a.priority === 'number' && a.priority > 0 ? a.priority : null;
        const bPriority = typeof b.priority === 'number' && b.priority > 0 ? b.priority : null;
        if (aPriority !== null && bPriority !== null) return aPriority - bPriority;
        if (aPriority !== null) return -1;
        if (bPriority !== null) return 1;
        return 0;
      })
      .slice(0, 4);
  }, [products, product?.categoryId, product?.id]);

  // Interactive Product Review & Rating System State
  const [reviewRating, setReviewRating] = useState(5);
  const [hoverRating, setHoverRating] = useState(0);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewerName, setReviewerName] = useState(currentUser?.fullName || '');
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);
  const [showReviewForm, setShowReviewForm] = useState(false);

  // Edit & Delete review state
  const [editingReviewId, setEditingReviewId] = useState<string | null>(null);
  const [editRating, setEditRating] = useState<number>(5);
  const [editHoverRating, setEditHoverRating] = useState<number>(0);
  const [editComment, setEditComment] = useState<string>('');
  const [isUpdatingReview, setIsUpdatingReview] = useState(false);
  const [deletingReviewId, setDeletingReviewId] = useState<string | null>(null);

  const handleOpenReviewForm = () => {
    if (!currentUser) {
      addToast('Please sign in or create an account to write a review.', 'warning');
      openLoginModal();
      return;
    }
    setShowReviewForm(prev => !prev);
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product) return;
    if (!currentUser) {
      addToast('Please sign in or create an account to write a review.', 'warning');
      openLoginModal();
      return;
    }
    if (!reviewComment.trim()) {
      addToast('Please write a comment for your review.', 'warning');
      return;
    }
    setIsSubmittingReview(true);
    try {
      const ok = await addProductReview(product.id, {
        rating: reviewRating,
        comment: reviewComment,
        reviewerName: reviewerName.trim() || currentUser?.fullName || 'Customer',
        userGender: currentUser?.gender || 'male',
      });
      if (ok) {
        setReviewComment('');
        setShowReviewForm(false);
      }
    } finally {
      setIsSubmittingReview(false);
    }
  };

  const startEditReview = (rev: ProductReview) => {
    setEditingReviewId(rev.id);
    setEditRating(rev.rating);
    setEditHoverRating(0);
    setEditComment(rev.comment);
  };

  const cancelEditReview = () => {
    setEditingReviewId(null);
    setEditRating(5);
    setEditComment('');
  };

  const handleSaveEditReview = async (reviewId: string) => {
    if (!product) return;
    if (!editComment.trim()) {
      addToast('Review comment cannot be empty.', 'warning');
      return;
    }
    setIsUpdatingReview(true);
    try {
      const ok = await updateProductReview(product.id, reviewId, {
        rating: editRating,
        comment: editComment,
      });
      if (ok) {
        setEditingReviewId(null);
      }
    } finally {
      setIsUpdatingReview(false);
    }
  };

  const handleDeleteReview = async (reviewId: string) => {
    if (!product) return;
    if (window.confirm('Are you sure you want to delete this review? This action cannot be undone.')) {
      setDeletingReviewId(reviewId);
      try {
        await deleteProductReview(product.id, reviewId);
      } finally {
        setDeletingReviewId(null);
      }
    }
  };

  const lastTrackedProductIdRef = useRef<string | null>(null);

  // Always scroll to top when opening or switching product detail, and auto-select default color and size
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    setSelectedQuantity(1);
    setActiveImageIndex(0);

    if (product) {
      if (lastTrackedProductIdRef.current !== product.id) {
        lastTrackedProductIdRef.current = product.id;
        trackViewContent(product);
      }

      const defaultCol = pickDefaultColorName(product) || '';
      const defaultSz = pickDefaultSizeName(product) || '';
      setSelectedColor(defaultCol);
      setSelectedSize(defaultSz);

      const defColVar = findColorVariant(product, defaultCol);
      const defSzVar = findSizeVariant(product, defaultSz);
      if (getVariantImages(defColVar).length > 0) {
        setImageViewMode('color');
      } else if (getVariantImages(defSzVar).length > 0) {
        setImageViewMode('size');
      } else {
        setImageViewMode('gallery');
      }
    } else {
      setImageViewMode('gallery');
    }
  }, [product?.id]);

  // Keep selected quantity clamped to the active color's stock
  useEffect(() => {
    if (activeStock > 0 && selectedQuantity > activeStock) {
      setSelectedQuantity(activeStock);
    }
  }, [activeStock, selectedQuantity]);

  if (!product) {
    if (isProductsLoading || isRemoteFetching || products.length === 0) {
      return (
        <div className="text-center py-24 bg-white rounded-2xl border border-gray-200 p-8 shadow-xs max-w-lg mx-auto my-12 space-y-4">
          <div className="w-10 h-10 border-3 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto"></div>
          <h3 className="text-sm font-bold text-gray-900">Loading Product Details...</h3>
          <p className="text-xs text-gray-400">Connecting to XEEROO database</p>
        </div>
      );
    }

    return (
      <div className="text-center py-20 bg-white rounded-2xl border border-gray-200 p-8 shadow-xs max-w-lg mx-auto my-12">
        <Package className="w-12 h-12 text-gray-400 mx-auto mb-3" />
        <h3 className="text-base font-bold text-gray-900 mb-1">Product Not Found</h3>
        <p className="text-xs text-gray-500 mb-5">
          The requested product could not be found or may have been unlisted.
        </p>
        <a
          href="/#/"
          onClick={(e) => {
            e.preventDefault();
            navigateToStore();
          }}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white rounded-xl shadow-xs transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Return to Store Catalog</span>
        </a>
      </div>
    );
  }

  const isOutOfStock = activeStock <= 0;
  const isLowStock = activeStock > 0 && activeStock <= 5;
  const isStaff = currentUser?.role === 'moderator' || currentUser?.role === 'admin';

  const handleQuantityChange = (delta: number) => {
    setSelectedQuantity(prev => {
      const next = prev + delta;
      if (next < 1) return 1;
      if (next > activeStock) return Math.max(1, activeStock);
      return next;
    });
  };

  const handleSelectColor = (colorName: string) => {
    setSelectedColor(colorName);
    const colVariant = findColorVariant(product, colorName);
    if (getVariantImages(colVariant).length > 0) {
      setImageViewMode('color');
      setActiveImageIndex(0);
    } else if (imageViewMode === 'color') {
      const szVariant = findSizeVariant(product, activeSizeName);
      setImageViewMode(getVariantImages(szVariant).length > 0 ? 'size' : 'gallery');
      setActiveImageIndex(0);
    }
    const nextVariantStock = getEffectiveVariantStock(product, colorName, activeSizeName);
    if (nextVariantStock > 0) {
      setSelectedQuantity(prev => Math.max(1, Math.min(prev, nextVariantStock)));
    }
  };

  const handleSelectSize = (sizeName: string) => {
    setSelectedSize(sizeName);
    const sizeVariant = findSizeVariant(product, sizeName);
    if (getVariantImages(sizeVariant).length > 0) {
      setImageViewMode('size');
      setActiveImageIndex(0);
    } else if (imageViewMode === 'size') {
      const colVariant = findColorVariant(product, activeColorName);
      setImageViewMode(getVariantImages(colVariant).length > 0 ? 'color' : 'gallery');
      setActiveImageIndex(0);
    }
    const nextVariantStock = getEffectiveVariantStock(product, activeColorName, sizeName);
    if (nextVariantStock > 0) {
      setSelectedQuantity(prev => Math.max(1, Math.min(prev, nextVariantStock)));
    }
  };

  const handleAddToCart = () => {
    if (!isOutOfStock) {
      addToCart(product, selectedQuantity, activeColorName || undefined, activeSizeName || undefined);
    }
  };

  const handleBuyNow = () => {
    if (!isOutOfStock) {
      addToCart(product, selectedQuantity, activeColorName || undefined, activeSizeName || undefined);
      openCheckoutModal();
    }
  };

  const handleEditInDashboard = () => {
    setSelectedProductId(product.id);
    setDashboardTab('products');
    navigateToDashboard('products');
  };

  const activeColorVariant = findColorVariant(product, activeColorName);
  const activeSizeVariant = findSizeVariant(product, activeSizeName);
  const activeColorImages = getVariantImages(activeColorVariant);
  const activeSizeImages = getVariantImages(activeSizeVariant);

  // Unified ordered slide list combining active variant images (multiple!), product gallery, and other variant photos
  const viewerSlides = (() => {
    const slides: {
      url: string;
      source: 'color' | 'size' | 'gallery';
      tag?: string;
      variantName?: string;
    }[] = [];
    const seen = new Set<string>();
    const colorImgs = activeColorImages;
    const sizeImgs = activeSizeImages;
    const galleryImgs = Array.isArray(product.images) ? product.images.filter(Boolean) : [];

    const pushList = (
      urls: string[],
      source: 'color' | 'size' | 'gallery',
      label?: string,
      variantName?: string
    ) => {
      urls.forEach((url, idx) => {
        if (!url || seen.has(url)) return;
        seen.add(url);
        const countSuffix = urls.length > 1 ? ` (${idx + 1}/${urls.length})` : '';
        slides.push({
          url,
          source,
          tag: label ? `${label}${countSuffix}` : undefined,
          variantName,
        });
      });
    };

    if (imageViewMode === 'size') {
      if (sizeImgs.length > 0) {
        pushList(sizeImgs, 'size', `Size: ${activeSizeVariant?.name || ''}`, activeSizeVariant?.name);
      }
      if (colorImgs.length > 0) {
        pushList(colorImgs, 'color', `Color: ${activeColorVariant?.name || ''}`, activeColorVariant?.name);
      }
      pushList(galleryImgs, 'gallery');
    } else if (imageViewMode === 'color') {
      if (colorImgs.length > 0) {
        pushList(colorImgs, 'color', `Color: ${activeColorVariant?.name || ''}`, activeColorVariant?.name);
      }
      if (sizeImgs.length > 0) {
        pushList(sizeImgs, 'size', `Size: ${activeSizeVariant?.name || ''}`, activeSizeVariant?.name);
      }
      pushList(galleryImgs, 'gallery');
    } else {
      pushList(galleryImgs, 'gallery');
      if (colorImgs.length > 0) {
        pushList(colorImgs, 'color', `Color: ${activeColorVariant?.name || ''}`, activeColorVariant?.name);
      }
      if (sizeImgs.length > 0) {
        pushList(sizeImgs, 'size', `Size: ${activeSizeVariant?.name || ''}`, activeSizeVariant?.name);
      }
    }

    // Append remaining color & size variation images so all variation photos remain accessible
    productColors.forEach(c => {
      if (c.name.toLowerCase() === activeColorName.toLowerCase()) return;
      const imgs = getVariantImages(c);
      if (imgs.length > 0) {
        pushList(imgs, 'color', `Color: ${c.name}`, c.name);
      }
    });
    productSizes.forEach(sz => {
      if (sz.name.toLowerCase() === activeSizeName.toLowerCase()) return;
      const imgs = getVariantImages(sz);
      if (imgs.length > 0) {
        pushList(imgs, 'size', `Size: ${sz.name}`, sz.name);
      }
    });

    return slides;
  })();

  const safeImageIndex =
    viewerSlides.length > 0 ? Math.min(activeImageIndex, viewerSlides.length - 1) : 0;
  const activeSlide = viewerSlides[safeImageIndex];
  const currentImage = activeSlide?.url || '';
  const activeVariantBanner = activeSlide?.tag || null;

  const productPath = getProductShortPath(product);
  const productUrl = getProductShortUrl(product);

  const variantMessageLines = [
    activeColorName ? `🎨 Color: ${activeColorName}` : null,
    activeSizeName ? `📏 Size: ${activeSizeName}` : null,
  ].filter(Boolean).join('\n');

  const whatsappOrderUrl = `https://wa.me/8801570243005?text=${encodeURIComponent(
    `Hello! I would like to order this product:
📦 Product: ${product.title}
${variantMessageLines ? `${variantMessageLines}\n` : ''}💰 Price: ${formatBDT(activePrice * selectedQuantity)}
🔢 Quantity: ${selectedQuantity}
🔗 Link: ${productUrl}

My Delivery Address:`
  )}`;

  return (
    <div className="w-full py-4 space-y-12">
      {/* Breadcrumb & Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <a
          id="btn-back-to-store"
          href="/#/"
          onClick={(e) => {
            e.preventDefault();
            navigateToStore();
          }}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-600 hover:text-gray-900 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Storefront</span>
        </a>

        {isStaff && (
          <button
            onClick={handleEditInDashboard}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 transition-colors cursor-pointer shadow-xs"
          >
            <Edit className="w-3.5 h-3.5 text-cyan-400" />
            <span>Manage Product (Staff Edit)</span>
          </button>
        )}
      </div>

      {/* Main Product Card */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden p-6 sm:p-8 lg:p-10">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-14">
          {/* Left Column: Image Gallery & Full View Trigger */}
          <div>
            <div className="relative aspect-4/3 rounded-xl overflow-hidden bg-gray-100 border border-gray-200 mb-4 group flex items-center justify-center">
              {currentImage ? (
                <>
                  <img
                    src={currentImage}
                    alt={product.title}
                    className="w-full h-full object-cover object-center transition-transform duration-300 group-hover:scale-105 cursor-zoom-in"
                    onClick={() => setIsLightboxOpen(true)}
                  />

                  {/* Slide Counter Pill */}
                  {viewerSlides.length > 1 && (
                    <div className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-black/70 text-white text-[11px] font-bold font-mono backdrop-blur-xs shadow-sm z-10">
                      {safeImageIndex + 1} / {viewerSlides.length}
                    </div>
                  )}

                  {/* Inline Prev / Next Slide Arrows on Main Image */}
                  {viewerSlides.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveImageIndex(prev => (prev <= 0 ? viewerSlides.length - 1 : prev - 1));
                        }}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 z-10 p-2 rounded-full bg-black/60 hover:bg-black/85 text-white border border-white/20 shadow-md transition-all cursor-pointer"
                        aria-label="Previous product image"
                      >
                        <ChevronLeft className="w-5 h-5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveImageIndex(prev => (prev >= viewerSlides.length - 1 ? 0 : prev + 1));
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 z-10 p-2 rounded-full bg-black/60 hover:bg-black/85 text-white border border-white/20 shadow-md transition-all cursor-pointer"
                        aria-label="Next product image"
                      >
                        <ChevronRight className="w-5 h-5" />
                      </button>
                    </>
                  )}

                  {activeVariantBanner && (
                    <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded-lg bg-black/75 text-white text-[11px] font-bold backdrop-blur-xs shadow-sm z-10">
                      {activeVariantBanner}
                    </div>
                  )}

                  {/* Full view button overlay */}
                  <button
                    id="btn-open-full-view"
                    onClick={() => setIsLightboxOpen(true)}
                    className="absolute bottom-3 right-3 px-3 py-1.5 rounded-lg bg-black/75 hover:bg-black text-white text-xs font-semibold flex items-center gap-1.5 backdrop-blur-xs transition-all shadow-md cursor-pointer z-10"
                    title="Open full view image"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>Full View</span>
                  </button>
                </>
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center text-gray-400 p-8">
                  <Package className="w-16 h-16 text-gray-300 mb-2" />
                  <span className="text-sm font-medium text-gray-400">No Image Available</span>
                </div>
              )}

              {!product.isPublished && (
                <div className="absolute top-4 left-4 z-10">
                  <span className="px-3 py-1 rounded-md text-xs font-bold bg-amber-500 text-white shadow-md uppercase tracking-wider">
                    Unpublished Draft
                  </span>
                </div>
              )}
            </div>

            {/* Thumbnail selector (shows all variant + gallery images) */}
            {viewerSlides.length > 0 && (
              <div className="flex items-center gap-3 overflow-x-auto pb-2">
                {viewerSlides.map((slide, idx) => (
                  <button
                    key={`${slide.url}-${idx}`}
                    type="button"
                    onClick={() => setActiveImageIndex(idx)}
                    className={`relative w-20 h-20 rounded-lg overflow-hidden border-2 transition-all shrink-0 cursor-pointer ${
                      safeImageIndex === idx
                        ? slide.source === 'color'
                          ? 'border-purple-600 ring-2 ring-purple-200'
                          : slide.source === 'size'
                          ? 'border-blue-600 ring-2 ring-blue-200'
                          : 'border-blue-600 ring-2 ring-blue-100'
                        : 'border-gray-200 hover:border-gray-300 opacity-80 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={slide.url}
                      alt={slide.tag || `Thumbnail ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                    {slide.source !== 'gallery' && (
                      <span
                        className={`absolute bottom-0 inset-x-0 text-[9px] font-bold text-white text-center truncate px-1 py-0.5 ${
                          slide.source === 'color' ? 'bg-purple-700/85' : 'bg-blue-700/85'
                        }`}
                      >
                        {slide.variantName || (slide.source === 'color' ? activeColorVariant?.name : activeSizeVariant?.name)}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right Column: Product Details */}
          <div className="flex flex-col justify-between">
            <div>
              {/* Category, Brand, & Sold Count (SKU removed per request) */}
              <div className="flex flex-wrap items-center justify-between text-xs text-gray-500 mb-2 gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-blue-600 uppercase tracking-wide">
                    {category?.name || 'General Hardware'}
                  </span>
                  <span>•</span>
                  <span className="text-gray-600 font-medium">{product.brand}</span>
                </div>
                <span className="font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full flex items-center gap-1 text-[11px]">
                  <Flame className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                  <span>{product.soldCount || 0} pcs sold</span>
                </span>
              </div>

              {/* Title */}
              <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900 tracking-tight leading-snug mb-3">
                {product.title}
              </h1>

              {/* Rating & Reviews & Sold info */}
              <div className="flex items-center gap-3 mb-4 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('reviews');
                    const el = document.getElementById('reviews-section');
                    if (el) el.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="flex items-center gap-1.5 hover:opacity-80 transition-opacity cursor-pointer group"
                  title="View customer reviews"
                >
                  <div className="flex items-center text-amber-500">
                    {[...Array(5)].map((_, i) => (
                      <Star
                        key={i}
                        className={`w-4 h-4 ${
                          product.reviewsCount > 0 && i < Math.floor(product.rating || 0)
                            ? 'fill-amber-400 text-amber-400'
                            : 'text-gray-200'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-xs font-bold text-gray-800">
                    {product.reviewsCount > 0 ? `${product.rating.toFixed(1)} / 5.0` : 'No ratings yet'}
                  </span>
                  <span className="text-xs text-blue-600 font-medium group-hover:underline">
                    ({product.reviewsCount} customer {product.reviewsCount === 1 ? 'review' : 'reviews'})
                  </span>
                </button>
                <span className="text-gray-300">•</span>
                <span className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2.5 py-0.5 rounded-full flex items-center gap-1 shadow-2xs">
                  <Flame className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                  <span>{product.soldCount || 0} pcs sold</span>
                </span>
                <span className="text-gray-300">•</span>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('reviews');
                    setShowReviewForm(true);
                    const el = document.getElementById('reviews-section');
                    if (el) el.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="text-xs font-bold text-blue-600 hover:text-blue-800 hover:underline flex items-center gap-1 cursor-pointer bg-blue-50 px-2.5 py-1 rounded-full border border-blue-200"
                >
                  <MessageSquarePlus className="w-3.5 h-3.5" />
                  <span>Rate & Review</span>
                </button>
              </div>

              {/* Price & Stock status with Dual Pricing and Percentage Discount */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 pb-6 border-b border-gray-100">
                <div className="space-y-1.5">
                  <div className="flex items-baseline gap-3 flex-wrap">
                    <span className="text-3xl sm:text-4xl font-extrabold text-gray-900 font-mono tracking-tight">
                      {formatBDT(activePrice)}
                    </span>
                    {discount.hasDiscount && (
                      <>
                        <span className="text-base sm:text-lg text-gray-400 line-through font-mono">
                          {formatBDT(discount.sellingPrice)}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-rose-600 text-white shadow-2xs">
                          -{discount.discountPercent}% OFF
                        </span>
                      </>
                    )}
                  </div>
                  {discount.hasDiscount && (
                    <p className="text-xs font-bold text-emerald-700 flex items-center gap-1.5">
                      <span>🎉 Special Offer: You save</span>
                      <span className="font-mono underline">{formatBDT(discount.savingsAmount)}</span>
                      <span>({discount.discountPercent}% off regular price)</span>
                    </p>
                  )}
                </div>

                <div>
                  {isOutOfStock ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-700">
                      <span className="w-2 h-2 rounded-full bg-gray-400"></span>
                      {(activeColorName || activeSizeName)
                        ? `${[activeColorName, activeSizeName].filter(Boolean).join(' / ')}: Out of Stock (0 pcs)`
                        : 'Currently Out of Stock (0 pcs)'}
                    </span>
                  ) : isLowStock ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                      <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping"></span>
                      Low Inventory: Only {activeStock} pcs remaining
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                      <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                      In Stock ({activeStock} pcs available)
                    </span>
                  )}
                </div>
              </div>

              {/* Description */}
              <div className="mb-6">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">
                  Product Overview
                </h3>
                <p className="text-sm text-gray-600 leading-relaxed">
                  {product.description}
                </p>
              </div>

              {/* Features list */}
              {product.features && product.features.length > 0 && (
                <div className="mb-8">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2.5">
                    Key Specifications
                  </h3>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-gray-700">
                    {product.features.map((feature, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <CheckCircle className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Multi-Color & Multi-Size Options Selection */}
            {(productColors.length > 0 || productSizes.length > 0) && (
              <div className="mb-6 space-y-4 p-4 rounded-2xl bg-slate-50/90 border border-slate-200">
                {/* Color Selection */}
                {productColors.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-gray-800">
                        Color: <span className="text-purple-700 font-extrabold">{activeColorName}</span>
                      </span>
                      <span className="text-[10px] text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full font-bold">
                        {activeStock > 0 ? `${activeStock} pcs • ${formatBDT(activePrice)}` : 'Out of stock'}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {productColors.map((c) => {
                        const isChosen = activeColorName.toLowerCase() === c.name.toLowerCase();
                        const colStock = c.stockQuantity !== undefined ? c.stockQuantity : product.stockQuantity;
                        const colOut = colStock <= 0;
                        const hasCustomPrice = c.price !== undefined && c.price > 0 && c.price !== product.price;
                        const colImgs = getVariantImages(c);
                        const colThumb = colImgs[0];
                        return (
                          <button
                            key={c.name}
                            type="button"
                            onClick={() => handleSelectColor(c.name)}
                            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                              isChosen
                                ? 'bg-purple-600 text-white border-purple-600 shadow-sm ring-2 ring-purple-300 ring-offset-1 scale-[1.02]'
                                : colOut
                                ? 'bg-gray-100 text-gray-400 border-gray-200 opacity-75 hover:opacity-100'
                                : 'bg-white text-gray-800 border-gray-300 hover:border-gray-400 hover:bg-gray-50'
                            }`}
                          >
                            {colThumb ? (
                              <img
                                src={colThumb}
                                alt={c.name}
                                className={`w-5 h-5 rounded-full object-cover border shrink-0 ${
                                  isChosen ? 'border-white/70 shadow-xs' : 'border-black/20'
                                }`}
                              />
                            ) : (
                              <span
                                className={`w-3.5 h-3.5 rounded-full border shrink-0 ${
                                  isChosen ? 'border-white/50 shadow-xs' : 'border-black/20'
                                }`}
                                style={{ backgroundColor: c.hex || '#111827' }}
                              />
                            )}
                            <span className={colOut && !isChosen ? 'line-through' : ''}>{c.name}</span>
                            {colImgs.length > 1 && (
                              <span
                                className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${
                                  isChosen
                                    ? 'bg-white/25 text-white'
                                    : 'bg-purple-50 text-purple-700 border border-purple-200'
                                }`}
                              >
                                {colImgs.length} photos
                              </span>
                            )}
                            {hasCustomPrice && (
                              <span
                                className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                                  isChosen
                                    ? 'bg-white/20 text-white'
                                    : 'bg-blue-50 text-blue-700 border border-blue-200'
                                }`}
                              >
                                {formatBDT(c.price!)}
                              </span>
                            )}
                            {c.stockQuantity !== undefined && (
                              <span
                                className={`text-[10px] font-mono ${
                                  isChosen
                                    ? 'text-purple-100'
                                    : colOut
                                    ? 'text-rose-500 font-bold'
                                    : 'text-gray-500'
                                }`}
                              >
                                ({colOut ? '0' : `${c.stockQuantity}`})
                              </span>
                            )}
                            {isChosen && <Check className="w-3.5 h-3.5 ml-0.5" />}
                          </button>
                        );
                      })}
                    </div>

                    {/* All Photos for Selected Color Variant */}
                    {activeColorImages.length > 0 && (
                      <div className="pt-2 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-bold text-purple-800">
                            {activeColorName} Photos ({activeColorImages.length})
                          </span>
                          <span className="text-[10px] text-gray-500">Click any photo to view large</span>
                        </div>
                        <div className="flex items-center gap-2 overflow-x-auto pb-1">
                          {activeColorImages.map((imgUrl, idx) => {
                            const slideIdx = viewerSlides.findIndex(s => s.url === imgUrl);
                            const isCurrent = currentImage === imgUrl;
                            return (
                              <button
                                key={`${imgUrl}-${idx}`}
                                type="button"
                                onClick={() => {
                                  setImageViewMode('color');
                                  if (slideIdx >= 0) setActiveImageIndex(slideIdx);
                                }}
                                className={`relative w-14 h-14 sm:w-16 sm:h-16 rounded-xl overflow-hidden border-2 shrink-0 transition-all cursor-pointer ${
                                  isCurrent
                                    ? 'border-purple-600 ring-2 ring-purple-200 scale-[1.03]'
                                    : 'border-purple-200 hover:border-purple-400 opacity-85 hover:opacity-100'
                                }`}
                              >
                                <img
                                  src={imgUrl}
                                  alt={`${activeColorName} photo ${idx + 1}`}
                                  className="w-full h-full object-cover"
                                />
                                <span className="absolute top-0.5 right-0.5 px-1 rounded bg-black/70 text-[9px] font-bold text-white">
                                  #{idx + 1}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Size Selection */}
                {productSizes.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-gray-800">
                        Size: <span className="text-blue-700 font-extrabold">{activeSizeName}</span>
                      </span>
                      <span className="text-[10px] text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full font-bold">
                        {activeStock > 0 ? `${activeStock} pcs • ${formatBDT(activePrice)}` : 'Out of stock'}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {productSizes.map((sz) => {
                        const isChosen = activeSizeName.toLowerCase() === sz.name.toLowerCase();
                        const szStock = sz.stockQuantity !== undefined ? sz.stockQuantity : product.stockQuantity;
                        const szOut = szStock <= 0;
                        const hasCustomPrice = sz.price !== undefined && sz.price > 0 && sz.price !== product.price;
                        const szImgs = getVariantImages(sz);
                        const szThumb = szImgs[0];
                        return (
                          <button
                            key={sz.name}
                            type="button"
                            onClick={() => handleSelectSize(sz.name)}
                            className={`inline-flex items-center gap-1.5 min-w-10 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                              isChosen
                                ? 'bg-blue-600 text-white border-blue-600 shadow-sm ring-2 ring-blue-300 ring-offset-1 scale-[1.02]'
                                : szOut
                                ? 'bg-gray-100 text-gray-400 border-gray-200 opacity-75 hover:opacity-100'
                                : 'bg-white text-gray-800 border-gray-300 hover:border-gray-400 hover:bg-gray-50'
                            }`}
                          >
                            {szThumb && (
                              <img
                                src={szThumb}
                                alt={sz.name}
                                className={`w-5 h-5 rounded object-cover border shrink-0 ${
                                  isChosen ? 'border-white/70' : 'border-gray-300'
                                }`}
                              />
                            )}
                            <span className={szOut && !isChosen ? 'line-through' : ''}>{sz.name}</span>
                            {szImgs.length > 1 && (
                              <span
                                className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${
                                  isChosen
                                    ? 'bg-white/25 text-white'
                                    : 'bg-blue-50 text-blue-700 border border-blue-200'
                                }`}
                              >
                                {szImgs.length} photos
                              </span>
                            )}
                            {hasCustomPrice && (
                              <span
                                className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                                  isChosen
                                    ? 'bg-white/20 text-white'
                                    : 'bg-blue-50 text-blue-700 border border-blue-200'
                                }`}
                              >
                                {formatBDT(sz.price!)}
                              </span>
                            )}
                            {sz.stockQuantity !== undefined && (
                              <span
                                className={`text-[10px] font-mono ${
                                  isChosen
                                    ? 'text-blue-100'
                                    : szOut
                                    ? 'text-rose-500 font-bold'
                                    : 'text-gray-500'
                                }`}
                              >
                                ({szOut ? '0' : `${sz.stockQuantity}`})
                              </span>
                            )}
                            {isChosen && <Check className="w-3.5 h-3.5 ml-0.5" />}
                          </button>
                        );
                      })}
                    </div>

                    {/* All Photos for Selected Size Variant */}
                    {activeSizeImages.length > 0 && (
                      <div className="pt-2 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-bold text-blue-800">
                            Size {activeSizeName} Photos ({activeSizeImages.length})
                          </span>
                          <span className="text-[10px] text-gray-500">Click any photo to view large</span>
                        </div>
                        <div className="flex items-center gap-2 overflow-x-auto pb-1">
                          {activeSizeImages.map((imgUrl, idx) => {
                            const slideIdx = viewerSlides.findIndex(s => s.url === imgUrl);
                            const isCurrent = currentImage === imgUrl;
                            return (
                              <button
                                key={`${imgUrl}-${idx}`}
                                type="button"
                                onClick={() => {
                                  setImageViewMode('size');
                                  if (slideIdx >= 0) setActiveImageIndex(slideIdx);
                                }}
                                className={`relative w-14 h-14 sm:w-16 sm:h-16 rounded-xl overflow-hidden border-2 shrink-0 transition-all cursor-pointer ${
                                  isCurrent
                                    ? 'border-blue-600 ring-2 ring-blue-200 scale-[1.03]'
                                    : 'border-blue-200 hover:border-blue-400 opacity-85 hover:opacity-100'
                                }`}
                              >
                                <img
                                  src={imgUrl}
                                  alt={`${activeSizeName} photo ${idx + 1}`}
                                  className="w-full h-full object-cover"
                                />
                                <span className="absolute top-0.5 right-0.5 px-1 rounded bg-black/70 text-[9px] font-bold text-white">
                                  #{idx + 1}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Purchase & Quantity Actions (Online Order & WhatsApp) */}
            <div className="pt-6 border-t border-gray-100 space-y-3">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                {/* Quantity Counter */}
                <div className="flex items-center border border-gray-200 rounded-xl overflow-hidden shrink-0 self-start sm:self-auto bg-gray-50">
                  <button
                    onClick={() => handleQuantityChange(-1)}
                    disabled={isOutOfStock || selectedQuantity <= 1}
                    className="px-3.5 py-3 text-sm font-bold text-gray-600 hover:bg-gray-100 disabled:opacity-40 transition-colors cursor-pointer"
                  >
                    -
                  </button>
                  <span className="px-4 py-3 text-sm font-semibold text-gray-900 min-w-10 text-center font-mono">
                    {selectedQuantity}
                  </span>
                  <button
                    onClick={() => handleQuantityChange(1)}
                    disabled={isOutOfStock || selectedQuantity >= activeStock}
                    className="px-3.5 py-3 text-sm font-bold text-gray-600 hover:bg-gray-100 disabled:opacity-40 transition-colors cursor-pointer"
                  >
                    +
                  </button>
                </div>

                {/* Primary Buy Now / Online Order Button */}
                {isOutOfStock ? (
                  <button
                    type="button"
                    disabled
                    className="flex-1 inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl text-sm font-bold bg-gray-100 text-gray-400 border border-gray-200 cursor-not-allowed select-none shadow-none pointer-events-none"
                    title="Out of stock - ordering unavailable"
                  >
                    <Package className="w-5 h-5 text-gray-400 shrink-0 opacity-50" />
                    <span>Out of Stock</span>
                  </button>
                ) : (
                  <button
                    id="btn-buy-now-product"
                    type="button"
                    onClick={handleBuyNow}
                    className="flex-1 inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-xl text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-lg shadow-blue-600/25 transition-all cursor-pointer hover:scale-[1.01] active:scale-98"
                  >
                    <CheckCircle className="w-5 h-5 text-white shrink-0" />
                    <span>Order Online Now ({formatBDT(activePrice * selectedQuantity)})</span>
                  </button>
                )}
              </div>

              {/* Full Advance Payment Required Notice */}
              {product.requireFullPayment && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <span className="font-bold block">
                      Full Advance Payment Required • Cash on Delivery Unavailable
                    </span>
                    <p className="text-[11px] text-rose-800 leading-relaxed">
                      এই পণ্যটি অর্ডার করতে সম্পূর্ণ অগ্রিম পেমেন্ট (bKash / Nagad / Rocket) করতে হবে। গেস্ট চেকআউট এবং Cash on Delivery (COD) এই পণ্যের জন্য প্রযোজ্য নয়।
                    </p>
                  </div>
                </div>
              )}

              {/* Secondary Actions: Add to Cart & WhatsApp */}
              {!isOutOfStock && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <button
                    id="btn-add-to-cart-detail"
                    type="button"
                    onClick={handleAddToCart}
                    className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-gray-300 hover:border-gray-400 bg-white hover:bg-gray-50 text-gray-800 font-bold text-xs transition-all cursor-pointer"
                  >
                    <ShoppingBag className="w-4 h-4 text-gray-600 shrink-0" />
                    <span>Add to Cart</span>
                  </button>

                  {product.requireFullPayment ? (
                    <button
                      id="btn-whatsapp-order-product"
                      type="button"
                      onClick={() => {
                        if (!currentUser) {
                          addToast(
                            'Guest checkout is OFF for this product. Please sign in and complete full advance payment to order.',
                            'warning'
                          );
                          openLoginModal();
                        } else {
                          handleBuyNow();
                        }
                      }}
                      className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 font-bold text-xs border border-amber-200 transition-all cursor-pointer"
                      title="Full advance payment required"
                    >
                      <WhatsAppIcon className="w-4 h-4 text-[#25D366] shrink-0" />
                      <span>{currentUser ? 'Pay Full Advance to Order' : 'Sign In & Pay Advance'}</span>
                    </button>
                  ) : (
                    <a
                      id="btn-whatsapp-order-product"
                      href={whatsappOrderUrl}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => {
                        addToCart(product, selectedQuantity, activeColorName || undefined, activeSizeName || undefined);
                      }}
                      className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#25D366]/10 hover:bg-[#25D366]/20 text-[#128C7E] font-bold text-xs border border-[#25D366]/30 transition-all cursor-pointer"
                      title="Order via WhatsApp (also saves to your cart)"
                    >
                      <WhatsAppIcon className="w-4 h-4 text-[#25D366] shrink-0" />
                      <span>Order via WhatsApp</span>
                    </a>
                  )}
                </div>
              )}

              {/* Assurances */}
              <div className="grid grid-cols-2 gap-3 pt-4 border-t border-gray-100 text-xs text-gray-500">
                <div className="flex items-center gap-2">
                  <Truck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Prompt Bangladesh nationwide courier delivery</span>
                </div>
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>Authentic Hardware & Direct Customer Support</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ============================================================== */}
        {/* Professional Detailed Product Tabs: Overview, Specs & Warranty */}
        {/* ============================================================== */}
        <div className="border-t border-gray-200 pt-8 mt-8">
          {/* Tabs Navigation Header */}
          <div className="flex items-center gap-2 overflow-x-auto pb-3 border-b border-gray-200 scrollbar-none">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'overview'
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-900'
              }`}
            >
              <FileText className="w-4 h-4" />
              <span>Overview & Description</span>
            </button>

            <button
              id="tab-btn-reviews"
              type="button"
              onClick={() => setActiveTab('reviews')}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'reviews'
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-900'
              }`}
            >
              <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
              <span>Customer Reviews & Ratings ({product.reviewsCount})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('specs')}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'specs'
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-900'
              }`}
            >
              <Layers className="w-4 h-4" />
              <span>Technical Specifications</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('warranty')}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'warranty'
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-900'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Warranty & Shipping Policy</span>
            </button>
          </div>

          {/* Tab 1: Overview Content */}
          {activeTab === 'overview' && (
            <div className="pt-6 space-y-8 animate-in fade-in duration-200">
              {/* Detailed Description */}
              <div className="bg-slate-50 rounded-2xl p-6 border border-slate-200/80">
                <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wider mb-3 flex items-center gap-2">
                  <Award className="w-4 h-4 text-blue-600" />
                  <span>Product Detailed Description</span>
                </h3>
                <p className="text-sm sm:text-base text-gray-700 leading-relaxed font-normal whitespace-pre-line">
                  {product.description}
                </p>
              </div>

              {/* Hardware Value Proposition Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-4 rounded-xl border border-gray-200 bg-white shadow-xs space-y-1.5">
                  <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
                    <Zap className="w-4 h-4" />
                  </div>
                  <h4 className="text-xs font-bold text-gray-900">Precision Engineering</h4>
                  <p className="text-[11px] text-gray-500 leading-relaxed">
                    Designed for peak acoustic responsiveness and high ergonomic endurance.
                  </p>
                </div>

                <div className="p-4 rounded-xl border border-gray-200 bg-white shadow-xs space-y-1.5">
                  <div className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
                    <ShieldCheck className="w-4 h-4" />
                  </div>
                  <h4 className="text-xs font-bold text-gray-900">100% Genuine Guaranteed</h4>
                  <p className="text-[11px] text-gray-500 leading-relaxed">
                    Every piece is authentic, direct sourced, and verified prior to packaging.
                  </p>
                </div>

                <div className="p-4 rounded-xl border border-gray-200 bg-white shadow-xs space-y-1.5">
                  <div className="w-9 h-9 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center font-bold">
                    <Truck className="w-4 h-4" />
                  </div>
                  <h4 className="text-xs font-bold text-gray-900">Fast Express Dispatch</h4>
                  <p className="text-[11px] text-gray-500 leading-relaxed">
                    Same-day handover to courier with rapid tracking updates.
                  </p>
                </div>

                <div className="p-4 rounded-xl border border-gray-200 bg-white shadow-xs space-y-1.5">
                  <div className="w-9 h-9 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
                    <Award className="w-4 h-4" />
                  </div>
                  <h4 className="text-xs font-bold text-gray-900">Official Brand Support</h4>
                  <p className="text-[11px] text-gray-500 leading-relaxed">
                    Direct manufacturer warranty coverage and dedicated technical support.
                  </p>
                </div>
              </div>

              {/* Feature Highlights Grid */}
              {product.features && product.features.length > 0 && (
                <div className="space-y-3">
                  <h4 className="text-xs font-bold text-gray-900 uppercase tracking-wider">
                    Key Highlighted Features
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {product.features.map((feat, i) => (
                      <div
                        key={i}
                        className="flex items-center gap-3 p-3 rounded-xl bg-gray-50/80 border border-gray-200/60"
                      >
                        <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span className="text-xs font-medium text-gray-800">{feat}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Tab 2: Technical Specifications Content */}
          {activeTab === 'specs' && (
            <div className="pt-6 animate-in fade-in duration-200">
              <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-xs">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <tbody>
                    <tr className="border-b border-gray-100 bg-gray-50/70">
                      <td className="py-3 px-4 font-bold text-gray-600 w-1/3 sm:w-1/4">Brand</td>
                      <td className="py-3 px-4 font-semibold text-gray-950">{product.brand}</td>
                    </tr>
                    <tr className="border-b border-gray-100">
                      <td className="py-3 px-4 font-bold text-gray-600">Total Units Sold</td>
                      <td className="py-3 px-4 font-bold text-emerald-700 font-mono">{product.soldCount || 0} pcs sold</td>
                    </tr>
                    <tr className="border-b border-gray-100 bg-gray-50/70">
                      <td className="py-3 px-4 font-bold text-gray-600">Category</td>
                      <td className="py-3 px-4 font-semibold text-blue-600">{category?.name || 'Tech Hardware'}</td>
                    </tr>
                    <tr className="border-b border-gray-100">
                      <td className="py-3 px-4 font-bold text-gray-600">Inventory Status</td>
                      <td className="py-3 px-4">
                        {isOutOfStock ? (
                          <span className="font-bold text-rose-600">Out of Stock</span>
                        ) : (
                          <span className="font-bold text-emerald-600">
                            In Stock ({activeStock} units available{(activeColorName || activeSizeName) ? ` • ${[activeColorName, activeSizeName].filter(Boolean).join(' / ')}` : ''})
                          </span>
                        )}
                      </td>
                    </tr>
                    <tr className="border-b border-gray-100 bg-gray-50/70">
                      <td className="py-3 px-4 font-bold text-gray-600">Customer Rating</td>
                      <td className="py-3 px-4 text-amber-600 font-bold">
                        ★ {product.rating.toFixed(1)} / 5.0 ({product.reviewsCount} verified reviews)
                      </td>
                    </tr>
                    <tr className="border-b border-gray-100">
                      <td className="py-3 px-4 font-bold text-gray-600">Price</td>
                      <td className="py-3 px-4 font-black font-mono text-emerald-600 text-sm">
                        {formatBDT(activePrice)}
                      </td>
                    </tr>
                    <tr className="border-b border-gray-100 bg-gray-50/70">
                      <td className="py-3 px-4 font-bold text-gray-600">Packaging & Box</td>
                      <td className="py-3 px-4 text-gray-700">100% Brand Sealed Retail Pack with authentic QR seal</td>
                    </tr>
                    <tr>
                      <td className="py-3 px-4 font-bold text-gray-600">Support & Warranty</td>
                      <td className="py-3 px-4 text-gray-700">
                        Official Brand Warranty & Dedicated Technical Support
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Customer Reviews & Rating System */}
          {activeTab === 'reviews' && (
            <div id="reviews-section" className="pt-6 space-y-8 animate-in fade-in duration-200">
              {/* Rating Summary Card */}
              <div className="bg-slate-50 rounded-2xl p-6 sm:p-8 border border-slate-200/80">
                <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
                  {/* Left: Overall Score */}
                  <div className="flex items-center gap-5 sm:gap-8 flex-wrap">
                    <div className="text-center">
                      <div className="text-4xl sm:text-5xl font-black text-gray-950 font-mono tracking-tight">
                        {product.reviewsCount > 0 ? product.rating.toFixed(1) : '0.0'}
                      </div>
                      <div className="flex items-center justify-center text-amber-500 mt-1.5">
                        {[...Array(5)].map((_, i) => (
                          <Star
                            key={i}
                            className={`w-4 h-4 ${
                              i < Math.floor(product.rating || 0)
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-gray-200'
                            }`}
                          />
                        ))}
                      </div>
                      <span className="text-[11px] text-gray-500 mt-1 block font-medium">
                        Based on {product.reviewsCount} {product.reviewsCount === 1 ? 'review' : 'reviews'}
                      </span>
                    </div>

                    {/* Star Breakdown Bars */}
                    <div className="space-y-1.5 w-48 sm:w-60 border-l border-gray-200 pl-5">
                      {[5, 4, 3, 2, 1].map(stars => {
                        const count = (product.reviews || []).filter(r => Math.round(r.rating) === stars).length;
                        const pct = product.reviewsCount > 0 ? Math.round((count / product.reviewsCount) * 100) : 0;
                        return (
                          <div key={stars} className="flex items-center gap-2 text-[11px] text-gray-600">
                            <span className="w-5 text-right font-semibold">{stars}★</span>
                            <div className="flex-1 h-2 bg-gray-200 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-amber-400 rounded-full transition-all duration-500"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="w-7 text-right font-mono text-[10px] text-gray-400">{count}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Right: Write Review Trigger */}
                  <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 w-full lg:w-auto">
                    <button
                      type="button"
                      onClick={handleOpenReviewForm}
                      className="px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs sm:text-sm shadow-md transition-all cursor-pointer flex items-center gap-2 hover:scale-102 active:scale-98"
                    >
                      <MessageSquarePlus className="w-4 h-4" />
                      <span>{showReviewForm ? 'Cancel Review' : 'Write a Review'}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Login Required Notice Banner when logged out */}
              {!currentUser && (
                <div className="p-4 sm:p-5 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 animate-in fade-in duration-150">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                      <LogIn className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-xs sm:text-sm font-bold text-amber-950">Login Required to Submit Reviews</h4>
                      <p className="text-[11px] sm:text-xs text-amber-800 mt-0.5">
                        Please sign in or create an account to post your rating, review, and feedback on this product.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={openLoginModal}
                    className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shadow-xs transition-colors cursor-pointer flex items-center gap-1.5 shrink-0"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>Sign In to Review</span>
                  </button>
                </div>
              )}

              {/* Interactive Write Review Form (Only for logged in users) */}
              {showReviewForm && currentUser && (
                <div className="bg-white rounded-2xl p-6 sm:p-8 border border-blue-200 shadow-md animate-in fade-in duration-200 space-y-4">
                  <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                    <h3 className="text-sm sm:text-base font-bold text-gray-900 flex items-center gap-2">
                      <Star className="w-5 h-5 text-amber-500 fill-amber-500" />
                      <span>Rate & Review this Product</span>
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowReviewForm(false)}
                      className="text-xs text-gray-400 hover:text-gray-600 cursor-pointer"
                    >
                      Close
                    </button>
                  </div>

                  <form onSubmit={handleReviewSubmit} className="space-y-4">
                    {/* Star Rating Selector */}
                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1.5">
                        Your Rating (Click stars) *
                      </label>
                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-1">
                          {[1, 2, 3, 4, 5].map(starNum => {
                            const isFilled = (hoverRating || reviewRating) >= starNum;
                            return (
                              <button
                                key={starNum}
                                type="button"
                                onClick={() => setReviewRating(starNum)}
                                onMouseEnter={() => setHoverRating(starNum)}
                                onMouseLeave={() => setHoverRating(0)}
                                className="p-1 text-gray-300 hover:scale-125 transition-transform cursor-pointer"
                                aria-label={`Rate ${starNum} stars`}
                              >
                                <Star
                                  className={`w-7 h-7 transition-colors ${
                                    isFilled ? 'fill-amber-400 text-amber-400' : 'text-gray-300'
                                  }`}
                                />
                              </button>
                            );
                          })}
                        </div>
                        <span className="text-xs font-bold text-amber-700 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200">
                          {reviewRating === 5 && '5.0 - Excellent!'}
                          {reviewRating === 4 && '4.0 - Very Good'}
                          {reviewRating === 3 && '3.0 - Good'}
                          {reviewRating === 2 && '2.0 - Fair'}
                          {reviewRating === 1 && '1.0 - Poor'}
                        </span>
                      </div>
                    </div>

                    {/* Reviewer Name */}
                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1">
                        Your Name *
                      </label>
                      <input
                        type="text"
                        value={reviewerName}
                        onChange={e => setReviewerName(e.target.value)}
                        placeholder="e.g. Rayhan Ahmed"
                        className="w-full sm:w-80 px-3.5 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:bg-white focus:outline-none font-medium text-gray-900"
                        required
                      />
                    </div>

                    {/* Review Comment */}
                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1">
                        Your Review & Experience *
                      </label>
                      <textarea
                        rows={4}
                        value={reviewComment}
                        onChange={e => setReviewComment(e.target.value)}
                        placeholder="What did you like or dislike about this product? How is the quality, build, or battery life?"
                        className="w-full p-3.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:bg-white focus:outline-none font-medium text-gray-900 resize-none leading-relaxed"
                        required
                      />
                    </div>

                    <div className="flex items-center gap-3 pt-2">
                      <button
                        type="submit"
                        disabled={isSubmittingReview || !reviewComment.trim()}
                        className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-md transition-all cursor-pointer flex items-center gap-2 disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{isSubmittingReview ? 'Submitting...' : 'Post Review'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowReviewForm(false)}
                        className="px-4 py-2.5 rounded-xl border border-gray-200 text-gray-600 hover:bg-gray-100 font-semibold text-xs transition-colors cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* List of Reviews */}
              <div className="space-y-4">
                <h4 className="text-sm font-bold text-gray-900 flex items-center justify-between">
                  <span>Customer Opinions ({product.reviewsCount})</span>
                  {product.reviewsCount > 0 && (
                    <span className="text-xs font-normal text-gray-500">
                      Showing verified customer reviews
                    </span>
                  )}
                </h4>

                {(!product.reviews || product.reviews.length === 0) ? (
                  <div className="text-center py-12 px-4 bg-gray-50 rounded-2xl border border-gray-200 space-y-3">
                    <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-500 flex items-center justify-center mx-auto">
                      <Star className="w-6 h-6 fill-amber-400" />
                    </div>
                    <h5 className="text-sm font-bold text-gray-900">No reviews yet for this product</h5>
                    <p className="text-xs text-gray-500 max-w-sm mx-auto">
                      Be the first customer to share your thoughts and help others make a decision.
                    </p>
                    <button
                      type="button"
                      onClick={handleOpenReviewForm}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-xs transition-colors cursor-pointer"
                    >
                      Write the First Review
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {product.reviews.map(rev => {
                      const isOwner =
                        Boolean(currentUser) &&
                        (rev.userId === currentUser?.id ||
                          (Boolean(currentUser?.email) && rev.userEmail === currentUser?.email) ||
                          currentUser?.role === 'admin');
                      const isEditingThis = editingReviewId === rev.id;

                      return (
                        <div
                          key={rev.id}
                          className="p-5 rounded-2xl border border-gray-200 bg-white shadow-xs space-y-3 hover:border-gray-300 transition-colors"
                        >
                          <div className="flex items-center justify-between gap-3 flex-wrap">
                            <div className="flex items-center gap-3">
                              <UserAvatar
                                user={{ fullName: rev.userName, gender: rev.userGender }}
                                gender={rev.userGender}
                                size="md"
                              />
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-xs text-gray-900">{rev.userName}</span>
                                  {isOwner && (
                                    <span className="text-[10px] bg-blue-50 text-blue-700 font-bold px-2 py-0.5 rounded-full border border-blue-200">
                                      Your Review
                                    </span>
                                  )}
                                  <span className="text-[10px] bg-emerald-50 text-emerald-700 font-semibold px-2 py-0.5 rounded-full border border-emerald-200 flex items-center gap-1">
                                    <CheckCircle className="w-2.5 h-2.5 text-emerald-600" />
                                    <span>Verified Buyer</span>
                                  </span>
                                </div>
                                <span className="text-[11px] text-gray-400">
                                  {new Date(rev.createdAt).toLocaleDateString('en-US', {
                                    year: 'numeric',
                                    month: 'short',
                                    day: 'numeric',
                                  })}
                                  {rev.updatedAt && ' (edited)'}
                                </span>
                              </div>
                            </div>

                            {/* Right: Star Rating & Edit/Delete actions */}
                            <div className="flex items-center gap-3">
                              {/* Star Rating Display */}
                              <div className="flex items-center gap-1 text-amber-500">
                                {[...Array(5)].map((_, i) => (
                                  <Star
                                    key={i}
                                    className={`w-3.5 h-3.5 ${
                                      i < Math.floor(rev.rating)
                                        ? 'fill-amber-400 text-amber-400'
                                        : 'text-gray-200'
                                    }`}
                                  />
                                ))}
                                <span className="text-xs font-bold text-gray-700 ml-1">
                                  {Number(rev.rating).toFixed(1)}
                                </span>
                              </div>

                              {/* Owner Edit / Delete controls */}
                              {isOwner && !isEditingThis && (
                                <div className="flex items-center gap-1 pl-2 border-l border-gray-200">
                                  <button
                                    type="button"
                                    onClick={() => startEditReview(rev)}
                                    className="p-1.5 rounded-lg text-gray-500 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                                    title="Edit your review"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={deletingReviewId === rev.id}
                                    onClick={() => handleDeleteReview(rev.id)}
                                    className="p-1.5 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer disabled:opacity-50"
                                    title="Delete your review"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Review Content or Inline Edit Form */}
                          {isEditingThis ? (
                            <div className="mt-3 p-4 rounded-xl bg-blue-50/60 border border-blue-200 space-y-3 animate-in fade-in duration-150">
                              <div className="flex items-center justify-between flex-wrap gap-2">
                                <span className="text-xs font-bold text-blue-950">Edit Your Rating & Review</span>
                                <div className="flex items-center gap-1">
                                  {[1, 2, 3, 4, 5].map(starNum => {
                                    const isFilled = (editHoverRating || editRating) >= starNum;
                                    return (
                                      <button
                                        key={starNum}
                                        type="button"
                                        onClick={() => setEditRating(starNum)}
                                        onMouseEnter={() => setEditHoverRating(starNum)}
                                        onMouseLeave={() => setEditHoverRating(0)}
                                        className="p-0.5 cursor-pointer hover:scale-110 transition-transform"
                                      >
                                        <Star
                                          className={`w-5 h-5 ${
                                            isFilled ? 'fill-amber-400 text-amber-400' : 'text-gray-300'
                                          }`}
                                        />
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              <textarea
                                rows={3}
                                value={editComment}
                                onChange={e => setEditComment(e.target.value)}
                                className="w-full p-3 text-xs bg-white border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none resize-none leading-relaxed text-gray-900"
                                placeholder="Update your review comment..."
                              />

                              <div className="flex items-center gap-2 justify-end">
                                <button
                                  type="button"
                                  onClick={cancelEditReview}
                                  className="px-3 py-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-100 text-xs font-semibold cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={isUpdatingReview || !editComment.trim()}
                                  onClick={() => handleSaveEditReview(rev.id)}
                                  className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-all cursor-pointer disabled:opacity-50 shadow-xs"
                                >
                                  {isUpdatingReview ? 'Saving...' : 'Save Changes'}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <p className="text-xs sm:text-sm text-gray-700 leading-relaxed whitespace-pre-line pl-1">
                              {rev.comment}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Tab 3: Delivery & Warranty Content */}
          {activeTab === 'warranty' && (
            <div className="pt-6 space-y-6 animate-in fade-in duration-200">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Delivery Information Box */}
                <div className="p-6 rounded-2xl bg-white border border-gray-200 shadow-xs space-y-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                      <Truck className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-gray-900">Delivery Timeline & Fee</h4>
                      <p className="text-xs text-gray-500">Rapid nationwide doorstep delivery</p>
                    </div>
                  </div>
                  <ul className="space-y-2.5 text-xs text-gray-700">
                    <li className="flex items-start gap-2">
                      <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span><strong>Nationwide Delivery Fee:</strong> Flat ৳150 across all districts of Bangladesh.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span><strong>Inside Dhaka:</strong> 24 to 48 hours delivery with Cash on Delivery available.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span><strong>Outside Dhaka:</strong> 2 to 3 days home delivery via leading couriers.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span>Option to inspect package before signing with courier.</span>
                    </li>
                  </ul>
                </div>

                {/* Warranty & Return Information Box */}
                <div className="p-6 rounded-2xl bg-white border border-gray-200 shadow-xs space-y-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                      <ShieldCheck className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-gray-900">Warranty & Return Policy</h4>
                      <p className="text-xs text-gray-500">Official authentic guarantee</p>
                    </div>
                  </div>
                  <ul className="space-y-2.5 text-xs text-gray-700">
                    <li className="flex items-start gap-2">
                      <CheckCircle className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
                      <span><strong>Official Warranty:</strong> Direct brand authorized warranty and technical assistance.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
                      <span><strong>100% Genuine Products:</strong> No clones or copies; verified original hardware only.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
                      <span>Direct dedicated support via our WhatsApp and helpline desk.</span>
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Related Category Products Section */}
      {relatedProducts.length > 0 && (
        <div className="space-y-6 pt-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-xl font-black text-gray-950 tracking-tight">
                More from {category?.name || 'this category'}
              </h2>
              <p className="text-xs text-gray-500 mt-1">
                Explore matching gear and hardware accessories
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6">
            {relatedProducts.map(relProduct => {
              const relIdentifier = getProductShortCode(relProduct);
              return (
                <div
                  key={relProduct.id}
                  onClick={() => navigateToProduct(relIdentifier)}
                  className="group bg-white rounded-xl border border-gray-200 overflow-hidden shadow-xs hover:shadow-md hover:border-blue-500 transition-all cursor-pointer flex flex-col justify-between"
                >
                <div>
                  <div className="aspect-4/3 overflow-hidden bg-gray-100 relative flex items-center justify-center">
                    {(() => {
                      const relThumbnail =
                        (Array.isArray(relProduct.images) && relProduct.images.length > 0 && relProduct.images[0]) ||
                        (relProduct as any).imageUrl ||
                        (relProduct as any).image ||
                        (typeof relProduct.images === 'string' ? relProduct.images : '') ||
                        '';

                      return relThumbnail ? (
                        <img
                          src={relThumbnail}
                          alt={relProduct.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          onError={(e) => {
                            const target = e.currentTarget;
                            target.style.display = 'none';
                            if (target.parentElement) {
                              const fb = target.parentElement.querySelector('.fallback-rel');
                              if (fb) (fb as HTMLElement).style.display = 'flex';
                            }
                          }}
                        />
                      ) : null;
                    })()}

                    {(!relProduct.images || relProduct.images.length === 0) && !(relProduct as any).imageUrl && !(relProduct as any).image && (
                      <div className="fallback-rel w-full h-full flex flex-col items-center justify-center text-gray-400 p-2">
                        <Package className="w-8 h-8 text-gray-300 mb-1" />
                        <span className="text-[10px] font-medium text-gray-400">No Image</span>
                      </div>
                    )}
                  </div>
                  <div className="p-4 space-y-1.5">
                    <span className="text-[10px] font-bold text-blue-600 uppercase tracking-wider block">
                      {relProduct.brand}
                    </span>
                    <h3
                      className="text-sm font-bold text-gray-900 line-clamp-2 h-10 leading-snug group-hover:text-blue-600 transition-colors overflow-hidden"
                      style={{
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                        wordBreak: 'break-word',
                      }}
                      title={relProduct.title}
                    >
                      {relProduct.title}
                    </h3>
                    <div className="flex items-center justify-between text-[11px] text-gray-500 pt-1">
                      <span className="font-medium text-emerald-600">{relProduct.stockQuantity} pcs in stock</span>
                      <span>{relProduct.soldCount || 0} sold</span>
                    </div>
                  </div>
                </div>

                <div className="p-4 pt-0 border-t border-gray-50 mt-3 flex items-center justify-between">
                  <span className="text-sm font-black text-gray-950 font-mono">
                    {formatBDT(getEffectiveVariantPrice(relProduct, pickDefaultColorName(relProduct), pickDefaultSizeName(relProduct)))}
                  </span>
                  <span className="text-xs font-bold text-blue-600 group-hover:underline">
                    View Details →
                  </span>
                </div>
              </div>
            );
          })}
          </div>
        </div>
      )}

      {/* Full-Screen Image Lightbox Modal */}
      {isLightboxOpen && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex flex-col items-center justify-center p-4 sm:p-6 animate-in fade-in duration-150">
          {/* Top Bar with counter & close button */}
          <div className="w-full max-w-5xl flex items-center justify-between text-white pb-3 mb-2">
            <div className="text-xs font-semibold text-gray-300 flex items-center gap-2">
              <span>{product.title}</span>
              {activeVariantBanner && (
                <>
                  <span>•</span>
                  <span className="text-purple-300 font-bold">{activeVariantBanner}</span>
                </>
              )}
              <span>•</span>
              <span>
                {safeImageIndex + 1} / {viewerSlides.length || 1}
              </span>
            </div>
            <button
              id="btn-close-lightbox"
              onClick={() => setIsLightboxOpen(false)}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
              aria-label="Close full view"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Main Full-Size Image Frame */}
          <div className="relative w-full max-w-5xl h-[70vh] max-h-[750px] flex items-center justify-center">
            {/* Prev Image Button */}
            {viewerSlides.length > 1 && (
              <button
                onClick={() =>
                  setActiveImageIndex(prev =>
                    prev <= 0 ? viewerSlides.length - 1 : prev - 1
                  )
                }
                className="absolute left-2 sm:left-4 z-10 p-2.5 rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/20 transition-all cursor-pointer"
                aria-label="Previous image"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
            )}

            <img
              src={currentImage}
              alt={product.title}
              className="max-h-full max-w-full object-contain rounded-xl shadow-2xl"
            />

            {/* Next Image Button */}
            {viewerSlides.length > 1 && (
              <button
                onClick={() =>
                  setActiveImageIndex(prev =>
                    prev >= viewerSlides.length - 1 ? 0 : prev + 1
                  )
                }
                className="absolute right-2 sm:right-4 z-10 p-2.5 rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/20 transition-all cursor-pointer"
                aria-label="Next image"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            )}
          </div>

          {/* Thumbnails in Lightbox */}
          {viewerSlides.length > 1 && (
            <div className="flex items-center gap-2 mt-4 max-w-5xl overflow-x-auto p-1">
              {viewerSlides.map((slide, idx) => (
                <button
                  key={`${slide.url}-${idx}`}
                  onClick={() => setActiveImageIndex(idx)}
                  className={`relative w-14 h-14 rounded-lg overflow-hidden border-2 transition-all shrink-0 cursor-pointer ${
                    safeImageIndex === idx
                      ? 'border-white ring-2 ring-white/50'
                      : 'border-white/20 opacity-60 hover:opacity-100'
                  }`}
                >
                  <img
                    src={slide.url}
                    alt={slide.tag || `Thumbnail ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
