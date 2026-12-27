/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type UserRole = 'customer' | 'moderator' | 'admin';

export type UserApprovalStatus = 'approved' | 'pending' | 'rejected';

export type UserGender = 'male' | 'female' | 'other';

export type OrderStatus = 'pending' | 'processing' | 'shipped' | 'delivered' | 'cancelled';

export interface User {
  id: string;
  email: string;
  role: UserRole;
  fullName: string;
  gender?: UserGender;
  avatarUrl?: string;
  createdAt: string;
  phone?: string;
  password?: string;
  passwordHash?: string;
  approvalStatus?: UserApprovalStatus;
  isBanned?: boolean;
  isVerified?: boolean;
  address?: ShippingAddress;
}

export interface BannerSlide {
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  imageUrl: string;
  linkCategory?: string;
  buttonText?: string;
  isActive: boolean;
  order: number;
  createdAt?: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description?: string;
  itemCount?: number;
  sortOrder?: number;
}

export interface ProductReview {
  id: string;
  productId: string;
  userId?: string;
  userEmail?: string;
  userName: string;
  userGender?: UserGender;
  rating: number; // 1 to 5 stars
  comment: string;
  createdAt: string;
  updatedAt?: string;
}

export type NotificationType = 'order_placed' | 'order_status' | 'review_request' | 'system';

export interface AppNotification {
  id: string;
  userId?: string;
  customerId?: string;
  userEmail?: string;
  phone?: string;
  targetRole?: UserRole | 'staff' | 'all';
  type: NotificationType;
  title: string;
  message: string;
  orderId?: string;
  orderStatus?: string;
  productId?: string;
  productTitle?: string;
  isRead: boolean;
  createdAt: string;
  link?: string;
}

export interface TelegramConfig {
  botToken: string;
  chatId: string;
  enabled: boolean;
  updatedAt?: string;
}

export interface FacebookConfig {
  pageId: string;
  accessToken: string;
  enabled: boolean;
  autoPostOnAdd: boolean;
  instantPostExplicitlySet?: boolean;
  autoPostInStock?: boolean;
  autoPostIntervalMinutes?: number;
  autoPostCycleMode?: 'continuous' | 'cooldown' | 'unposted_only';
  onlyUnpostedProducts?: boolean;
  repostCooldownDays?: number;
  lastAutoRunAt?: string;
  autoPostLockUntil?: string;
  lastAutoPostedProductId?: string;
  lastAutoPostedProductTitle?: string;
  customHashtags?: string;
  customPrefix?: string;
  includePrice?: boolean;
  includeLink?: boolean;
  pageName?: string;
  pageLink?: string;
  websiteUrl?: string;
  updatedAt?: string;
}

export interface ProductColor {
  name: string;
  hex?: string;
  price?: number;
  sellingPrice?: number;
  stockQuantity?: number;
  imageUrl?: string;
  images?: string[];
}

export interface ProductSize {
  name: string;
  price?: number;
  sellingPrice?: number;
  stockQuantity?: number;
  imageUrl?: string;
  images?: string[];
}

export interface Product {
  id: string;
  title: string;
  name?: string;
  slug: string;
  shortCode?: string; // Short, clean unique 8-char identifier for lightweight URLs (e.g. /p/k7x9m2p1)
  description: string;
  price: number; // Current / active selling price
  sellingPrice?: number; // Regular / Original MRP price before discount
  currentPrice?: number; // Current / discounted price
  originalPrice?: number; // Alias for sellingPrice/regularPrice
  priority?: number;
  suggestedPrice?: number;
  stockQuantity: number;
  inStock?: boolean;
  variants?: any[];
  colors?: (string | ProductColor)[];
  sizes?: (string | ProductSize)[];
  soldCount?: number;
  sku?: string;
  categoryId: string;
  images: string[];
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;
  rating: number;
  reviewsCount: number;
  reviews?: ProductReview[];
  brand: string;
  features?: string[];
  requireFullPayment?: boolean;
  facebookPostId?: string;
  facebookPostedAt?: string;
  facebookPostUrl?: string;
  businessKoroId?: string;
  externalSource?: 'businesskoro';
  stockSyncedAt?: string;
  stockSyncMatchBy?: 'id' | 'sku' | 'title';
}

export interface BusinessKoroSyncConfig {
  autoStockSyncEnabled: boolean;
  syncIntervalMinutes: number;
  restockDefaultQty: number;
  matchByTitle: boolean;
  lastSyncAt?: string;
  lockUntil?: string;
  lastMatchedCount?: number;
  lastUpdatedCount?: number;
  lastOutOfStockCount?: number;
  lastRestockedCount?: number;
  lastUnchangedCount?: number;
  lastError?: string;
  updatedAt?: string;
}

export interface BusinessKoroMatchSummary {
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
}

export interface BusinessKoroStockSyncResult {
  success: boolean;
  totalBkProducts: number;
  matchedCount: number;
  updatedCount: number;
  outOfStockCount: number;
  restockedCount: number;
  unchangedCount: number;
  syncedAt: string;
  matches: BusinessKoroMatchSummary[];
  message?: string;
  error?: string;
}

export interface ShippingAddress {
  fullName: string;
  street: string;
  city: string; // District
  state: string; // Thana or Division
  district?: string;
  thana?: string;
  postalCode?: string;
  country: string;
  phone: string;
}

export interface OrderItem {
  id: string;
  orderId: string;
  productId: string;
  quantity: number;
  unitPrice: number;
  productTitle: string;
  productImage: string;
  sku?: string;
  selectedColor?: string;
  selectedSize?: string;
}

export type PaymentMethod = 'advance' | 'cod' | 'bkash' | 'nagad' | 'rocket' | 'card' | 'paypal';

export interface Order {
  id: string;
  userId: string;
  userEmail: string;
  isGuest?: boolean;
  status: OrderStatus;
  totalAmount: number;
  subtotalAmount?: number;
  deliveryCharge?: number;
  discountAmount?: number;
  shippingAddress: ShippingAddress;
  items: OrderItem[];
  paymentMethod: PaymentMethod;
  paymentDetails?: {
    gateway?: 'bkash' | 'nagad' | 'rocket';
    senderNumber?: string;
    bkashNumber?: string;
    nagadNumber?: string;
    rocketNumber?: string;
    trxId?: string;
    advanceDiscount?: number;
  };
  createdAt: string;
  updatedAt: string;
}

export interface CartItem {
  product: Product;
  quantity: number;
  selectedColor?: string;
  selectedSize?: string;
  unitPrice?: number;
  variantImage?: string;
}

export interface NotificationToast {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  message: string;
  timestamp: number;
}

export type ViewMode = 
  | 'store'
  | 'product-detail'
  | 'cart'
  | 'checkout'
  | 'orders'
  | 'dashboard'
  | 'contact'
  | 'schema-docs';

export type DashboardTab = 
  | 'analytics' 
  | 'products' 
  | 'orders' 
  | 'users' 
  | 'categories' 
  | 'banners'
  | 'importer'
  | 'database'
  | 'docs'
  | 'my-orders'
  | 'settings'
  | 'facebook';
