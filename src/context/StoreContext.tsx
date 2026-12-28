/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useContext, useEffect, useState, useMemo, useRef } from 'react';
import { signOut } from 'firebase/auth';
import {
  generateSecureOtp,
  hashPasswordPBKDF2,
  sanitizeText,
  stripSensitiveUserFields,
} from '../utils/security';
import {
  BannerSlide,
  CartItem,
  Category,
  DashboardTab,
  NotificationToast,
  Order,
  OrderStatus,
  PaymentMethod,
  Product,
  ShippingAddress,
  User,
  UserRole,
  UserGender,
  ViewMode,
  AppNotification,
} from '../types';
import {
  INITIAL_BANNERS,
  INITIAL_CATEGORIES,
  INITIAL_ORDERS,
  INITIAL_PRODUCTS,
  INITIAL_USERS,
} from '../data/mockData';
import {
  auth,
  signInFirebaseUser,
  sendFirebasePasswordReset,
  saveFirestoreUserProfile,
  saveFirestoreCustomer,
  fetchFirestoreUsers,
  fetchFirestoreUserForSignedInAuth,
  resolveEmailByPhoneLookup,
  syncPhoneAuthLookup,
  stripLegacyFirestorePassword,
  normalizeUserRole,
  saveFirestoreProduct,
  deleteFirestoreProduct,
  fetchFirestoreProducts,
  subscribeToFirestoreProducts,
  shuffleArray,
  sortProductsWithPriorityAndShuffle,
  sortCategoriesByOrder,
  saveFirestoreCategory,
  deleteFirestoreCategory,
  fetchFirestoreCategories,
  saveFirestoreOrder,
  fetchFirestoreOrders,
  subscribeToFirestoreOrders,
  subscribeToFirestoreUsers,
  syncAllDataToFirestore,
  testFirestoreConnection,
  signInWithGooglePopup,
  updateFirestoreUserRoleByEmailAndId,
  saveFirestoreNotification,
  subscribeToFirestoreNotifications,
  fetchFirestoreNotifications,
  updateFirestoreNotification,
  deleteFirestoreNotification,
  registerFirebaseUser,
  saveFirestoreTelegramConfig,
  fetchFirestoreTelegramConfig,
  subscribeToFirestoreTelegramConfig,
  saveFirestoreFacebookConfig,
  fetchFirestoreFacebookConfig,
  subscribeToFirestoreFacebookConfig,
  claimFacebookAutoPostSlot,
  completeFacebookAutoPostSlot,
  saveFirestoreCheckoutSettings,
  fetchFirestoreCheckoutSettings,
  subscribeToFirestoreCheckoutSettings,
  migrateFirestoreProductsToAlphanumericIds,
  fetchFirestoreProductByIdentifier,
  db,
} from '../lib/firebase';
import { doc, getDoc } from 'firebase/firestore';
import { formatBDT } from '../utils/currency';
import {
  getStoredTelegramConfig,
  saveStoredTelegramConfig,
  sendTelegramMessage,
  formatOrderForTelegram,
} from '../utils/telegram';
import {
  getStoredFacebookConfig,
  saveStoredFacebookConfig,
  publishProductToFacebook,
  verifyFacebookPage,
  pickNextEligibleInStockProduct,
} from '../utils/facebook';
import { playNotificationChime } from '../utils/audio';
import { TelegramConfig, FacebookConfig } from '../types';
import {
  calculateShippingCharge,
  getShippingZoneInfo,
  isValidBDPhone,
  normalizeBDPhone,
} from '../utils/shipping';
import { syncBusinessKoroProductsToFirestore } from '../services/productImportService';
import { parseRouteFromLocation, syncBrowserUrl } from '../utils/router';
import {
  getEffectiveVariantPrice,
  getEffectiveVariantStock,
  getEffectiveVariantImage,
  getCartItemUnitPrice,
  normalizeProductColors,
  normalizeProductSizes,
  pickDefaultColorName,
  pickDefaultSizeName,
  computeTotalStockFromColors,
  computeTotalStockFromSizes,
} from '../utils/productVariants';
import {
  generateAlphanumericId,
  generateShortCode,
  isAlphanumericProductId,
  getProductShortCode,
  getProductShortPath,
  getProductShortUrl,
  findProductByIdentifier,
} from '../utils/productUrl';
import { trackAddToCart, trackPurchase } from '../utils/pixel.js';

interface StoreContextType {
  // Telegram Bot Settings
  telegramConfig: TelegramConfig;
  updateTelegramConfig: (config: TelegramConfig) => Promise<boolean>;

  // Facebook Page Auto-Post Integration
  facebookConfig: FacebookConfig;
  updateFacebookConfig: (config: FacebookConfig) => Promise<boolean>;
  postProductToFacebook: (
    productOrId: string | Product,
    customCaption?: string,
    explicitProductUrl?: string
  ) => Promise<{ success: boolean; message: string; postUrl?: string; postId?: string }>;
  runNextInStockFacebookAutoPost: (
    manualTrigger?: boolean
  ) => Promise<{ success: boolean; message: string; productTitle?: string; postUrl?: string }>;
  migrateProductsToAlphanumericIds: () => Promise<{ success: boolean; message: string; totalChecked: number; migratedCount: number }>;

  // Store-wide Guest Checkout Toggle (Admin Controlled)
  guestCheckoutEnabled: boolean;
  toggleGuestCheckout: (enabled?: boolean) => Promise<boolean>;

  // Current user & Auth state
  currentUser: User | null;
  users: User[];
  isLoggedIn: boolean;
  login: (identifier: string, password?: string) => Promise<{ success: boolean; message: string; user?: User }>;
  loginAsAdmin: () => void;
  loginWithGoogle: (googleData: {
    email: string;
    fullName: string;
    avatarUrl?: string;
    phone?: string;
    uid?: string;
  }) => { success: boolean; message: string; user?: User };
  loginWithGooglePopup: () => Promise<{ success: boolean; message: string; user?: User }>;
  register: (data: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
    address?: ShippingAddress;
  }) => Promise<{ success: boolean; message: string; user?: User }>;
  logout: () => void;
  switchUserRole: (role: UserRole) => void;
  setUserById: (userId: string) => void;
  updateUserRole: (userId: string, newRole: UserRole) => Promise<boolean>;
  toggleUserBan: (userId: string) => boolean;
  approveUser: (userId: string) => Promise<boolean>;
  rejectUser: (userId: string) => Promise<boolean>;

  // Cloud Database Synchronization & Status
  dbStatus: {
    isConnected: boolean;
    isSyncing: boolean;
    lastSyncedAt: string | null;
    error: string | null;
    projectId: string;
    productCount: number;
    userCount: number;
    orderCount: number;
  };
  testDbConnection: () => Promise<{ success: boolean; message: string; latency?: number }>;
  syncCatalogToDatabase: () => Promise<{ success: boolean; message: string }>;
  pullCatalogFromDatabase: () => Promise<{ success: boolean; message: string }>;

  // Auth Modal State
  isAuthModalOpen: boolean;
  setIsAuthModalOpen: (open: boolean) => void;
  authModalTab: 'login' | 'register' | 'forgot-password' | 'verify-otp' | 'admin-login';
  setAuthModalTab: (tab: 'login' | 'register' | 'forgot-password' | 'verify-otp' | 'admin-login') => void;
  openLoginModal: () => void;
  openRegisterModal: () => void;
  openForgotPasswordModal: () => void;

  // OTP Verification & Password Recovery
  pendingRegistration: { fullName: string; email: string; phone: string; password: string; otp: string } | null;
  initiateRegistration: (data: { fullName: string; email: string; phone: string; password: string }) => { success: boolean; message: string; otp?: string };
  verifyOtpAndComplete: (enteredOtp: string) => { success: boolean; message: string; user?: User };
  resendOtp: () => string | null;
  resetPassword: (identifier: string, newPassword?: string) => Promise<{ success: boolean; message: string; isEmailSent?: boolean; canDirectReset?: boolean }>;
  pendingPasswordReset: { identifier: string; email: string; otp: string } | null;
  sendPasswordResetOtp: (identifier: string) => Promise<{ success: boolean; message: string; email?: string }>;
  verifyPasswordResetOtpAndSetPassword: (enteredOtp: string, newPassword: string) => Promise<{ success: boolean; message: string }>;
  createAdminAccountInDatabase: (data: { fullName: string; email: string; phone?: string; password: string }) => Promise<{ success: boolean; message: string; user?: User }>;

  // Customer Settings Modal
  isSettingsModalOpen: boolean;
  setIsSettingsModalOpen: (open: boolean) => void;
  settingsModalInitialTab: 'profile' | 'address' | 'security';
  openSettingsModal: (tab?: 'profile' | 'address' | 'security') => void;
  updateUserProfile: (updates: {
    fullName?: string;
    email?: string;
    phone?: string;
    password?: string;
    gender?: UserGender;
    address?: ShippingAddress;
  }) => boolean;

  // View & Navigation
  viewMode: ViewMode;
  setViewMode: (mode: ViewMode) => void;
  selectedProductId: string | null;
  setSelectedProductId: (id: string | null) => void;
  dashboardTab: DashboardTab;
  setDashboardTab: (tab: DashboardTab) => void;
  navigateTo: (path: string, options?: { replace?: boolean }) => void;
  navigateToProduct: (productIdOrSlug: string) => void;
  navigateToContact: () => void;
  navigateToCheckout: () => void;
  navigateToOrders: () => void;
  navigateToDashboard: (tab?: DashboardTab) => void;
  navigateToStore: (categoryId?: string | React.MouseEvent) => void;
  navigateToSchemaDocs: () => void;

  // Search & Filtering
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  selectedCategory: string;
  setSelectedCategory: (cat: string) => void;
  priceRange: [number, number];
  setPriceRange: (range: [number, number]) => void;
  sortBy: 'featured' | 'price-asc' | 'price-desc' | 'rating';
  setSortBy: (sort: 'featured' | 'price-asc' | 'price-desc' | 'rating') => void;
  inStockOnly: boolean;
  setInStockOnly: (val: boolean) => void;

  // Products
  products: Product[];
  isProductsLoading: boolean;
  categories: Category[];
  addProduct: (product: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>) => boolean;
  updateProduct: (id: string, updates: Partial<Product>) => boolean;
  updateProductPriority: (id: string, priority: number | undefined) => boolean;
  updateProductStock: (id: string, newStock: number) => boolean;
  deleteProduct: (id: string) => boolean;
  toggleProductPublish: (id: string) => boolean;
  addProductReview: (
    productId: string,
    review: { rating: number; comment: string; reviewerName?: string; userGender?: UserGender }
  ) => Promise<boolean>;
  updateProductReview: (
    productId: string,
    reviewId: string,
    updates: { rating: number; comment: string }
  ) => Promise<boolean>;
  deleteProductReview: (productId: string, reviewId: string) => Promise<boolean>;
  syncBusinessKoroProducts: (
    apiKey?: string,
    targetCategoryId?: string,
    onProgress?: (synced: number, total: number) => void
  ) => Promise<{ success: boolean; count: number; message: string }>;

  // Notifications (Real-time system)
  notifications: AppNotification[];
  unreadNotificationsCount: number;
  addNotification: (
    notification: Omit<AppNotification, 'id' | 'createdAt' | 'isRead'>
  ) => Promise<boolean>;
  markNotificationAsRead: (notificationId: string) => Promise<void>;
  markAllNotificationsAsRead: () => Promise<void>;
  deleteNotification: (notificationId: string) => Promise<void>;
  clearAllNotifications: () => Promise<void>;

  // Categories (Admin)
  addCategory: (name: string, description?: string, sortOrder?: number) => boolean;
  updateCategory: (id: string, updates: Partial<Category>) => boolean;
  reorderCategories: (orderedIds: string[]) => boolean;
  deleteCategory: (id: string) => boolean;

  // Banners (Admin up to 10)
  banners: BannerSlide[];
  addBanner: (banner: Omit<BannerSlide, 'id' | 'createdAt'>) => boolean;
  updateBanner: (id: string, updates: Partial<BannerSlide>) => boolean;
  deleteBanner: (id: string) => boolean;
  toggleBannerActive: (id: string) => boolean;
  reorderBanners: (orderedIds: string[]) => boolean;

  // Cart & Checkout
  cart: CartItem[];
  addToCart: (product: Product, quantity?: number, selectedColor?: string, selectedSize?: string) => void;
  updateCartQuantity: (productId: string, quantity: number, selectedColor?: string, selectedSize?: string) => void;
  removeFromCart: (productId: string, selectedColor?: string, selectedSize?: string) => void;
  clearCart: () => void;
  cartTotalCount: number;
  cartSubtotal: number;
  cartTax: number;
  deliveryCharge: number;
  getDeliveryChargeForLocation: (district?: string, thana?: string) => number;
  cartTotal: number;
  isCheckoutOpen: boolean;
  setIsCheckoutOpen: (open: boolean) => void;
  openCheckoutModal: () => void;

  // Orders
  orders: Order[];
  createOrder: (
    shippingAddress: ShippingAddress,
    paymentMethod: PaymentMethod,
    optionalEmail?: string,
    paymentDetails?: {
      gateway?: 'bkash' | 'nagad' | 'rocket';
      senderNumber?: string;
      bkashNumber?: string;
      nagadNumber?: string;
      rocketNumber?: string;
      trxId?: string;
      advanceDiscount?: number;
    },
    customDiscount?: number
  ) => Promise<Order | null>;
  updateOrderStatus: (orderId: string, status: OrderStatus) => Promise<boolean>;
  refreshOrdersFromFirestore: () => Promise<Order[]>;
  userOrders: Order[];

  // RBAC Permission Helpers
  canAccessDashboard: boolean;
  isStaff: boolean;
  canManageUsers: boolean;
  canDeleteProduct: boolean;
  canEditProduct: boolean;
  canManageCategories: boolean;
  canViewAnalytics: boolean;
  canUpdateOrderStatus: boolean;

  // Unified Admin Drawer
  isAdminDrawerOpen: boolean;
  setIsAdminDrawerOpen: (open: boolean) => void;
  openAdminDrawer: () => void;
  closeAdminDrawer: () => void;

  // Feedback & Diagnostics
  toasts: NotificationToast[];
  addToast: (message: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
  removeToast: (id: string) => void;
  resetDemoData: () => void;
}

const StoreContext = createContext<StoreContextType | undefined>(undefined);

const STORAGE_KEY_PRODUCTS = 'xeeroo_store_products_v3';
const STORAGE_KEY_CATEGORIES = 'xeeroo_store_categories_v3';
const STORAGE_KEY_ORDERS = 'xeeroo_store_orders_v3';
const STORAGE_KEY_USERS = 'xeeroo_store_users_v3';
const STORAGE_KEY_CART = 'xeeroo_store_cart_v3';
const STORAGE_KEY_BANNERS = 'xeeroo_store_banners_v3';
const STORAGE_KEY_CURRENT_USER_ID = 'xeeroo_store_current_user_id_v3';
const STORAGE_KEY_NOTIFICATIONS = 'xeeroo_store_notifications_v3';
const STORAGE_KEY_GUEST_CHECKOUT = 'xeeroo_guest_checkout_enabled_v1';

export const isPhoneMatch = (p1?: string, p2?: string): boolean => {
  if (!p1 || !p2) return false;
  const d1 = p1.replace(/[^0-9]/g, '');
  const d2 = p2.replace(/[^0-9]/g, '');
  if (d1.length < 8 || d2.length < 8) return false;
  return d1 === d2 || d1.endsWith(d2) || d2.endsWith(d1);
};

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // 1. Users state
  const [users, setUsers] = useState<User[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_USERS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          // Filter out any legacy mock accounts (admin@xeeroo.com, staff@xeeroo.com, usr-admin-master)
          const cleaned = parsed.filter(
            (u: User) =>
              u.email !== 'admin@xeeroo.com' &&
              u.email !== 'staff@xeeroo.com' &&
              u.id !== 'usr-admin-master' &&
              u.id !== 'usr-mod-staff' &&
              u.id !== 'usr-admin-xeeroo'
          );
          return cleaned;
        }
      }
      return [];
    } catch {
      return [];
    }
  });

  const [currentUserId, setCurrentUserId] = useState<string | null>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_CURRENT_USER_ID);
      if (!saved || saved === 'null' || saved === '') return null;
      if (
        saved === 'usr-admin-xeeroo' ||
        saved === 'usr-customer-demo' ||
        saved === 'usr-admin-master' ||
        saved === 'usr-mod-staff'
      ) {
        localStorage.removeItem(STORAGE_KEY_CURRENT_USER_ID);
        return null;
      }
      return saved;
    } catch {
      return null;
    }
  });

  const currentUser = useMemo(() => {
    if (!currentUserId) return null;
    return users.find(u => u.id === currentUserId) || null;
  }, [users, currentUserId]);

  const isLoggedIn = !!currentUser;

  // Auth modal state
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<'login' | 'register' | 'forgot-password' | 'verify-otp' | 'admin-login'>('login');

  // Unified Admin Drawer State
  const [isAdminDrawerOpen, setIsAdminDrawerOpen] = useState(false);
  const openAdminDrawer = () => setIsAdminDrawerOpen(true);
  const closeAdminDrawer = () => setIsAdminDrawerOpen(false);

  // Checkout modal & page state
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const openCheckoutModal = () => {
    setViewMode('checkout');
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  };

  // Pending OTP registration state
  const [pendingRegistration, setPendingRegistration] = useState<{
    fullName: string;
    email: string;
    phone: string;
    password: string;
    otp: string;
  } | null>(null);

  const [pendingPasswordReset, setPendingPasswordReset] = useState<{
    identifier: string;
    email: string;
    otp: string;
  } | null>(null);

  // Product catalog loading state (prevents premature Product Not Found on page refresh)
  const [isProductsLoading, setIsProductsLoading] = useState<boolean>(true);

  // Cloud Database state (Firestore)
  const [dbStatus, setDbStatus] = useState<{
    isConnected: boolean;
    isSyncing: boolean;
    lastSyncedAt: string | null;
    error: string | null;
    projectId: string;
    productCount: number;
    userCount: number;
    orderCount: number;
  }>({
    isConnected: false,
    isSyncing: false,
    lastSyncedAt: null,
    error: null,
    projectId: 'xeeroo-store',
    productCount: 0,
    userCount: 0,
    orderCount: 0,
  });

  // Test Database Connection
  const testDbConnection = async () => {
    setDbStatus(prev => ({ ...prev, isSyncing: true }));
    const result = await testFirestoreConnection();
    setDbStatus(prev => ({
      ...prev,
      isSyncing: false,
      isConnected: result.success,
      error: result.success ? null : result.message,
      lastSyncedAt: result.success ? new Date().toLocaleTimeString() : prev.lastSyncedAt,
    }));
    if (result.success) {
      addToast(result.message, 'success');
    } else {
      addToast(`Database Warning: ${result.message}`, 'warning');
    }
    return result;
  };

  // One-click Push / Seed all catalog data to Firestore collections
  const syncCatalogToDatabase = async () => {
    setDbStatus(prev => ({ ...prev, isSyncing: true }));
    addToast('Pushing all products, categories, users & orders to Cloud Database...', 'info');
    const res = await syncAllDataToFirestore(products, categories, users, orders);
    setDbStatus(prev => ({
      ...prev,
      isSyncing: false,
      isConnected: res.success,
      error: res.success ? null : res.message,
      lastSyncedAt: res.success ? new Date().toLocaleTimeString() : prev.lastSyncedAt,
      productCount: res.counts.products,
      userCount: res.counts.users,
      orderCount: res.counts.orders,
    }));
    if (res.success) {
      addToast(res.message, 'success');
    } else {
      addToast(`Sync failed: ${res.message}`, 'error');
    }
    return { success: res.success, message: res.message };
  };

  // One-click Pull latest products, users & categories from Firestore
  const pullCatalogFromDatabase = async () => {
    setDbStatus(prev => ({ ...prev, isSyncing: true }));
    addToast('Pulling latest data from Cloud Database...', 'info');
    try {
      const [dbProds, dbCats, dbUsers, dbOrders] = await Promise.all([
        fetchFirestoreProducts(),
        fetchFirestoreCategories(),
        fetchFirestoreUsers(),
        fetchFirestoreOrders(),
      ]);

      let pulledCount = 0;
      if (dbProds.length > 0) {
        setProducts(sortProductsWithPriorityAndShuffle(dbProds));
        pulledCount += dbProds.length;
      }
      if (dbCats.length > 0) {
        setCategories(dbCats);
      }
      if (dbUsers.length > 0) {
        setUsers(prev => {
          const map = new Map<string, User>();
          prev.forEach(u => map.set(u.id, u));
          dbUsers.forEach(u => map.set(u.id, u));
          return Array.from(map.values());
        });
      }
      if (dbOrders.length > 0 || pendingLocalOrdersRef.current.size > 0) {
        const dbIds = new Set(dbOrders.map(o => o.id));
        const unsyncedLocal: Order[] = [];
        pendingLocalOrdersRef.current.forEach((order, id) => {
          if (dbIds.has(id)) {
            pendingLocalOrdersRef.current.delete(id);
          } else {
            unsyncedLocal.push(order);
          }
        });
        const merged = [...unsyncedLocal, ...dbOrders].sort(
          (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        );
        setOrders(merged);
      }

      setDbStatus(prev => ({
        ...prev,
        isSyncing: false,
        isConnected: true,
        lastSyncedAt: new Date().toLocaleTimeString(),
        productCount: dbProds.length,
        userCount: dbUsers.length,
        orderCount: dbOrders.length,
      }));

      addToast(`Pulled ${pulledCount} items from Cloud Database!`, 'success');
      return { success: true, message: `Successfully fetched ${dbProds.length} products.` };
    } catch (err: any) {
      setDbStatus(prev => ({ ...prev, isSyncing: false, error: err.message }));
      addToast(`Pull failed: ${err.message}`, 'error');
      return { success: false, message: err.message || 'Failed to pull data' };
    }
  };

  // Store-wide Telegram Bot alert configuration (Synchronized with Firestore)
  const [telegramConfig, setTelegramConfig] = useState<TelegramConfig>(() => getStoredTelegramConfig());

  // Store-wide Facebook Page Auto-Post configuration (Synchronized with Firestore)
  const [facebookConfig, setFacebookConfig] = useState<FacebookConfig>(() => getStoredFacebookConfig());

  // Store-wide Guest Checkout Access Switch (Admin Controlled, Synchronized with Firestore)
  const [guestCheckoutEnabled, setGuestCheckoutEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_GUEST_CHECKOUT);
      if (saved === 'false') return false;
      if (saved === 'true') return true;
      return true;
    } catch {
      return true;
    }
  });

  // Refs to track order statuses, seen notifications, pending local orders, and current user
  const ordersStatusRef = useRef<Map<string, OrderStatus>>(new Map());
  const seenNotifsRef = useRef<Set<string>>(new Set());
  const pendingLocalOrdersRef = useRef<Map<string, Order>>(new Map());
  const currentUserRef = useRef<User | null>(null);

  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  // Automatic connection test & real-time sync on boot
  useEffect(() => {
    let isMounted = true;
    let unsubscribeProducts: (() => void) | null = null;
    let unsubscribeOrders: (() => void) | null = null;
    let unsubscribeUsers: (() => void) | null = null;
    let unsubscribeNotifications: (() => void) | null = null;
    let unsubscribeTelegram: (() => void) | null = null;
    let unsubscribeFacebook: (() => void) | null = null;
    let unsubscribeCheckoutSettings: (() => void) | null = null;

    const initDatabase = async () => {
      try {
        const ping = await testFirestoreConnection();
        if (!isMounted) return;
        if (ping.success) {
          setDbStatus(prev => ({
            ...prev,
            isConnected: true,
            error: null,
            projectId: ping.projectId,
          }));

          const [dbProds, dbCats, dbUsers, dbOrders, dbTelegram, dbFacebook, dbCheckoutSettings] = await Promise.all([
            fetchFirestoreProducts(),
            fetchFirestoreCategories(),
            fetchFirestoreUsers(),
            fetchFirestoreOrders(),
            fetchFirestoreTelegramConfig(),
            fetchFirestoreFacebookConfig(),
            fetchFirestoreCheckoutSettings(),
          ]);

          if (!isMounted) return;

          // If database has products, arrange priority 1, 2, 3... at top and shuffle unranked below
          if (dbProds.length > 0) {
            setProducts(sortProductsWithPriorityAndShuffle(dbProds));

            // Retroactively assign 15-20 digit alphanumeric IDs to all previously uploaded products in Firestore
            const needsMigration = dbProds.some(p => !isAlphanumericProductId(p.shortCode));
            if (needsMigration) {
              console.log('[Firestore] Running retroactive 15-20 digit alphanumeric ID migration...');
              migrateFirestoreProductsToAlphanumericIds().then(res => {
                if (res.migratedCount > 0) {
                  console.log(`[Firestore] Successfully retroactively assigned alphanumeric IDs to ${res.migratedCount} products.`);
                }
              }).catch(err => {
                console.warn('Background alphanumeric ID migration notice:', err);
              });
            }
          } else {
            // First time seeding: Upload initial products to Firestore so all browsers have them!
            console.log('Seeding initial catalog to Firestore for multi-browser sync...');
            syncAllDataToFirestore(products, categories, users, orders);
          }

          if (dbCats.length > 0) {
            setCategories(dbCats);
          }
          if (dbUsers.length > 0) {
            setUsers(prev => {
              const map = new Map<string, User>();
              prev.forEach(u => map.set(u.id, u));
              dbUsers.forEach(u => map.set(u.id, u));
              return Array.from(map.values());
            });
          }
          if (dbOrders.length > 0 || pendingLocalOrdersRef.current.size > 0) {
            const dbIds = new Set(dbOrders.map(o => o.id));
            const unsyncedLocal: Order[] = [];
            pendingLocalOrdersRef.current.forEach((order, id) => {
              if (dbIds.has(id)) {
                pendingLocalOrdersRef.current.delete(id);
              } else {
                unsyncedLocal.push(order);
              }
            });
            const mergedInitialOrders = [...unsyncedLocal, ...dbOrders].sort(
              (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
            );
            setOrders(mergedInitialOrders);
            mergedInitialOrders.forEach(o => ordersStatusRef.current.set(o.id, o.status));
          }
          if (dbTelegram && isMounted) {
            setTelegramConfig(dbTelegram);
            saveStoredTelegramConfig(dbTelegram);
          }
          if (dbFacebook && isMounted) {
            setFacebookConfig(dbFacebook);
            saveStoredFacebookConfig(dbFacebook);
          }
          if (dbCheckoutSettings && isMounted) {
            setGuestCheckoutEnabled(dbCheckoutSettings.guestCheckoutEnabled);
            try {
              localStorage.setItem(
                STORAGE_KEY_GUEST_CHECKOUT,
                String(dbCheckoutSettings.guestCheckoutEnabled)
              );
            } catch {
              // ignore
            }
          }

          setDbStatus(prev => ({
            ...prev,
            isConnected: true,
            lastSyncedAt: new Date().toLocaleTimeString(),
            productCount: dbProds.length > 0 ? dbProds.length : products.length,
            userCount: dbUsers.length > 0 ? dbUsers.length : users.length,
            orderCount: dbOrders.length > 0 ? dbOrders.length : orders.length,
          }));

          // Attach real-time Firestore listener for products
          unsubscribeProducts = subscribeToFirestoreProducts((liveProducts) => {
            if (!isMounted) return;
            setProducts(liveProducts);
            setDbStatus(prev => ({
              ...prev,
              isConnected: true,
              productCount: liveProducts.length,
              lastSyncedAt: new Date().toLocaleTimeString(),
            }));
          });

          // Attach real-time Firestore listener for orders
          unsubscribeOrders = subscribeToFirestoreOrders((liveOrders) => {
            if (!isMounted) return;
            const liveIds = new Set(liveOrders.map(o => o.id));
            const unsyncedLocal: Order[] = [];
            pendingLocalOrdersRef.current.forEach((localOrder, id) => {
              if (liveIds.has(id)) {
                pendingLocalOrdersRef.current.delete(id);
              } else {
                unsyncedLocal.push(localOrder);
              }
            });
            const mergedLiveOrders = [...unsyncedLocal, ...liveOrders].sort(
              (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
            );

            const isInitial = ordersStatusRef.current.size === 0;
            mergedLiveOrders.forEach(o => {
              const prevStatus = ordersStatusRef.current.get(o.id);
              if (!isInitial && prevStatus && prevStatus !== o.status) {
                // Order status changed in Firestore!
                const activeUser = currentUserRef.current;
                if (activeUser) {
                  const currentId = (activeUser.id || '').trim();
                  const currentEmail = (activeUser.email || '').toLowerCase().trim();
                  const currentPhone = (activeUser.phone || '').replace(/[^0-9]/g, '');
                  const orderPhone = (o.shippingAddress?.phone || '').replace(/[^0-9]/g, '');
                  const isMyOrder =
                    (o.userId && (o.userId === currentId || currentId.includes(o.userId) || o.userId.includes(currentId))) ||
                    (currentEmail && o.userEmail && o.userEmail.toLowerCase() === currentEmail) ||
                    (currentPhone && orderPhone && orderPhone === currentPhone);

                  if (isMyOrder) {
                    addToast(`🔔 Order #${o.id} status updated to: ${o.status.toUpperCase()}!`, 'info');
                    playNotificationChime();
                  }
                }
              }
              ordersStatusRef.current.set(o.id, o.status);
            });

            setOrders(mergedLiveOrders);
            setDbStatus(prev => ({
              ...prev,
              isConnected: true,
              orderCount: mergedLiveOrders.length,
              lastSyncedAt: new Date().toLocaleTimeString(),
            }));
          });

          // Attach real-time Firestore listener for users & customers
          unsubscribeUsers = subscribeToFirestoreUsers((liveUsers) => {
            if (!isMounted) return;
            setUsers(prev => {
              const map = new Map<string, User>();
              prev.forEach(u => map.set(u.id, u));

              liveUsers.forEach(live => {
                // Match by existing ID or by email
                const existingById = map.get(live.id);
                const existingByEmail = Array.from(map.values()).find(
                  u => u.email && live.email && u.email.toLowerCase() === live.email.toLowerCase()
                );

                if (existingById) {
                  map.set(live.id, {
                    ...existingById,
                    ...live,
                    role: live.role, // role from Firestore is authoritative
                    approvalStatus: live.approvalStatus,
                    gender: live.gender || existingById.gender || 'male',
                  });
                } else if (existingByEmail) {
                  // Merge while preserving existing local ID so current user auth session doesn't disconnect
                  const merged: User = {
                    ...existingByEmail,
                    ...live,
                    id: existingByEmail.id,
                    role: live.role,
                    approvalStatus: live.approvalStatus,
                    gender: live.gender || existingByEmail.gender || 'male',
                  };
                  map.set(existingByEmail.id, merged);
                } else {
                  map.set(live.id, live);
                }
              });

              const updatedList = Array.from(map.values()).map(u => stripSensitiveUserFields(u) as User);
              try {
                localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(updatedList));
              } catch {
                // ignore
              }
              return updatedList;
            });
            setDbStatus(prev => ({
              ...prev,
              isConnected: true,
              userCount: liveUsers.length,
              lastSyncedAt: new Date().toLocaleTimeString(),
            }));
          });

          // Attach real-time Firestore listener for notifications
          unsubscribeNotifications = subscribeToFirestoreNotifications((liveNotifs) => {
            if (!isMounted) return;
            const isInitial = seenNotifsRef.current.size === 0;
            liveNotifs.forEach(n => {
              if (!isInitial && !seenNotifsRef.current.has(n.id)) {
                const activeUser = currentUserRef.current;

                // Case 1: Staff / Admin account logged in
                if (activeUser && (activeUser.role === 'admin' || activeUser.role === 'moderator')) {
                  if (n.targetRole === 'staff' || n.type === 'order_placed') {
                    addToast(`🔔 ${n.title}: ${n.message}`, 'info');
                    playNotificationChime();
                  }
                }

                // Case 2: Customer account logged in
                if (activeUser && activeUser.role === 'customer') {
                  // Customer MUST NEVER receive or hear chime for staff order_placed alerts
                  if (n.targetRole === 'staff' || n.type === 'order_placed') {
                    // Do nothing - strictly for admin/staff
                  } else {
                    const currentId = (activeUser.id || '').trim();
                    const currentEmail = (activeUser.email || '').toLowerCase().trim();
                    const currentPhone = (activeUser.phone || '').replace(/[^0-9]/g, '');
                    const notifTargetId = (n.userId || n.customerId || '').trim();
                    const notifEmail = (n.userEmail || '').toLowerCase().trim();
                    const notifPhone = (n.phone || '').replace(/[^0-9]/g, '');

                    // Strict targeting: ONLY trigger if notification explicitly matches this customer's account!
                    const isForMe =
                      (notifTargetId && (
                        notifTargetId === currentId ||
                        currentId.includes(notifTargetId) ||
                        notifTargetId.includes(currentId) ||
                        (currentPhone && notifTargetId === currentPhone)
                      )) ||
                      (currentEmail && notifEmail && notifEmail === currentEmail) ||
                      (currentPhone && notifPhone && notifPhone === currentPhone) ||
                      (Boolean(n.orderId) && orders.some(o => o.id === n.orderId && (
                        (o.userId && (o.userId === currentId || currentId.includes(o.userId) || o.userId.includes(currentId))) ||
                        (o.userEmail && o.userEmail.toLowerCase() === currentEmail) ||
                        (currentPhone && o.shippingAddress?.phone && o.shippingAddress.phone.replace(/[^0-9]/g, '') === currentPhone)
                      )));

                    // Customers only receive order status updates and review requests
                    if (isForMe && (n.type === 'order_status' || n.type === 'review_request')) {
                      addToast(`${n.title}: ${n.message}`, 'info');
                      playNotificationChime();
                    }
                  }
                }
              }
              seenNotifsRef.current.add(n.id);
            });

            setNotifications(liveNotifs);
            try {
              localStorage.setItem(STORAGE_KEY_NOTIFICATIONS, JSON.stringify(liveNotifs));
            } catch {
              // ignore
            }
          });

          // Attach real-time Firestore listener for Telegram Bot settings
          unsubscribeTelegram = subscribeToFirestoreTelegramConfig((remoteCfg) => {
            if (!isMounted) return;
            setTelegramConfig(remoteCfg);
            saveStoredTelegramConfig(remoteCfg);
          });

          // Attach real-time Firestore listener for Facebook Page settings
          unsubscribeFacebook = subscribeToFirestoreFacebookConfig((remoteCfg) => {
            if (!isMounted) return;
            setFacebookConfig(remoteCfg);
            saveStoredFacebookConfig(remoteCfg);
          });

          // Attach real-time Firestore listener for Guest Checkout Access Switch
          unsubscribeCheckoutSettings = subscribeToFirestoreCheckoutSettings((remoteCfg) => {
            if (!isMounted) return;
            setGuestCheckoutEnabled(remoteCfg.guestCheckoutEnabled);
            try {
              localStorage.setItem(
                STORAGE_KEY_GUEST_CHECKOUT,
                String(remoteCfg.guestCheckoutEnabled)
              );
            } catch {
              // ignore
            }
          });
        } else {
          setDbStatus(prev => ({
            ...prev,
            isConnected: false,
            error: ping.message,
          }));
        }
      } catch (err: any) {
        console.warn('Database initialization notice:', err);
      } finally {
        if (isMounted) {
          setIsProductsLoading(false);
        }
      }
    };

    initDatabase();
    return () => {
      isMounted = false;
      if (unsubscribeProducts) unsubscribeProducts();
      if (unsubscribeOrders) unsubscribeOrders();
      if (unsubscribeUsers) unsubscribeUsers();
      if (unsubscribeNotifications) unsubscribeNotifications();
      if (unsubscribeTelegram) unsubscribeTelegram();
      if (unsubscribeFacebook) unsubscribeFacebook();
      if (unsubscribeCheckoutSettings) unsubscribeCheckoutSettings();
    };
  }, []);

  const openLoginModal = () => {
    setAuthModalTab('login');
    setIsAuthModalOpen(true);
  };

  const openRegisterModal = () => {
    setAuthModalTab('register');
    setIsAuthModalOpen(true);
  };

  const openForgotPasswordModal = () => {
    setAuthModalTab('forgot-password');
    setIsAuthModalOpen(true);
  };

  // Customer Settings Modal state
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [settingsModalInitialTab, setSettingsModalInitialTab] = useState<'profile' | 'address' | 'security'>('profile');
  const openSettingsModal = (initialTab: 'profile' | 'address' | 'security' = 'profile') => {
    if (!currentUser) {
      openLoginModal();
    } else {
      setSettingsModalInitialTab(initialTab);
      setIsSettingsModalOpen(true);
    }
  };
  const closeSettingsModal = () => {
    setIsSettingsModalOpen(false);
  };

  // 2. Categories state
  const [categories, setCategories] = useState<Category[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_CATEGORIES);
      if (saved) {
        const parsed: Category[] = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          if (!parsed.some(c => c.id === 'all')) {
            parsed.unshift({
              id: 'all',
              name: 'All Categories',
              slug: 'all',
              description: 'Complete store catalog featuring all product departments and collections.',
              sortOrder: 1,
            });
          }
          return sortCategoriesByOrder(parsed);
        }
      }
      return sortCategoriesByOrder(INITIAL_CATEGORIES);
    } catch {
      return sortCategoriesByOrder(INITIAL_CATEGORIES);
    }
  });

  // 3. Products state
  const [products, setProducts] = useState<Product[]>(() => {
    const sanitizeWithRating = (list: Product[]): Product[] => {
      return list.map(p => {
        const revs = Array.isArray(p.reviews) ? p.reviews : [];
        const reviewsCount = revs.length;
        const rating = reviewsCount > 0
          ? Number((revs.reduce((sum, r) => sum + (Number(r.rating) || 5), 0) / reviewsCount).toFixed(1))
          : 0;
        return {
          ...p,
          shortCode: p.shortCode && isAlphanumericProductId(p.shortCode) ? p.shortCode.trim() : getProductShortCode(p),
          reviews: revs,
          reviewsCount,
          rating,
          soldCount: Number(p.soldCount) || 0,
        };
      });
    };

    try {
      const saved = localStorage.getItem(STORAGE_KEY_PRODUCTS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return sortProductsWithPriorityAndShuffle(sanitizeWithRating(parsed));
        }
      }
      return sortProductsWithPriorityAndShuffle(sanitizeWithRating(INITIAL_PRODUCTS));
    } catch {
      return sortProductsWithPriorityAndShuffle(sanitizeWithRating(INITIAL_PRODUCTS));
    }
  });

  // 4. Banners state (up to 10 banners)
  const [banners, setBanners] = useState<BannerSlide[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_BANNERS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
      return INITIAL_BANNERS;
    } catch {
      return INITIAL_BANNERS;
    }
  });

  // 5. Orders state
  const [orders, setOrders] = useState<Order[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_ORDERS);
      return saved ? JSON.parse(saved) : INITIAL_ORDERS;
    } catch {
      return INITIAL_ORDERS;
    }
  });

  // 6. Cart state
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_CART);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Notifications state (Real-time synced with Firestore)
  const [notifications, setNotifications] = useState<AppNotification[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_NOTIFICATIONS);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });



  // 7. Navigation / View initialized from current URL
  const initialRoute = useMemo(() => parseRouteFromLocation(), []);
  const [viewMode, setViewMode] = useState<ViewMode>(initialRoute.viewMode);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(initialRoute.productId);
  const [dashboardTab, setDashboardTab] = useState<DashboardTab>(initialRoute.dashboardTab || 'products');

  // Unified navigation methods with clean URL routing
  const navigateTo = (path: string, options?: { replace?: boolean }) => {
    if (typeof window === 'undefined') return;
    if (options?.replace) {
      window.history.replaceState({}, '', path);
    } else {
      window.history.pushState({}, '', path);
    }
    const route = parseRouteFromLocation();
    setViewMode(route.viewMode);
    setSelectedProductId(route.productId);
    if (route.dashboardTab) {
      setDashboardTab(route.dashboardTab);
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  };

  const navigateToProduct = (productIdOrSlug: string) => {
    const clean = (productIdOrSlug || '').trim();
    const matched = findProductByIdentifier(products, clean);
    const shortCode = matched ? getProductShortCode(matched) : clean;
    setSelectedProductId(matched ? matched.id : clean);
    setViewMode('product-detail');
    syncBrowserUrl('product-detail', {
      productId: matched ? matched.id : clean,
      shortCode,
      slug: shortCode,
      pageTitle: matched?.title,
    });
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  };

  const navigateToContact = () => {
    setSelectedProductId(null);
    setViewMode('contact');
    syncBrowserUrl('contact');
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  };

  const navigateToCheckout = () => {
    setSelectedProductId(null);
    setViewMode('checkout');
    syncBrowserUrl('checkout');
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  };

  const navigateToOrders = () => {
    setSelectedProductId(null);
    setViewMode('orders');
    syncBrowserUrl('orders');
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  };

  const navigateToDashboard = (tab?: DashboardTab) => {
    if (currentUser?.role !== 'admin') {
      if (tab === 'my-orders') {
        navigateToOrders();
        return;
      }
      addToast('Admin Dashboard access is restricted to administrator accounts.', 'warning');
      navigateToStore();
      return;
    }
    setSelectedProductId(null);
    const targetTab = tab || dashboardTab || 'products';
    setDashboardTab(targetTab);
    setViewMode('dashboard');
    syncBrowserUrl('dashboard', { dashboardTab: targetTab });
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  };

  const navigateToStore = (categoryIdOrEvent?: string | React.MouseEvent) => {
    setSelectedProductId(null);
    setViewMode('store');
    syncBrowserUrl('store');
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const categoryId = typeof categoryIdOrEvent === 'string' ? categoryIdOrEvent : undefined;
    if (categoryId) {
      setSelectedCategory(categoryId);
    } else if (!selectedCategory) {
      const topCatId = categories[0]?.id || 'all';
      setSelectedCategory(topCatId);
    }
  };

  const navigateToSchemaDocs = () => {
    setSelectedProductId(null);
    setViewMode('schema-docs');
    syncBrowserUrl('schema-docs');
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  };

  // Listen to browser Back/Forward navigation & Hash changes
  useEffect(() => {
    const handlePopState = () => {
      const route = parseRouteFromLocation();
      setViewMode(route.viewMode);
      setSelectedProductId(route.productId);
      if (route.dashboardTab) {
        setDashboardTab(route.dashboardTab);
      }
      if (route.searchQuery) {
        setSearchQuery(route.searchQuery);
      }
      if (route.category) {
        setSelectedCategory(route.category);
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('hashchange', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('hashchange', handlePopState);
    };
  }, []);

  // Sync browser URL whenever viewMode, selectedProductId, or dashboardTab changes
  useEffect(() => {
    const matched = selectedProductId
      ? findProductByIdentifier(products, selectedProductId)
      : null;
    const shortCode = matched ? getProductShortCode(matched) : selectedProductId;

    syncBrowserUrl(viewMode, {
      productId: matched?.id || selectedProductId,
      shortCode,
      slug: shortCode,
      dashboardTab: viewMode === 'dashboard' ? dashboardTab : null,
      pageTitle: matched?.title,
      replace: true,
    });
  }, [viewMode, selectedProductId, dashboardTab, products]);

  // 8. Store filter states
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>(() => {
    try {
      const route = parseRouteFromLocation();
      if (route.category) return route.category;
      const savedCats = localStorage.getItem(STORAGE_KEY_CATEGORIES);
      const parsedCats: Category[] = savedCats ? JSON.parse(savedCats) : INITIAL_CATEGORIES;
      const sorted = sortCategoriesByOrder(parsedCats);
      return sorted[0]?.id || 'cat-audio';
    } catch {
      return 'cat-audio';
    }
  });
  const [priceRange, setPriceRange] = useState<[number, number]>([0, 150000]);
  const [sortBy, setSortBy] = useState<'featured' | 'price-asc' | 'price-desc' | 'rating'>('featured');
  const [inStockOnly, setInStockOnly] = useState(false);

  // 9. Notification toasts
  const [toasts, setToasts] = useState<NotificationToast[]>([]);

  const addToast = (message: string, type: 'success' | 'error' | 'warning' | 'info' = 'info') => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`;
    setToasts(prev => [...prev, { id, message, type, timestamp: Date.now() }]);
    setTimeout(() => {
      removeToast(id);
    }, 4500);
  };

  const removeToast = (id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  };

  // Sync state to local storage
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_PRODUCTS, JSON.stringify(products));
  }, [products]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_CATEGORIES, JSON.stringify(categories));
  }, [categories]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_BANNERS, JSON.stringify(banners));
  }, [banners]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_ORDERS, JSON.stringify(orders));
  }, [orders]);

  useEffect(() => {
    try {
      const safeUsers = users.map(u => stripSensitiveUserFields(u));
      localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(safeUsers));
    } catch {
      // ignore
    }
  }, [users]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_CART, JSON.stringify(cart));
  }, [cart]);

  useEffect(() => {
    if (currentUserId) {
      localStorage.setItem(STORAGE_KEY_CURRENT_USER_ID, currentUserId);
    } else {
      localStorage.removeItem(STORAGE_KEY_CURRENT_USER_ID);
    }
  }, [currentUserId]);

  // RBAC permissions check - strictly restrict admin dashboard to role === 'admin'
  const isAdmin = currentUser?.role === 'admin';
  const isStaff = currentUser?.role === 'moderator' || currentUser?.role === 'admin';
  const canAccessDashboard = currentUser?.role === 'admin';
  const canManageUsers = currentUser?.role === 'admin';
  const canDeleteProduct = isStaff;
  const canEditProduct = isStaff;
  const canManageCategories = isStaff;
  const canViewAnalytics = currentUser?.role === 'admin';
  const canUpdateOrderStatus = isStaff;

  // Auth Operations: Firebase Auth first (server-verified), then Firestore profile lookup
  // Phone login resolves email via SHA-256 keyed zero-PII auth_lookup (never lists users).
  const login = async (
    identifier: string,
    password?: string
  ): Promise<{ success: boolean; message: string; user?: User }> => {
    const clean = identifier.trim().toLowerCase();
    const cleanDigits = identifier.replace(/[^0-9]/g, '');

    if (!clean) {
      addToast('Please enter your email or phone number.', 'error');
      return { success: false, message: 'Email or phone number is required' };
    }

    if (!password || !password.trim()) {
      addToast('Please enter your password.', 'error');
      return { success: false, message: 'Password is required' };
    }

    // Disallow the removed legacy mock admin account
    if (clean === 'admin@xeeroo.com' || clean === 'staff@xeeroo.com') {
      addToast('Legacy default admin accounts have been removed. Please log in with your registered account.', 'error');
      return { success: false, message: 'Legacy admin account removed. Please use your registered account.' };
    }

    // 1. Resolve target email (directly for email login, or via SHA-256 keyed auth_lookup for phone login)
    let authEmail = '';
    if (clean.includes('@')) {
      authEmail = clean;
    } else if (cleanDigits.length >= 8) {
      const resolvedEmail = await resolveEmailByPhoneLookup(identifier);
      if (resolvedEmail) {
        authEmail = resolvedEmail;
      } else {
        // Fallback: check local cached users list only to resolve the email (never bypasses Firebase Auth)
        const localMatch = users.find(u => {
          const uPhoneDigits = (u.phone || '').replace(/[^0-9]/g, '');
          return (
            u.email &&
            uPhoneDigits.length >= 8 &&
            (uPhoneDigits === cleanDigits ||
              uPhoneDigits.endsWith(cleanDigits) ||
              cleanDigits.endsWith(uPhoneDigits))
          );
        });
        if (localMatch?.email) {
          authEmail = localMatch.email.trim().toLowerCase();
        }
      }

      if (!authEmail) {
        const msg =
          'Phone login could not find a linked account yet. Please sign in once with your Email or Google account to link your phone number automatically.';
        addToast(msg, 'error');
        return { success: false, message: msg };
      }
    } else {
      addToast('Please enter a valid email address or mobile phone number.', 'error');
      return { success: false, message: 'Invalid email or phone number format.' };
    }

    // 2. Authenticate with Firebase Auth FIRST so request.auth is active before reading Firestore
    const fbAuthRes = await signInFirebaseUser(authEmail, password);
    if (!fbAuthRes.success || !fbAuthRes.user) {
      const errCode = fbAuthRes.code || '';
      if (errCode === 'auth/operation-not-allowed') {
        const msg =
          'Email/Password login is currently disabled in Firebase Console. Please enable Email/Password under Authentication → Sign-in method, or use "Continue with Google".';
        addToast(msg, 'error');
        return { success: false, message: msg };
      }
      if (
        errCode === 'auth/wrong-password' ||
        errCode === 'auth/invalid-credential' ||
        errCode === 'auth/invalid-login-credentials'
      ) {
        const msg = 'Incorrect email/phone or password. Please check your credentials and try again.';
        addToast(msg, 'error');
        return { success: false, message: msg };
      }
      if (errCode === 'auth/user-not-found') {
        const msg =
          'No password account found for this email. If you previously signed up with Google, please click "Continue with Google", or create a new account.';
        addToast(msg, 'error');
        return { success: false, message: msg };
      }
      if (errCode === 'auth/too-many-requests') {
        const msg = 'Too many failed login attempts. Please reset your password or try again later.';
        addToast(msg, 'error');
        return { success: false, message: msg };
      }
      const fallbackMsg = fbAuthRes.error || 'Authentication failed. Please check your credentials.';
      addToast(fallbackMsg, 'error');
      return { success: false, message: fallbackMsg };
    }

    // 3. Firebase Auth succeeded! Now fetch authoritative user profile from Firestore (UID, legacy ID, or email)
    const fbUser = fbAuthRes.user;
    const firestoreUser = (await fetchFirestoreUserForSignedInAuth(
      fbUser.uid,
      fbUser.email || authEmail
    )) as (User & { hasLegacyPassword?: boolean }) | null;

    if (firestoreUser?.hasLegacyPassword) {
      stripLegacyFirestorePassword(firestoreUser.id).catch(() => {});
    }

    const baseEmail = (firestoreUser?.email || fbUser.email || authEmail).trim().toLowerCase();
    const assignedRole: UserRole = firestoreUser
      ? normalizeUserRole(firestoreUser.role)
      : 'customer';

    const loggedInUser: User = stripSensitiveUserFields({
      ...(firestoreUser || {}),
      id: firestoreUser?.id || `usr-fb-${fbUser.uid}`,
      email: baseEmail,
      fullName: sanitizeText(firestoreUser?.fullName || fbUser.displayName || 'User', 120),
      role: assignedRole,
      phone: sanitizeText(firestoreUser?.phone || fbUser.phoneNumber || '', 30),
      approvalStatus: (firestoreUser?.approvalStatus as any) || 'approved',
      isVerified: true,
      avatarUrl: firestoreUser?.avatarUrl || fbUser.photoURL || '',
      gender: (firestoreUser?.gender as any) || 'male',
      createdAt: firestoreUser?.createdAt || new Date().toISOString(),
      isBanned: Boolean(firestoreUser?.isBanned),
      address: firestoreUser?.address || {
        fullName: sanitizeText(firestoreUser?.fullName || fbUser.displayName || 'User', 120),
        street: '',
        city: 'Dhaka',
        state: 'Dhaka',
        postalCode: '1200',
        country: 'Bangladesh',
        phone: sanitizeText(firestoreUser?.phone || fbUser.phoneNumber || '', 30),
      },
    }) as User;

    if (loggedInUser.isBanned) {
      await signOut(auth).catch(() => {});
      addToast('This account has been suspended by administration.', 'error');
      return { success: false, message: 'Account suspended' };
    }

    // Ensure profile exists in Firestore and phone lookup index is populated for future phone logins
    if (!firestoreUser) {
      await saveFirestoreCustomer(loggedInUser).catch(() => {});
    } else if (loggedInUser.phone) {
      syncPhoneAuthLookup(loggedInUser.id, loggedInUser.email, loggedInUser.phone).catch(() => {});
    }

    setUsers(prev => {
      const filtered = prev.filter(
        u =>
          u.id !== loggedInUser.id &&
          (u.email ? u.email.toLowerCase() !== loggedInUser.email.toLowerCase() : true)
      );
      return [...filtered, loggedInUser];
    });

    setCurrentUserId(loggedInUser.id);
    localStorage.setItem(STORAGE_KEY_CURRENT_USER_ID, loggedInUser.id);
    setIsAuthModalOpen(false);

    if (loggedInUser.role === 'admin') {
      addToast(`Welcome back, ${loggedInUser.fullName} (Administrator)!`, 'success');
    } else if (loggedInUser.role === 'moderator') {
      addToast(`Welcome back, ${loggedInUser.fullName} (Staff/Moderator)!`, 'success');
    } else {
      addToast(`Signed in successfully as ${loggedInUser.fullName}!`, 'success');
    }

    return { success: true, message: 'Logged in successfully', user: loggedInUser };
  };

  // Security fix: Passwordless admin login bypass removed. Always require real authentication.
  const loginAsAdmin = () => {
    setIsAuthModalOpen(true);
    setAuthModalTab('login');
    addToast('Please sign in with your verified Administrator credentials.', 'info');
  };

  const loginWithGoogle = (googleData: {
    email: string;
    fullName: string;
    avatarUrl?: string;
    phone?: string;
    uid?: string;
  }) => {
    const cleanEmail = googleData.email.trim().toLowerCase();
    if (!cleanEmail) {
      addToast('Please provide a valid Google email address.', 'error');
      return { success: false, message: 'Email address is required' };
    }

    const existing = users.find(u => u.email.toLowerCase() === cleanEmail);

    if (existing) {
      if (existing.isBanned) {
        addToast('This account has been suspended by administration.', 'error');
        return { success: false, message: 'Account suspended' };
      }
      setCurrentUserId(existing.id);
      try {
        localStorage.setItem(STORAGE_KEY_CURRENT_USER_ID, existing.id);
      } catch {
        // ignore
      }
      setIsAuthModalOpen(false);

      if (existing.role === 'admin' || existing.role === 'moderator') {
        setViewMode('dashboard');
        if (existing.role === 'moderator') {
          setDashboardTab('orders');
        }
        addToast(`Signed in with Google! Welcome back, ${existing.fullName} (${existing.role.toUpperCase()}).`, 'success');
      } else {
        addToast(`Signed in with Google! Welcome, ${existing.fullName}.`, 'success');
      }
      return { success: true, message: 'Logged in successfully with Google', user: existing };
    }

    // Auto-register new Google user with pre-approved status
    const userFullName = googleData.fullName.trim() || cleanEmail.split('@')[0] || 'Google User';
    const newUser: User = {
      id: googleData.uid ? `usr-g-${googleData.uid}` : `usr-g-${Date.now()}`,
      email: cleanEmail,
      fullName: userFullName,
      phone: googleData.phone || '',
      role: 'customer',
      approvalStatus: 'approved',
      isVerified: true,
      gender: 'male',
      avatarUrl: googleData.avatarUrl || '',
      createdAt: new Date().toISOString(),
      isBanned: false,
      address: {
        fullName: userFullName,
        street: '',
        city: 'Dhaka',
        state: 'Dhaka',
        postalCode: '1200',
        country: 'Bangladesh',
        phone: googleData.phone || '',
      },
    };

    setUsers(prev => [...prev, newUser]);
    // Save to Firestore collections
    saveFirestoreCustomer(newUser);

    setCurrentUserId(newUser.id);
    try {
      localStorage.setItem(STORAGE_KEY_CURRENT_USER_ID, newUser.id);
    } catch {
      // ignore
    }
    setIsAuthModalOpen(false);
    addToast(`Account created and signed in with Google! Welcome, ${newUser.fullName}.`, 'success');
    return { success: true, message: 'Signed in with Google', user: newUser };
  };

  const loginWithGooglePopup = async (): Promise<{ success: boolean; message: string; user?: User }> => {
    try {
      const res = await signInWithGooglePopup();
      if (res.success && res.user) {
        const fbUser = res.user;
        const cleanEmail = (fbUser.email || '').trim().toLowerCase();
        // Fetch authoritative profile from Firestore after Google Auth succeeds (handles legacy IDs & roles)
        const firestoreUser = (await fetchFirestoreUserForSignedInAuth(
          fbUser.uid,
          cleanEmail
        )) as (User & { hasLegacyPassword?: boolean }) | null;

        if (firestoreUser) {
          if (firestoreUser.hasLegacyPassword) {
            stripLegacyFirestorePassword(firestoreUser.id).catch(() => {});
          }
          if (firestoreUser.isBanned) {
            await signOut(auth).catch(() => {});
            addToast('This account has been suspended by administration.', 'error');
            return { success: false, message: 'Account suspended' };
          }
          const safeUser = stripSensitiveUserFields({
            ...firestoreUser,
            role: normalizeUserRole(firestoreUser.role),
            avatarUrl: firestoreUser.avatarUrl || fbUser.photoURL || '',
            phone: firestoreUser.phone || fbUser.phoneNumber || '',
          }) as User;

          if (safeUser.phone) {
            syncPhoneAuthLookup(safeUser.id, safeUser.email, safeUser.phone).catch(() => {});
          }

          setUsers(prev => {
            const filtered = prev.filter(
              u =>
                u.id !== safeUser.id &&
                (u.email ? u.email.toLowerCase() !== safeUser.email.toLowerCase() : true)
            );
            return [...filtered, safeUser];
          });
          setCurrentUserId(safeUser.id);
          try {
            localStorage.setItem(STORAGE_KEY_CURRENT_USER_ID, safeUser.id);
          } catch {
            // ignore
          }
          setIsAuthModalOpen(false);
          if (safeUser.role === 'admin' || safeUser.role === 'moderator') {
            setViewMode('dashboard');
            if (safeUser.role === 'moderator') {
              setDashboardTab('orders');
            }
            addToast(`Signed in with Google! Welcome back, ${safeUser.fullName} (${safeUser.role.toUpperCase()}).`, 'success');
          } else {
            addToast(`Signed in with Google! Welcome, ${safeUser.fullName}.`, 'success');
          }
          return { success: true, message: 'Logged in successfully with Google', user: safeUser };
        }

        const gRes = loginWithGoogle({
          email: fbUser.email || '',
          fullName: fbUser.displayName || 'Google Customer',
          avatarUrl: fbUser.photoURL || undefined,
          phone: fbUser.phoneNumber || undefined,
          uid: fbUser.uid,
        });
        return gRes;
      }
      return { success: false, message: res.error || 'Google login was cancelled.' };
    } catch (err: unknown) {
      const error = err as { message?: string };
      return { success: false, message: error.message || 'Google sign-in error.' };
    }
  };

  // 2-Step OTP Registration for Customers
  const initiateRegistration = (data: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
  }): { success: boolean; message: string; otp?: string } => {
    const cleanEmail = data.email.trim().toLowerCase();
    const cleanDigits = data.phone.replace(/[^0-9]/g, '');

    if (users.some(u => u.email.toLowerCase() === cleanEmail)) {
      addToast('An account with this email already exists. Please sign in.', 'error');
      return { success: false, message: 'Email already registered' };
    }

    if (
      cleanDigits.length >= 8 &&
      users.some(u => (u.phone || '').replace(/[^0-9]/g, '') === cleanDigits)
    ) {
      addToast('An account with this phone number already exists. Please sign in.', 'error');
      return { success: false, message: 'Phone number already registered' };
    }

    // Generate a cryptographically secure 6-digit OTP (CSPRNG)
    const generatedOtp = generateSecureOtp();
    setPendingRegistration({
      fullName: sanitizeText(data.fullName, 120),
      email: cleanEmail,
      phone: sanitizeText(data.phone, 30),
      password: data.password,
      otp: generatedOtp,
    });

    // Dispatch OTP code to the user's email via backend service
    fetch('/api/send-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to: cleanEmail,
        subject: 'XEEROO Account Verification OTP Code',
        otp: generatedOtp,
        type: 'registration_otp',
      }),
    }).catch(err => {
      console.warn('Email dispatch warning:', err);
    });

    setAuthModalTab('verify-otp');
    addToast(`A 6-digit verification code has been dispatched to ${cleanEmail}. Please check your email inbox.`, 'info');

    // Never return raw OTP to caller
    return { success: true, message: 'OTP sent to email' };
  };

  const verifyOtpAndComplete = (enteredOtp: string): { success: boolean; message: string; user?: User } => {
    if (!pendingRegistration) {
      addToast('Registration session timed out. Please fill out the form again.', 'error');
      setAuthModalTab('register');
      return { success: false, message: 'No registration session found' };
    }

    if (enteredOtp.trim() !== pendingRegistration.otp.trim()) {
      addToast('Incorrect 6-digit OTP code. Please enter the valid code received in your email.', 'error');
      return { success: false, message: 'Incorrect OTP code' };
    }

    const session = pendingRegistration;
    const newUser: User = {
      id: `usr-cust-${Date.now()}`,
      email: session.email,
      fullName: sanitizeText(session.fullName, 120),
      phone: sanitizeText(session.phone, 30),
      role: 'customer',
      approvalStatus: 'approved',
      isVerified: true,
      gender: 'male',
      avatarUrl: '',
      createdAt: new Date().toISOString(),
      isBanned: false,
      address: {
        fullName: sanitizeText(session.fullName, 120),
        street: '',
        city: 'Dhaka',
        state: 'Dhaka',
        postalCode: '1200',
        country: 'Bangladesh',
        phone: sanitizeText(session.phone, 30),
      },
    };

    setUsers(prev => [...prev, stripSensitiveUserFields(newUser) as User]);

    // Register in Firebase Auth FIRST so request.auth is established before saving to Firestore
    registerFirebaseUser(session.email, session.password)
      .then(async fbRes => {
        const userId = fbRes.success && fbRes.user ? fbRes.user.uid : newUser.id;
        const passwordHash = await hashPasswordPBKDF2(session.password);
        await saveFirestoreCustomer({ ...newUser, id: userId, passwordHash });
        if (fbRes.success && fbRes.user && newUser.phone) {
          await syncPhoneAuthLookup(userId, session.email, newUser.phone);
        }
      })
      .catch(err => {
        console.warn('Secure user registration error:', err);
      });

    setPendingRegistration(null);
    setAuthModalTab('login');
    addToast('Account verified successfully! Please sign in with your email or phone.', 'success');

    return { success: true, message: 'Account verified successfully', user: newUser };
  };

  const resendOtp = () => {
    if (!pendingRegistration) return null;
    const newOtp = generateSecureOtp();
    setPendingRegistration(prev => (prev ? { ...prev, otp: newOtp } : null));

    fetch('/api/send-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to: pendingRegistration.email,
        subject: 'XEEROO Account Verification OTP Code (Resent)',
        otp: newOtp,
        type: 'registration_otp',
      }),
    }).catch(err => {
      console.warn('Email resend warning:', err);
    });

    addToast(`New verification code sent to ${pendingRegistration.email}. Please check your inbox.`, 'info');
    return null;
  };

  // Send 6-digit Password Reset OTP to Email
  const sendPasswordResetOtp = async (
    identifier: string
  ): Promise<{ success: boolean; message: string; email?: string }> => {
    const clean = identifier.trim().toLowerCase();
    const cleanDigits = identifier.replace(/[^0-9]/g, '');

    const matchedUser = users.find(u => {
      const emailMatch = u.email.toLowerCase() === clean;
      const uPhoneDigits = (u.phone || '').replace(/[^0-9]/g, '');
      const phoneMatch =
        cleanDigits.length >= 8 &&
        (uPhoneDigits === cleanDigits ||
          uPhoneDigits.endsWith(cleanDigits) ||
          cleanDigits.endsWith(uPhoneDigits));
      return emailMatch || phoneMatch;
    });

    const targetEmail = matchedUser?.email || (clean.includes('@') ? clean : null);

    if (!targetEmail) {
      addToast('No registered account found with this phone number or email.', 'error');
      return { success: false, message: 'Account not found' };
    }

    const resetOtp = generateSecureOtp();
    setPendingPasswordReset({
      identifier: identifier.trim(),
      email: targetEmail,
      otp: resetOtp,
    });

    // Dispatch password reset email via server-side email endpoint
    try {
      await fetch('/api/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: targetEmail,
          subject: 'XEEROO Password Reset Verification Code',
          otp: resetOtp,
          type: 'password_reset_otp',
        }),
      });
    } catch (err) {
      console.warn('Reset email dispatch notice:', err);
    }

    addToast(`A 6-digit password reset code has been sent to ${targetEmail}. Please check your email inbox.`, 'info');
    return {
      success: true,
      message: `A 6-digit reset code has been dispatched to ${targetEmail}.`,
      email: targetEmail,
    };
  };

  // Verify Reset OTP and set new password
  const verifyPasswordResetOtpAndSetPassword = async (
    enteredOtp: string,
    newPassword: string
  ): Promise<{ success: boolean; message: string }> => {
    if (!pendingPasswordReset) {
      addToast('Password reset session expired. Please request a new code.', 'error');
      return { success: false, message: 'No active reset session' };
    }

    if (enteredOtp.trim() !== pendingPasswordReset.otp.trim()) {
      addToast('Incorrect 6-digit OTP code entered. Please check your email.', 'error');
      return { success: false, message: 'Incorrect OTP code' };
    }

    if (!newPassword || newPassword.length < 6) {
      addToast('Password must be at least 6 characters long.', 'error');
      return { success: false, message: 'Password must be at least 6 characters' };
    }

    const targetEmail = pendingPasswordReset.email.toLowerCase();
    const userIndex = users.findIndex(u => u.email.toLowerCase() === targetEmail);

    if (userIndex !== -1) {
      const hashedPassword = await hashPasswordPBKDF2(newPassword);
      const safeUser = stripSensitiveUserFields(users[userIndex]) as User;
      setUsers(prev => prev.map((u, i) => (i === userIndex ? safeUser : u)));
      await saveFirestoreCustomer({ ...safeUser, passwordHash: hashedPassword });
    }

    setPendingPasswordReset(null);
    setAuthModalTab('login');
    addToast('Password updated successfully! You can now sign in with your new password.', 'success');
    return { success: true, message: 'Password updated successfully' };
  };

  // Admin Account Creator — STRICTLY restricted to existing authenticated Administrators, password hashed with PBKDF2.
  const createAdminAccountInDatabase = async (data: {
    fullName: string;
    email: string;
    phone?: string;
    password: string;
  }): Promise<{ success: boolean; message: string; user?: User }> => {
    if (!canManageUsers) {
      addToast('Forbidden: Only verified Administrators can create admin accounts.', 'error');
      return { success: false, message: 'Forbidden: Admin access required' };
    }

    const cleanEmail = sanitizeText(data.email, 160).toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      addToast('Please enter a valid email address for the administrator.', 'error');
      return { success: false, message: 'Invalid email' };
    }
    if (!data.password || data.password.length < 8) {
      addToast('Administrator password must be at least 8 characters long.', 'error');
      return { success: false, message: 'Password must be at least 8 characters' };
    }

    const cleanName = sanitizeText(data.fullName || 'Administrator', 120);
    const cleanPhone = sanitizeText(data.phone || '', 30);
    const passwordHash = await hashPasswordPBKDF2(data.password);

    const adminUser: User = {
      id: `usr-admin-${Date.now()}`,
      email: cleanEmail,
      fullName: cleanName,
      phone: cleanPhone,
      role: 'admin',
      approvalStatus: 'approved',
      isVerified: true,
      isBanned: false,
      avatarUrl: '',
      createdAt: new Date().toISOString(),
      address: {
        fullName: cleanName,
        street: 'HQ Station',
        city: 'Dhaka',
        state: 'Dhaka',
        postalCode: '1200',
        country: 'Bangladesh',
        phone: cleanPhone,
      },
    };

    setUsers(prev => {
      const filtered = prev.filter(u => u.email.toLowerCase() !== cleanEmail);
      return [...filtered, stripSensitiveUserFields(adminUser) as User];
    });

    await saveFirestoreCustomer({ ...adminUser, passwordHash });
    addToast(`Admin account (${adminUser.email}) created securely.`, 'success');
    return { success: true, message: 'Admin account created successfully', user: adminUser };
  };

  // Security fix: Unauthenticated direct password reset overwrite removed. Always send official Firebase reset link.
  const resetPassword = async (
    identifier: string
  ): Promise<{ success: boolean; message: string; isEmailSent?: boolean; canDirectReset?: boolean }> => {
    const clean = identifier.trim().toLowerCase();

    if (!clean.includes('@')) {
      const msg = 'For security reasons, password reset requires your registered email address.';
      addToast(msg, 'info');
      return { success: false, message: msg, canDirectReset: false };
    }

    const fbRes = await sendFirebasePasswordReset(clean);
    if (fbRes.success) {
      addToast(`Password reset link sent to ${clean}! Please check your Inbox and Spam/Junk folder.`, 'success');
      return { success: true, message: fbRes.message, isEmailSent: true };
    }

    const safeMsg = 'If an account exists for this email, a password reset link has been sent.';
    addToast(safeMsg, 'info');
    return { success: true, message: safeMsg, isEmailSent: true };
  };

  const register = async (data: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
    address?: ShippingAddress;
  }): Promise<{ success: boolean; message: string; user?: User }> => {
    const cleanEmail = data.email.trim().toLowerCase();
    const rawPhone = data.phone.trim();
    const cleanDigits = normalizeBDPhone(rawPhone);

    if (!isValidBDPhone(rawPhone)) {
      addToast('Invalid phone number: Please provide an 11-digit Bangladeshi mobile number starting with 013-019 (e.g. 017XXXXXXXX).', 'error');
      return {
        success: false,
        message: 'Invalid phone number. A valid 11-digit Bangladeshi mobile number (013-019) is required.',
      };
    }

    if (users.some(u => u.email.toLowerCase() === cleanEmail)) {
      addToast('An account with this email already exists. Please log in.', 'error');
      return { success: false, message: 'An account with this email already exists.' };
    }

    if (
      cleanDigits.length >= 8 &&
      users.some(u => (u.phone || '').replace(/[^0-9]/g, '') === cleanDigits)
    ) {
      addToast('An account with this phone number already exists. Please log in.', 'error');
      return { success: false, message: 'An account with this phone number already exists.' };
    }

    const cleanFullName = sanitizeText(data.fullName, 120);
    const cleanPhone = sanitizeText(data.phone, 30);

    // 1. Register in Firebase Auth FIRST so request.auth is active for secure Firestore writes
    const fbReg = await registerFirebaseUser(cleanEmail, data.password);
    if (!fbReg.success || !fbReg.user) {
      if (fbReg.code === 'auth/operation-not-allowed') {
        const msg =
          'Email/Password registration is currently disabled in Firebase Console. Please enable Email/Password under Authentication → Sign-in method, or click "Sign up with Google".';
        addToast(msg, 'error');
        return { success: false, message: msg };
      }
      if (fbReg.code === 'auth/email-already-in-use') {
        const msg = 'An account with this email already exists. Please sign in instead.';
        addToast(msg, 'error');
        return { success: false, message: msg };
      }
      if (fbReg.code === 'auth/weak-password') {
        const msg = 'Password is too weak. Please use at least 6 characters.';
        addToast(msg, 'error');
        return { success: false, message: msg };
      }
      const msg = fbReg.error || 'Could not create account. Please try again.';
      addToast(msg, 'error');
      return { success: false, message: msg };
    }

    const passwordHash = await hashPasswordPBKDF2(data.password);
    const newUser: User = {
      id: fbReg.user.uid,
      email: cleanEmail,
      fullName: cleanFullName,
      phone: cleanPhone,
      role: 'customer',
      approvalStatus: 'approved',
      isVerified: true,
      gender: 'male',
      createdAt: new Date().toISOString(),
      isBanned: false,
      address: data.address
        ? {
            ...data.address,
            fullName: sanitizeText(data.address.fullName || cleanFullName, 120),
            street: sanitizeText(data.address.street, 240),
            city: sanitizeText(data.address.city, 80),
            state: sanitizeText(data.address.state, 80),
            postalCode: sanitizeText(data.address.postalCode || '', 20),
            country: sanitizeText(data.address.country || 'Bangladesh', 80),
            phone: sanitizeText(data.address.phone || cleanPhone, 30),
          }
        : {
            fullName: cleanFullName,
            street: '',
            city: 'Dhaka',
            state: 'Dhaka',
            country: 'Bangladesh',
            phone: cleanPhone,
          },
    };

    const safeNewUser = stripSensitiveUserFields(newUser) as User;
    setUsers(prev => {
      const filtered = prev.filter(u => u.id !== safeNewUser.id && u.email.toLowerCase() !== cleanEmail);
      return [...filtered, safeNewUser];
    });

    // Save hashed password to Firestore (never plaintext) + phone lookup index
    await saveFirestoreCustomer({ ...newUser, passwordHash });
    await syncPhoneAuthLookup(newUser.id, cleanEmail, cleanPhone);

    setCurrentUserId(newUser.id);
    localStorage.setItem(STORAGE_KEY_CURRENT_USER_ID, newUser.id);
    setIsAuthModalOpen(false);

    addToast(`Welcome ${newUser.fullName}! Your customer account has been created successfully.`, 'success');
    return { success: true, message: 'Registration successful!', user: safeNewUser };
  };

  const logout = () => {
    signOut(auth).catch(() => {});
    setCurrentUserId(null);
    localStorage.removeItem(STORAGE_KEY_CURRENT_USER_ID);
    addToast('You have been logged out.', 'info');
    if (viewMode === 'dashboard' || viewMode === 'schema-docs') {
      setViewMode('store');
    }
  };

  // Approval System
  const approveUser = async (userId: string): Promise<boolean> => {
    if (!canManageUsers) {
      addToast('Only Admin can approve customer accounts.', 'error');
      return false;
    }

    let updatedUser: User | null = null;
    setUsers(prev => {
      const next = prev.map(u => {
        if (u.id === userId) {
          const updated: User = { ...u, approvalStatus: 'approved' };
          updatedUser = updated;
          return updated;
        }
        return u;
      });
      localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(next));
      return next;
    });

    if (updatedUser) {
      await saveFirestoreCustomer(updatedUser);
      await saveFirestoreUserProfile((updatedUser as User).id, {
        approvalStatus: 'approved',
      });
    }

    addToast(`Customer account for ${(updatedUser as any)?.fullName || 'user'} has been approved!`, 'success');
    return true;
  };

  const rejectUser = async (userId: string): Promise<boolean> => {
    if (!canManageUsers) {
      addToast('Only Admin can reject customer accounts.', 'error');
      return false;
    }

    let updatedUser: User | null = null;
    setUsers(prev => {
      const next = prev.map(u => {
        if (u.id === userId) {
          const updated: User = { ...u, approvalStatus: 'rejected' };
          updatedUser = updated;
          return updated;
        }
        return u;
      });
      localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(next));
      return next;
    });

    if (updatedUser) {
      await saveFirestoreCustomer(updatedUser);
      await saveFirestoreUserProfile((updatedUser as User).id, {
        approvalStatus: 'rejected',
      });
    }

    addToast(`Customer account for ${(updatedUser as any)?.fullName || 'user'} has been rejected.`, 'warning');
    return true;
  };

  // Security fix: Unauthenticated role switching & user impersonation backdoors disabled.
  const switchUserRole = (_targetRole: UserRole) => {
    addToast('Role impersonation is disabled for security. Sign in with the target account.', 'warning');
  };

  const setUserById = (_userId: string) => {
    addToast('Account impersonation is disabled for security. Sign in with the target account.', 'warning');
  };

  // User Management (Admin Only) - Persists to Cloud Database & LocalStorage
  const updateUserRole = async (userId: string, newRole: UserRole): Promise<boolean> => {
    if (!canManageUsers) {
      addToast('RBAC Error: Only Admins can modify user roles.', 'error');
      return false;
    }

    const updatedStatus = newRole !== 'customer' ? 'approved' : 'approved';
    let targetUser = users.find(u => u.id === userId) || null;
    const targetEmail = targetUser?.email ? targetUser.email.toLowerCase().trim() : '';

    setUsers(prev => {
      const next = prev.map(u => {
        const idMatches = u.id === userId;
        const emailMatches = Boolean(targetEmail && u.email && u.email.toLowerCase().trim() === targetEmail);
        if (idMatches || emailMatches) {
          const updated: User = { ...u, role: newRole, approvalStatus: updatedStatus };
          targetUser = updated;
          return updated;
        }
        return u;
      });
      localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(next));
      return next;
    });

    if (targetUser) {
      await saveFirestoreCustomer(targetUser);
      await saveFirestoreUserProfile((targetUser as User).id, {
        role: newRole,
        approvalStatus: updatedStatus,
      });
      if (targetEmail) {
        await updateFirestoreUserRoleByEmailAndId(userId, targetEmail, newRole, updatedStatus);
      }
    }

    addToast(`User role updated to ${newRole.toUpperCase()}! Back-office permissions and order processing are now live.`, 'success');
    return true;
  };

  // Customer Profile & Address Update
  const updateUserProfile = (updates: {
    fullName?: string;
    email?: string;
    phone?: string;
    password?: string;
    gender?: UserGender;
    address?: ShippingAddress;
  }): boolean => {
    if (!currentUser) {
      addToast('You must be signed in to update your profile.', 'error');
      return false;
    }

    let updatedUserProfile: User | null = null;

    setUsers(prev => {
      const next = prev.map(u => {
        if (u.id === currentUser.id) {
          const updated: User = stripSensitiveUserFields({
            ...u,
            ...(updates.fullName !== undefined && { fullName: sanitizeText(updates.fullName, 120) }),
            ...(updates.email !== undefined && { email: updates.email.trim().toLowerCase() }),
            ...(updates.phone !== undefined && { phone: sanitizeText(updates.phone, 30) }),
            ...(updates.gender !== undefined && { gender: updates.gender }),
            ...(updates.address !== undefined && { address: updates.address }),
          }) as User;
          updatedUserProfile = updated;
          return updated;
        }
        return u;
      });
      localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(next));
      return next;
    });

    // Persist full customer profile (never plaintext password) + sync phone lookup index
    if (updatedUserProfile) {
      const profileToSave = updatedUserProfile as User;
      if (updates.password && updates.password.trim().length >= 6) {
        hashPasswordPBKDF2(updates.password.trim())
          .then(passwordHash => saveFirestoreCustomer({ ...profileToSave, passwordHash }))
          .catch(() => saveFirestoreCustomer(profileToSave));
      } else {
        saveFirestoreCustomer(profileToSave);
      }
      if (profileToSave.phone && profileToSave.email) {
        syncPhoneAuthLookup(profileToSave.id, profileToSave.email, profileToSave.phone).catch(() => {});
      }
    }

    addToast('Profile & preferences updated and saved to Database!', 'success');
    return true;
  };

  const toggleUserBan = (userId: string): boolean => {
    if (!canManageUsers) {
      addToast('RBAC Error: Only Admins can ban/unban users.', 'error');
      return false;
    }
    setUsers(prev =>
      prev.map(u => {
        if (u.id === userId) {
          const updated = { ...u, isBanned: !u.isBanned };
          saveFirestoreCustomer(updated);
          return updated;
        }
        return u;
      })
    );
    addToast(`User status updated`, 'info');
    return true;
  };

  // Banner Management (Admin/Staff up to 10 banners)
  const addBanner = (bannerData: Omit<BannerSlide, 'id' | 'createdAt'>): boolean => {
    if (!isStaff) {
      addToast('Access Denied: Only Staff can add banners.', 'error');
      return false;
    }

    if (banners.length >= 10) {
      addToast('Maximum 10 banners limit reached. Delete or edit existing banners.', 'error');
      return false;
    }

    const newBanner: BannerSlide = {
      ...bannerData,
      id: `banner-${Date.now()}`,
      order: banners.length + 1,
      createdAt: new Date().toISOString(),
    };

    setBanners(prev => [...prev, newBanner]);
    addToast(`Banner "${newBanner.title}" created successfully (${banners.length + 1}/10)`, 'success');
    return true;
  };

  const updateBanner = (id: string, updates: Partial<BannerSlide>): boolean => {
    if (!isStaff) {
      addToast('Access Denied: Only Staff can edit banners.', 'error');
      return false;
    }

    setBanners(prev =>
      prev.map(b => (b.id === id ? { ...b, ...updates } : b))
    );
    addToast('Banner updated successfully', 'success');
    return true;
  };

  const deleteBanner = (id: string): boolean => {
    if (!isStaff) {
      addToast('Access Denied: Only Staff can delete banners.', 'error');
      return false;
    }

    if (banners.length <= 1) {
      addToast('At least 1 banner must remain active in the storefront.', 'warning');
      return false;
    }

    setBanners(prev => prev.filter(b => b.id !== id));
    addToast('Banner deleted successfully', 'info');
    return true;
  };

  const toggleBannerActive = (id: string): boolean => {
    if (!isStaff) {
      addToast('Access Denied: Only Staff can modify banners.', 'error');
      return false;
    }

    setBanners(prev =>
      prev.map(b => (b.id === id ? { ...b, isActive: !b.isActive } : b))
    );
    addToast('Banner status updated', 'info');
    return true;
  };

  const reorderBanners = (orderedIds: string[]): boolean => {
    if (!isStaff) return false;

    setBanners(prev => {
      const bannerMap = new Map(prev.map(b => [b.id, b]));
      const reordered: BannerSlide[] = [];
      orderedIds.forEach((id, index) => {
        const item = bannerMap.get(id);
        if (item) {
          reordered.push({ ...item, order: index + 1 });
        }
      });
      return reordered;
    });
    addToast('Banners reordered successfully', 'success');
    return true;
  };

  // Product CRUD (RBAC Protected & Cloud Database Sync)
  const addProduct = (productData: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>): boolean => {
    if (!canEditProduct) {
      addToast('Access Denied: You must be an Admin or Moderator to create products.', 'error');
      return false;
    }

    const newProduct: Product = {
      ...productData,
      id: `prod-${Date.now()}`,
      shortCode: isAlphanumericProductId(productData.shortCode) ? productData.shortCode!.trim() : generateShortCode(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      updatedBy: currentUser?.id || 'admin',
      rating: 0,
      reviewsCount: 0,
      reviews: [],
      soldCount: 0,
    };

    setProducts(prev => sortProductsWithPriorityAndShuffle([newProduct, ...prev]));
    // Save directly to Firestore database!
    saveFirestoreProduct(newProduct);

    addToast(`Product "${newProduct.title}" added to store & database!`, 'success');

    // Auto-post to Facebook Page if enabled
    if (facebookConfig.enabled && facebookConfig.autoPostOnAdd && facebookConfig.pageId && facebookConfig.accessToken) {
      postProductToFacebook(newProduct).catch((fbErr) => {
        console.warn('Auto Facebook post notice:', fbErr);
      });
    }

    return true;
  };

  const updateProduct = (id: string, updates: Partial<Product>): boolean => {
    if (!canEditProduct) {
      addToast('Access Denied: Only Staff can update products.', 'error');
      return false;
    }

    setProducts(prev => {
      const updatedList = prev.map(p => {
        if (p.id === id) {
          const updated = {
            ...p,
            ...updates,
            shortCode: updates.shortCode && isAlphanumericProductId(updates.shortCode)
              ? updates.shortCode.trim()
              : p.shortCode && isAlphanumericProductId(p.shortCode)
              ? p.shortCode.trim()
              : generateShortCode(),
            updatedAt: new Date().toISOString(),
            updatedBy: currentUser?.id || 'admin',
          };
          // Save directly to Firestore database!
          saveFirestoreProduct(updated);
          return updated;
        }
        return p;
      });
      return sortProductsWithPriorityAndShuffle(updatedList);
    });
    addToast('Product details updated and saved to database', 'success');
    return true;
  };

  const updateProductPriority = (id: string, priority: number | undefined): boolean => {
    if (!canEditProduct) {
      addToast('Access Denied: Only Staff can update product priority/rank.', 'error');
      return false;
    }

    const cleanPriority =
      typeof priority === 'number' && !isNaN(priority) && priority > 0
        ? Math.floor(priority)
        : undefined;

    setProducts(prev => {
      const updatedList = prev.map(p => {
        if (p.id === id) {
          const safeImages = (Array.isArray(p.images) && p.images.length > 0)
            ? p.images
            : ((p as any).imageUrl ? [(p as any).imageUrl] : ((p as any).image ? [(p as any).image] : []));
          const updated: Product = {
            ...p,
            images: safeImages.length > 0 ? safeImages : (p.images || []),
            priority: cleanPriority,
            updatedAt: new Date().toISOString(),
            updatedBy: currentUser?.id || 'admin',
          };
          saveFirestoreProduct(updated);
          return updated;
        }
        return p;
      });
      return sortProductsWithPriorityAndShuffle(updatedList);
    });

    addToast(
      cleanPriority ? `Priority rank set to #${cleanPriority}` : 'Priority rank cleared',
      'success'
    );
    return true;
  };

  const updateProductStock = (id: string, newStock: number): boolean => {
    if (!canEditProduct) {
      addToast('Access Denied: Cannot modify inventory levels.', 'error');
      return false;
    }
    const safeStock = Math.max(0, Math.floor(newStock));
    setProducts(prev =>
      prev.map(p => {
        if (p.id === id) {
          const updated = {
            ...p,
            stockQuantity: safeStock,
            updatedAt: new Date().toISOString(),
            updatedBy: currentUser?.id || 'admin',
          };
          saveFirestoreProduct(updated);
          return updated;
        }
        return p;
      })
    );
    addToast(`Stock level adjusted to ${safeStock} units in database`, 'info');
    return true;
  };

  const deleteProduct = (id: string): boolean => {
    if (!canDeleteProduct) {
      addToast('Access Denied: Only Admins can permanently delete products.', 'error');
      return false;
    }

    setProducts(prev => prev.filter(p => p.id !== id));
    setCart(prev => prev.filter(item => item.product.id !== id));
    // Remove from Firestore database
    deleteFirestoreProduct(id);
    addToast('Product permanently deleted from database & catalog', 'info');
    return true;
  };

  const toggleProductPublish = (id: string): boolean => {
    if (!canEditProduct) {
      addToast('Access Denied: Only Staff can change product visibility.', 'error');
      return false;
    }

    setProducts(prev =>
      prev.map(p => {
        if (p.id === id) {
          const nextState = !p.isPublished;
          const updated = { ...p, isPublished: nextState, updatedAt: new Date().toISOString() };
          saveFirestoreProduct(updated);
          addToast(`Product "${p.title}" ${nextState ? 'published to store & database' : 'hidden (draft)'}`, 'info');
          return updated;
        }
        return p;
      })
    );
    return true;
  };

  // Dynamic Product Review & Rating System
  const addProductReview = async (
    productId: string,
    reviewData: {
      rating: number;
      comment: string;
      reviewerName?: string;
      userGender?: UserGender;
    }
  ): Promise<boolean> => {
    if (!currentUser) {
      addToast('Please sign in or create an account to post a review.', 'warning');
      openLoginModal();
      return false;
    }

    const product = products.find(p => p.id === productId);
    if (!product) {
      addToast('Product not found in catalog.', 'error');
      return false;
    }

    if (!reviewData.comment.trim()) {
      addToast('Please write a review comment.', 'warning');
      return false;
    }

    const validRating = Math.max(1, Math.min(5, Math.round(reviewData.rating)));
    const nowIso = new Date().toISOString();
    const reviewerName = (reviewData.reviewerName || currentUser.fullName || 'Verified Customer').trim();
    const gender = reviewData.userGender || currentUser.gender || 'male';

    const newReview = {
      id: `rev-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      productId,
      userId: currentUser.id,
      userEmail: currentUser.email,
      userName: reviewerName,
      userGender: gender,
      rating: validRating,
      comment: reviewData.comment.trim(),
      createdAt: nowIso,
    };

    const existingReviews = product.reviews || [];
    const updatedReviews = [newReview, ...existingReviews];
    const totalScore = updatedReviews.reduce((sum, r) => sum + r.rating, 0);
    const calculatedRating = Number((totalScore / updatedReviews.length).toFixed(1));

    const updatedProduct: Product = {
      ...product,
      reviews: updatedReviews,
      rating: calculatedRating,
      reviewsCount: updatedReviews.length,
      updatedAt: nowIso,
    };

    setProducts(prev => {
      const next = prev.map(p => (p.id === productId ? updatedProduct : p));
      try {
        localStorage.setItem(STORAGE_KEY_PRODUCTS, JSON.stringify(next));
      } catch (err) {
        console.warn('LocalStorage save error:', err);
      }
      return next;
    });
    await saveFirestoreProduct(updatedProduct);

    addToast(`Thank you, ${reviewerName}! Your rating & review has been added.`, 'success');
    return true;
  };

  const updateProductReview = async (
    productId: string,
    reviewId: string,
    updates: { rating: number; comment: string }
  ): Promise<boolean> => {
    if (!currentUser) {
      addToast('Please sign in to update your review.', 'warning');
      openLoginModal();
      return false;
    }

    const product = products.find(p => p.id === productId);
    if (!product) {
      addToast('Product not found in catalog.', 'error');
      return false;
    }

    const existingReviews = product.reviews || [];
    const targetRev = existingReviews.find(r => r.id === reviewId);
    if (!targetRev) {
      addToast('Review not found.', 'error');
      return false;
    }

    const isOwner =
      targetRev.userId === currentUser.id ||
      (currentUser.email && targetRev.userEmail === currentUser.email) ||
      currentUser.role === 'admin';

    if (!isOwner) {
      addToast('Access Denied: You can only edit your own reviews.', 'error');
      return false;
    }

    const validRating = Math.max(1, Math.min(5, Math.round(updates.rating)));
    const nowIso = new Date().toISOString();

    const updatedReviews = existingReviews.map(r => {
      if (r.id === reviewId) {
        return {
          ...r,
          rating: validRating,
          comment: updates.comment.trim(),
          updatedAt: nowIso,
        };
      }
      return r;
    });

    const totalScore = updatedReviews.reduce((sum, r) => sum + r.rating, 0);
    const calculatedRating = Number((totalScore / updatedReviews.length).toFixed(1));

    const updatedProduct: Product = {
      ...product,
      reviews: updatedReviews,
      rating: calculatedRating,
      reviewsCount: updatedReviews.length,
      updatedAt: nowIso,
    };

    setProducts(prev => {
      const next = prev.map(p => (p.id === productId ? updatedProduct : p));
      try {
        localStorage.setItem(STORAGE_KEY_PRODUCTS, JSON.stringify(next));
      } catch (err) {
        console.warn('LocalStorage save error:', err);
      }
      return next;
    });
    await saveFirestoreProduct(updatedProduct);

    addToast('Your review has been updated successfully!', 'success');
    return true;
  };

  const deleteProductReview = async (productId: string, reviewId: string): Promise<boolean> => {
    if (!currentUser) {
      addToast('Please sign in to delete your review.', 'warning');
      openLoginModal();
      return false;
    }

    const product = products.find(p => p.id === productId);
    if (!product) {
      addToast('Product not found in catalog.', 'error');
      return false;
    }

    const existingReviews = product.reviews || [];
    const targetRev = existingReviews.find(r => r.id === reviewId);
    if (!targetRev) {
      addToast('Review not found.', 'error');
      return false;
    }

    const isOwner =
      targetRev.userId === currentUser.id ||
      (currentUser.email && targetRev.userEmail === currentUser.email) ||
      currentUser.role === 'admin';

    if (!isOwner) {
      addToast('Access Denied: You can only delete your own reviews.', 'error');
      return false;
    }

    const updatedReviews = existingReviews.filter(r => r.id !== reviewId);
    const totalScore = updatedReviews.reduce((sum, r) => sum + r.rating, 0);
    const calculatedRating =
      updatedReviews.length > 0 ? Number((totalScore / updatedReviews.length).toFixed(1)) : 0;

    const nowIso = new Date().toISOString();
    const updatedProduct: Product = {
      ...product,
      reviews: updatedReviews,
      rating: calculatedRating,
      reviewsCount: updatedReviews.length,
      updatedAt: nowIso,
    };

    setProducts(prev => {
      const next = prev.map(p => (p.id === productId ? updatedProduct : p));
      try {
        localStorage.setItem(STORAGE_KEY_PRODUCTS, JSON.stringify(next));
      } catch (err) {
        console.warn('LocalStorage save error:', err);
      }
      return next;
    });
    await saveFirestoreProduct(updatedProduct);

    addToast('Review deleted successfully.', 'info');
    return true;
  };

  const syncBusinessKoroProducts = async (
    apiKey?: string,
    targetCategoryId: string = categories[0]?.id || 'cat-audio',
    onProgress?: (synced: number, total: number) => void
  ): Promise<{ success: boolean; count: number; message: string }> => {
    if (!canEditProduct) {
      addToast('Access Denied: Only Staff and Admin can import products.', 'error');
      return { success: false, count: 0, message: 'Access Denied.' };
    }

    try {
      const res = await syncBusinessKoroProductsToFirestore(apiKey, targetCategoryId, onProgress);
      if (res.success && res.count > 0) {
        addToast(`Successfully synced ${res.count} products from BusinessKoro to Firestore!`, 'success');
      } else {
        addToast(res.message, res.success ? 'info' : 'error');
      }
      return { success: res.success, count: res.count, message: res.message };
    } catch (err: any) {
      const msg = err.message || 'Failed to sync products from BusinessKoro.';
      addToast(msg, 'error');
      return { success: false, count: 0, message: msg };
    }
  };

  // Category CRUD (Admin & Staff)
  const addCategory = (name: string, description?: string, sortOrder?: number): boolean => {
    if (!canManageCategories) {
      addToast('Access Denied: Only Admin and Staff can add categories.', 'error');
      return false;
    }

    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '');
    const cleanOrder = typeof sortOrder === 'number' && !isNaN(sortOrder) ? sortOrder : undefined;
    const newCategory: Category = {
      id: `cat-${slug}-${Date.now().toString(36)}`,
      name,
      slug,
      description,
      sortOrder: cleanOrder,
    };

    setCategories(prev => sortCategoriesByOrder([...prev, newCategory]));
    saveFirestoreCategory(newCategory);
    addToast(`Category "${name}" ${cleanOrder ? `(Rank #${cleanOrder}) ` : ''}saved to database`, 'success');
    return true;
  };

  const updateCategory = (id: string, updates: Partial<Category>): boolean => {
    if (!canManageCategories) {
      addToast('Access Denied: Only Admin and Staff can update categories.', 'error');
      return false;
    }

    let updatedCat: Category | null = null;
    setCategories(prev => {
      const next = prev.map(c => {
        if (c.id === id) {
          updatedCat = {
            ...c,
            ...updates,
            sortOrder: updates.sortOrder !== undefined
              ? (typeof updates.sortOrder === 'number' && !isNaN(updates.sortOrder) ? updates.sortOrder : undefined)
              : c.sortOrder,
          };
          return updatedCat;
        }
        return c;
      });
      return sortCategoriesByOrder(next);
    });

    if (updatedCat) {
      saveFirestoreCategory(updatedCat);
      addToast(`Category updated successfully`, 'success');
      return true;
    }
    return false;
  };

  const reorderCategories = (orderedIds: string[]): boolean => {
    if (!canManageCategories) {
      addToast('Access Denied: Only Admin and Staff can reorder categories.', 'error');
      return false;
    }

    setCategories(prev => {
      const map = new Map(prev.map(c => [c.id, c]));
      const reordered: Category[] = [];
      orderedIds.forEach((id, idx) => {
        const item = map.get(id);
        if (item) {
          const updated = { ...item, sortOrder: idx + 1 };
          reordered.push(updated);
          saveFirestoreCategory(updated);
          map.delete(id);
        }
      });
      map.forEach(item => reordered.push(item));
      return sortCategoriesByOrder(reordered);
    });

    addToast('Category order saved', 'success');
    return true;
  };

  const deleteCategory = (id: string): boolean => {
    if (!canManageCategories) {
      addToast('Access Denied: Only Admin and Staff can delete categories.', 'error');
      return false;
    }

    if (id === 'all') {
      addToast('Core System Department: "All Categories" cannot be deleted. You can reorder its priority sequence or edit its name.', 'warning');
      return false;
    }

    const hasProducts = products.some(p => p.categoryId === id);
    if (hasProducts) {
      addToast('Cannot delete category: products are assigned to it.', 'error');
      return false;
    }

    setCategories(prev => prev.filter(c => c.id !== id));
    deleteFirestoreCategory(id);
    addToast('Category deleted', 'info');
    return true;
  };

  // Cart operations
  const addToCart = (
    product: Product,
    quantity: number = 1,
    selectedColor?: string,
    selectedSize?: string
  ) => {
    const liveProduct = products.find(p => p.id === product.id) || product;

    // Determine default color (prefer first in-stock color) and size (prefer first in-stock size)
    const chosenColor = selectedColor || pickDefaultColorName(liveProduct);
    const chosenSize = selectedSize || pickDefaultSizeName(liveProduct);

    const effectiveStock = getEffectiveVariantStock(liveProduct, chosenColor, chosenSize);
    const effectivePrice = getEffectiveVariantPrice(liveProduct, chosenColor, chosenSize);
    const effectiveImage = getEffectiveVariantImage(liveProduct, chosenColor, chosenSize);

    if (effectiveStock <= 0) {
      const variantLabel = [chosenColor, chosenSize].filter(Boolean).join(' / ');
      addToast(
        `Sorry, "${liveProduct.title}"${variantLabel ? ` (${variantLabel})` : ''} is currently out of stock.`,
        'warning'
      );
      return;
    }

    const existingCartItem = cart.find(
      item =>
        item.product.id === liveProduct.id &&
        (item.selectedColor || '') === (chosenColor || '') &&
        (item.selectedSize || '') === (chosenSize || '')
    );

    const currentInCartQty = existingCartItem ? existingCartItem.quantity : 0;
    const availableToAdd = Math.max(0, effectiveStock - currentInCartQty);
    const addedQuantity = Math.min(Math.max(1, quantity), availableToAdd);

    if (addedQuantity > 0) {
      trackAddToCart({ ...liveProduct, price: effectivePrice }, addedQuantity);
    }

    setCart(prev => {
      const existingIndex = prev.findIndex(
        item =>
          item.product.id === liveProduct.id &&
          (item.selectedColor || '') === (chosenColor || '') &&
          (item.selectedSize || '') === (chosenSize || '')
      );

      if (existingIndex > -1) {
        const existing = prev[existingIndex];
        const nextQty = existing.quantity + quantity;
        if (nextQty > effectiveStock) {
          const variantLabel = [chosenColor, chosenSize].filter(Boolean).join(' / ');
          addToast(
            `Maximum available stock reached (${effectiveStock} units${variantLabel ? ` for ${variantLabel}` : ''})`,
            'warning'
          );
          return prev.map((item, idx) =>
            idx === existingIndex
              ? {
                  ...item,
                  product: liveProduct,
                  quantity: effectiveStock,
                  unitPrice: effectivePrice,
                  ...(effectiveImage ? { variantImage: effectiveImage } : {}),
                }
              : item
          );
        }
        addToast(`Updated ${liveProduct.title} quantity to ${nextQty}`, 'success');
        return prev.map((item, idx) =>
          idx === existingIndex
            ? {
                ...item,
                product: liveProduct,
                quantity: nextQty,
                unitPrice: effectivePrice,
                ...(effectiveImage ? { variantImage: effectiveImage } : {}),
              }
            : item
        );
      } else {
        const initialQty = Math.min(quantity, effectiveStock);
        const variantDesc = [chosenColor && `Color: ${chosenColor}`, chosenSize && `Size: ${chosenSize}`]
          .filter(Boolean)
          .join(', ');
        addToast(
          `Added "${liveProduct.title}"${variantDesc ? ` (${variantDesc})` : ''} to cart`,
          'success'
        );
        return [
          ...prev,
          {
            product: liveProduct,
            quantity: initialQty,
            unitPrice: effectivePrice,
            ...(effectiveImage ? { variantImage: effectiveImage } : {}),
            selectedColor: chosenColor,
            selectedSize: chosenSize,
          },
        ];
      }
    });
  };

  const updateCartQuantity = (
    productId: string,
    quantity: number,
    selectedColor?: string,
    selectedSize?: string
  ) => {
    if (quantity <= 0) {
      removeFromCart(productId, selectedColor, selectedSize);
      return;
    }

    const product = products.find(p => p.id === productId);
    if (!product) return;

    setCart(prev =>
      prev.map(item => {
        const match =
          item.product.id === productId &&
          (selectedColor === undefined || (item.selectedColor || '') === selectedColor) &&
          (selectedSize === undefined || (item.selectedSize || '') === selectedSize);
        if (!match) return item;
        const maxVariantStock = getEffectiveVariantStock(product, item.selectedColor, item.selectedSize);
        const safeQty = Math.min(quantity, maxVariantStock);
        const effectivePrice = getEffectiveVariantPrice(product, item.selectedColor, item.selectedSize);
        const effectiveImage = getEffectiveVariantImage(product, item.selectedColor, item.selectedSize);
        return {
          ...item,
          product,
          quantity: safeQty,
          unitPrice: effectivePrice,
          ...(effectiveImage ? { variantImage: effectiveImage } : {}),
        };
      })
    );
  };

  const removeFromCart = (
    productId: string,
    selectedColor?: string,
    selectedSize?: string
  ) => {
    setCart(prev =>
      prev.filter(item => {
        const match =
          item.product.id === productId &&
          (selectedColor === undefined || (item.selectedColor || '') === selectedColor) &&
          (selectedSize === undefined || (item.selectedSize || '') === selectedSize);
        return !match;
      })
    );
    addToast('Item removed from cart', 'info');
  };

  const clearCart = () => {
    setCart([]);
  };

  const cartTotalCount = useMemo(() => {
    return cart.reduce((acc, item) => acc + item.quantity, 0);
  }, [cart]);

  const cartSubtotal = useMemo(() => {
    return cart.reduce((acc, item) => acc + getCartItemUnitPrice(item) * item.quantity, 0);
  }, [cart]);

  // Helper for dynamic delivery charge by location
  const getDeliveryChargeForLocation = (district?: string, thana?: string): number => {
    return calculateShippingCharge(district, thana);
  };

  // Dynamic delivery charge based on active customer location
  // (80 TK inside Dhaka city, 130 TK sub-urban & outside Dhaka)
  const deliveryCharge = useMemo(() => {
    const dist = currentUser?.address?.district || currentUser?.address?.city;
    const thana = currentUser?.address?.thana || currentUser?.address?.state;
    return calculateShippingCharge(dist, thana);
  }, [currentUser]);

  const cartTax = 0;

  const cartTotal = useMemo(() => {
    if (cart.length === 0) return 0;
    return cartSubtotal + deliveryCharge;
  }, [cart, cartSubtotal, deliveryCharge]);

  // Order creation & Inventory Deduction
  const createOrder = async (
    shippingAddress: ShippingAddress,
    paymentMethod: PaymentMethod,
    optionalEmail?: string,
    paymentDetails?: {
      gateway?: 'bkash' | 'nagad' | 'rocket';
      senderNumber?: string;
      bkashNumber?: string;
      nagadNumber?: string;
      rocketNumber?: string;
      trxId?: string;
      advanceDiscount?: number;
    },
    customDiscount: number = 0
  ): Promise<Order | null> => {
    if (cart.length === 0) {
      addToast('Cannot checkout an empty cart.', 'warning');
      return null;
    }

    const nowIso = new Date().toISOString();
    const isGuestOrder = !currentUser;

    const requiresFullAdvance = cart.some(item => {
      const liveProd = products.find(p => p.id === item.product.id);
      return Boolean(liveProd?.requireFullPayment ?? item.product.requireFullPayment);
    });

    if (isGuestOrder && (!guestCheckoutEnabled || requiresFullAdvance)) {
      addToast(
        requiresFullAdvance
          ? 'One or more products in your cart require Full Advance Payment. Guest checkout is OFF for these items — please sign in or register to order.'
          : 'Guest checkout is currently turned OFF by admin. Please sign in or create an account to complete your order.',
        'warning'
      );
      openLoginModal();
      return null;
    }

    const cleanEmail = (optionalEmail || currentUser?.email || '').trim().toLowerCase();
    const customerId = currentUser ? currentUser.id : 'guest';
    const customerFullName = (shippingAddress.fullName || currentUser?.fullName || 'Guest Customer').trim();

    if (currentUser?.isBanned) {
      addToast('Account suspended: Cannot place orders.', 'error');
      return null;
    }

    // Validate inventory availability (supports per-color & per-size stock as well as shared product stock)
    for (const item of cart) {
      const product = products.find(p => p.id === item.product.id);
      const variantAvailable = product
        ? getEffectiveVariantStock(product, item.selectedColor, item.selectedSize)
        : 0;
      if (!product || variantAvailable < item.quantity) {
        const variantLabel = [item.selectedColor, item.selectedSize].filter(Boolean).join(' / ');
        addToast(
          `Insufficient stock for "${item.product.title}"${variantLabel ? ` (${variantLabel})` : ''}. Available: ${variantAvailable}`,
          'error'
        );
        return null;
      }
    }

    // Calculate dynamic shipping fee for this order's exact location
    const orderDeliveryCharge = calculateShippingCharge(
      shippingAddress.district || shippingAddress.city,
      shippingAddress.thana || shippingAddress.state
    );

    // If customer pays full in advance (via bKash, Nagad, or Rocket), apply instant 50 TK discount
    const isAdvancePayment =
      paymentMethod === 'advance' ||
      paymentMethod === 'bkash' ||
      paymentMethod === 'nagad' ||
      paymentMethod === 'rocket' ||
      (paymentDetails?.advanceDiscount !== undefined && paymentDetails.advanceDiscount > 0);

    if (requiresFullAdvance) {
      const hasPaidAdvanceDetails =
        isAdvancePayment &&
        paymentMethod !== 'cod' &&
        Boolean(paymentDetails?.senderNumber?.trim()) &&
        Boolean(paymentDetails?.trxId?.trim());
      if (!hasPaidAdvanceDetails) {
        addToast(
          'Cash on Delivery is unavailable. Full advance payment (with Sender Number & TrxID) is mandatory for one or more products in your cart.',
          'error'
        );
        return null;
      }
    }

    const advanceDiscount = isAdvancePayment ? 50 : (customDiscount || 0);
    const orderTotalAmount = Math.max(0, cartSubtotal + orderDeliveryCharge - advanceDiscount);

    const orderId = `ORD-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;

    const sanitizedPaymentDetails = paymentDetails
      ? {
          ...(paymentDetails.gateway ? { gateway: paymentDetails.gateway } : {}),
          ...(paymentDetails.senderNumber ? { senderNumber: paymentDetails.senderNumber } : {}),
          ...(paymentDetails.bkashNumber ? { bkashNumber: paymentDetails.bkashNumber } : {}),
          ...(paymentDetails.nagadNumber ? { nagadNumber: paymentDetails.nagadNumber } : {}),
          ...(paymentDetails.rocketNumber ? { rocketNumber: paymentDetails.rocketNumber } : {}),
          ...(paymentDetails.trxId ? { trxId: paymentDetails.trxId } : {}),
          advanceDiscount,
        }
      : undefined;

    const newOrder: Order = {
      id: orderId,
      userId: customerId,
      userEmail: cleanEmail,
      isGuest: isGuestOrder,
      status: 'pending' as OrderStatus,
      totalAmount: orderTotalAmount,
      subtotalAmount: cartSubtotal,
      deliveryCharge: orderDeliveryCharge,
      discountAmount: advanceDiscount,
      shippingAddress,
      paymentMethod,
      ...(sanitizedPaymentDetails ? { paymentDetails: sanitizedPaymentDetails } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
      items: cart.map(item => {
        const liveProd = products.find(p => p.id === item.product.id) || item.product;
        const effectiveUnitPrice = getEffectiveVariantPrice(liveProd, item.selectedColor, item.selectedSize);
        const effectiveImage =
          getEffectiveVariantImage(liveProd, item.selectedColor, item.selectedSize) ||
          item.variantImage ||
          item.product.images[0] ||
          '';
        return {
          id: `item-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
          orderId,
          productId: item.product.id,
          quantity: item.quantity,
          unitPrice: effectiveUnitPrice,
          productTitle: item.product.title,
          productImage: effectiveImage,
          ...(item.product.sku ? { sku: item.product.sku } : {}),
          ...(item.selectedColor ? { selectedColor: item.selectedColor } : {}),
          ...(item.selectedSize ? { selectedSize: item.selectedSize } : {}),
        };
      }),
    };

    // Deduct stock locally (per-color, per-size + total) and in Firestore database, and increment soldCount
    const updatedProductsList = products.map(p => {
      const orderedItemsForProd = cart.filter(ci => ci.product.id === p.id);
      const orderedQty = orderedItemsForProd.reduce((sum, ci) => sum + ci.quantity, 0);

      if (orderedQty > 0) {
        const normalizedColors = normalizeProductColors(p.colors);
        let hasPerColorStockUpdate = false;
        const updatedColors = normalizedColors.map(col => {
          const colorQty = orderedItemsForProd
            .filter(
              ci => ci.selectedColor && ci.selectedColor.toLowerCase() === col.name.toLowerCase()
            )
            .reduce((sum, ci) => sum + ci.quantity, 0);
          if (colorQty > 0 && col.stockQuantity !== undefined) {
            hasPerColorStockUpdate = true;
            return {
              ...col,
              stockQuantity: Math.max(0, col.stockQuantity - colorQty),
            };
          }
          return col;
        });

        const normalizedSizes = normalizeProductSizes(p.sizes);
        let hasPerSizeStockUpdate = false;
        const updatedSizes = normalizedSizes.map(sz => {
          const sizeQty = orderedItemsForProd
            .filter(
              ci => ci.selectedSize && ci.selectedSize.toLowerCase() === sz.name.toLowerCase()
            )
            .reduce((sum, ci) => sum + ci.quantity, 0);
          if (sizeQty > 0 && sz.stockQuantity !== undefined) {
            hasPerSizeStockUpdate = true;
            return {
              ...sz,
              stockQuantity: Math.max(0, sz.stockQuantity - sizeQty),
            };
          }
          return sz;
        });

        const totalFromColors = computeTotalStockFromColors(updatedColors);
        const totalFromSizes = computeTotalStockFromSizes(updatedSizes);
        const nextStockQuantity =
          hasPerColorStockUpdate && totalFromColors !== null
            ? totalFromColors
            : hasPerSizeStockUpdate && totalFromSizes !== null
            ? totalFromSizes
            : Math.max(0, p.stockQuantity - orderedQty);

        const updatedProd = {
          ...p,
          ...(updatedColors.length > 0 ? { colors: updatedColors } : {}),
          ...(updatedSizes.length > 0 ? { sizes: updatedSizes } : {}),
          stockQuantity: nextStockQuantity,
          soldCount: (p.soldCount || 0) + orderedQty,
          updatedAt: new Date().toISOString(),
        };
        // Persist stock update in Firestore
        saveFirestoreProduct(updatedProd);
        return updatedProd;
      }
      return p;
    });

    // Track locally until Firestore snapshot echoes it back so pending orders are never dropped
    pendingLocalOrdersRef.current.set(newOrder.id, newOrder);
    ordersStatusRef.current.set(newOrder.id, newOrder.status);

    setProducts(updatedProductsList);
    setOrders(prev => [newOrder, ...prev.filter(o => o.id !== newOrder.id)]);
    setCart([]);

    // Save order directly to Firestore database!
    const savedToDb = await saveFirestoreOrder(newOrder);
    if (savedToDb) {
      trackPurchase({
        value: orderTotalAmount,
        contentIds: newOrder.items.map(item => item.productId),
        orderId: newOrder.id,
      });
    } else {
      console.warn(`Order #${orderId} kept in local pending queue after Firestore write issue.`);
    }

    // Notify Admin/Staff in real-time (Strictly targeted to staff, not customer account)
    addNotification({
      targetRole: 'staff',
      type: 'order_placed',
      title: isGuestOrder ? 'New Guest Order Received' : 'New Customer Order Received',
      message: `Order #${orderId} was placed by ${customerFullName}${cleanEmail ? ` (${cleanEmail})` : ''} for ${formatBDT(orderTotalAmount)} (${cart.length} items).`,
      orderId,
    });

    // Send Telegram Order Notification to Admin / Group if configured
    try {
      let tgConfig = telegramConfig;
      if (!tgConfig.botToken || !tgConfig.chatId) {
        const remoteTg = await fetchFirestoreTelegramConfig();
        if (remoteTg && remoteTg.botToken) {
          tgConfig = remoteTg;
        } else {
          tgConfig = getStoredTelegramConfig();
        }
      }

      if (tgConfig.enabled && tgConfig.botToken && tgConfig.chatId) {
        const tgMsg = formatOrderForTelegram(newOrder, 'XEEROO Store');
        sendTelegramMessage(tgConfig.botToken, tgConfig.chatId, tgMsg).then(res => {
          if (!res.success) {
            console.warn('Telegram order alert notice:', res.message);
          }
        });
      }
    } catch (tgErr) {
      console.warn('Telegram order alert dispatch exception:', tgErr);
    }

    addToast(`Order #${orderId} placed successfully and saved to database!`, 'success');
    return newOrder;
  };

  const updateTelegramConfig = async (newConfig: TelegramConfig): Promise<boolean> => {
    setTelegramConfig(newConfig);
    saveStoredTelegramConfig(newConfig);
    const ok = await saveFirestoreTelegramConfig(newConfig);
    return ok;
  };

  const updateFacebookConfig = async (newConfig: FacebookConfig): Promise<boolean> => {
    setFacebookConfig(newConfig);
    saveStoredFacebookConfig(newConfig);
    const ok = await saveFirestoreFacebookConfig(newConfig);
    return ok;
  };

  const toggleGuestCheckout = async (explicitEnabled?: boolean): Promise<boolean> => {
    if (currentUser?.role !== 'admin') {
      addToast('Admin Access Required: Only Master Admins can toggle Guest Checkout.', 'error');
      return false;
    }

    const nextValue = explicitEnabled !== undefined ? Boolean(explicitEnabled) : !guestCheckoutEnabled;
    setGuestCheckoutEnabled(nextValue);
    try {
      localStorage.setItem(STORAGE_KEY_GUEST_CHECKOUT, String(nextValue));
    } catch {
      // ignore
    }

    const ok = await saveFirestoreCheckoutSettings(
      nextValue,
      currentUser.email || currentUser.fullName || 'admin'
    );

    addToast(
      nextValue
        ? 'Guest Checkout is now ON — customers can place COD orders without signing in.'
        : 'Guest Checkout is now OFF — customers must sign in or register before checkout.',
      nextValue ? 'success' : 'info'
    );

    return ok;
  };

  const postProductToFacebook = async (
    productOrId: string | Product,
    customCaption?: string,
    explicitProductUrl?: string
  ): Promise<{ success: boolean; message: string; postUrl?: string; postId?: string }> => {
    let targetProduct: Product | undefined;
    if (typeof productOrId === 'string') {
      targetProduct = products.find(p => p.id === productOrId);
    } else {
      targetProduct = productOrId;
    }

    if (!targetProduct) {
      addToast('প্রোডাক্ট খুঁজে পাওয়া যায়নি।', 'error');
      return { success: false, message: 'প্রোডাক্ট খুঁজে পাওয়া যায়নি।' };
    }

    let currentFb = facebookConfig;
    if (!currentFb.pageId || !currentFb.accessToken) {
      const remoteFb = await fetchFirestoreFacebookConfig();
      if (remoteFb && remoteFb.pageId && remoteFb.accessToken) {
        currentFb = remoteFb;
      }
    }

    if (!currentFb.pageId || !currentFb.accessToken) {
      addToast('Facebook Page ID বা Access Token কনফিগার করা নেই। সেটিংস চেক করুন।', 'warning');
      return { success: false, message: 'Facebook credentials missing' };
    }

    try {
      addToast(`ফেসবুক পেজে "${targetProduct.title}" পোস্ট করা হচ্ছে...`, 'info');
      const storeOrigin = currentFb.websiteUrl || (typeof window !== 'undefined' ? window.location.origin : 'https://xeeroo.com');
      const res = await publishProductToFacebook(targetProduct, currentFb, storeOrigin, customCaption, explicitProductUrl);

      if (res.success) {
        addToast(`✅ ফেসবুক পেজ "${currentFb.pageName || 'X E E R O O'}" এ পোস্ট সম্পন্ন হয়েছে!`, 'success');
        // Update product state and Firestore with Facebook post info
        const updates: Partial<Product> = {
          facebookPostId: res.postId,
          facebookPostUrl: res.postUrl,
          facebookPostedAt: new Date().toISOString(),
        };
        updateProduct(targetProduct.id, updates);
        return {
          success: true,
          message: res.message,
          postUrl: res.postUrl,
          postId: res.postId,
        };
      } else {
        addToast(res.message || 'ফেসবুকে পোস্ট ব্যর্থ হয়েছে।', 'error');
        return { success: false, message: res.message };
      }
    } catch (err: unknown) {
      const error = err as { message?: string };
      const msg = error.message || 'ফেসবুক পোস্ট করার সময় অপ্রত্যাশিত ত্রুটি ঘটেছে।';
      addToast(msg, 'error');
      return { success: false, message: msg };
    }
  };

  // Refs for distributed website in-stock Facebook auto-posting (zero polling reads)
  const productsRef = useRef<Product[]>(products);
  const facebookConfigRef = useRef<FacebookConfig>(facebookConfig);
  const isAutoPostingRef = useRef<boolean>(false);

  useEffect(() => {
    productsRef.current = products;
  }, [products]);

  useEffect(() => {
    facebookConfigRef.current = facebookConfig;
  }, [facebookConfig]);

  const runNextInStockFacebookAutoPost = async (
    manualTrigger: boolean = false
  ): Promise<{ success: boolean; message: string; productTitle?: string; postUrl?: string }> => {
    if (isAutoPostingRef.current) {
      return { success: false, message: 'একটি অটো-পোস্ট প্রসেস ইতিমধ্যে চলছে।' };
    }

    const activeCfg = facebookConfigRef.current;
    const activeProducts = productsRef.current;

    if (!activeCfg.enabled || !activeCfg.pageId || !activeCfg.accessToken) {
      if (manualTrigger) {
        addToast('Facebook Auto-Post সক্রিয় নেই অথবা Page ID/Token অনুপস্থিত।', 'warning');
      }
      return { success: false, message: 'Facebook Auto-Post disabled or credentials missing' };
    }

    if (!manualTrigger && activeCfg.autoPostInStock === false) {
      return { success: false, message: 'In-stock auto-post disabled' };
    }

    const candidate = pickNextEligibleInStockProduct(activeProducts, activeCfg, Date.now());
    if (!candidate) {
      if (manualTrigger) {
        addToast('কিউ-তে পোস্ট করার মতো কোনো স্টক প্রোডাক্ট বাকি নেই।', 'info');
      }
      return { success: false, message: 'কোনো যোগ্য ইন-স্টক প্রোডাক্ট পাওয়া যায়নি।' };
    }

    // Fast in-memory interval & lock check before starting a Firestore transaction
    if (!manualTrigger) {
      const nowMs = Date.now();
      const intervalMin =
        typeof activeCfg.autoPostIntervalMinutes === 'number' &&
        activeCfg.autoPostIntervalMinutes >= 5
          ? activeCfg.autoPostIntervalMinutes
          : 60;
      const lastRunMs = activeCfg.lastAutoRunAt ? new Date(activeCfg.lastAutoRunAt).getTime() : 0;
      const lockUntilMs = activeCfg.autoPostLockUntil
        ? new Date(activeCfg.autoPostLockUntil).getTime()
        : 0;

      if (lockUntilMs > nowMs) {
        return { success: false, message: 'Auto-post lock active' };
      }
      if (lastRunMs > 0 && nowMs - lastRunMs < intervalMin * 60 * 1000) {
        return { success: false, message: 'Cooldown active' };
      }
    }

    isAutoPostingRef.current = true;
    try {
      // Atomic Firestore transaction ensures only ONE visitor/tab/server worker posts per interval
      const claim = await claimFacebookAutoPostSlot(manualTrigger);
      if (!claim.acquired || !claim.config) {
        return { success: false, message: 'অন্য একটি সেশন বা সার্ভার ইতিমধ্যে পোস্ট প্রসেস করছে।' };
      }

      // Re-pick using authoritative claimed config
      const targetProduct =
        pickNextEligibleInStockProduct(productsRef.current, claim.config, Date.now()) || candidate;

      const storeOrigin =
        claim.config.websiteUrl ||
        (typeof window !== 'undefined' ? window.location.origin : 'https://xeeroo.com');
      const res = await publishProductToFacebook(targetProduct, claim.config, storeOrigin);

      await completeFacebookAutoPostSlot(targetProduct.id, targetProduct.title, res.success, {
        postId: res.postId,
        postUrl: res.postUrl,
      });

      if (res.success) {
        const nowIso = new Date().toISOString();
        setProducts(prev =>
          prev.map(p =>
            p.id === targetProduct.id
              ? {
                  ...p,
                  facebookPostId: res.postId,
                  facebookPostUrl: res.postUrl,
                  facebookPostedAt: nowIso,
                }
              : p
          )
        );
        setFacebookConfig(prev => ({
          ...prev,
          lastAutoRunAt: nowIso,
          autoPostLockUntil: '',
          lastAutoPostedProductId: targetProduct.id,
          lastAutoPostedProductTitle: targetProduct.title,
        }));

        if (manualTrigger || currentUserRef.current?.role === 'admin') {
          addToast(
            `✅ "${targetProduct.title}" স্বয়ংক্রিয়ভাবে ফেসবুক পেজে পোস্ট হয়েছে!`,
            'success'
          );
        }

        return {
          success: true,
          message: `"${targetProduct.title}" ফেসবুক পেজে পোস্ট সম্পন্ন হয়েছে!`,
          productTitle: targetProduct.title,
          postUrl: res.postUrl,
        };
      } else {
        if (manualTrigger) {
          addToast(res.message || 'ফেসবুক অটো-পোস্ট ব্যর্থ হয়েছে।', 'error');
        }
        return { success: false, message: res.message };
      }
    } catch (err: unknown) {
      const error = err as { message?: string };
      return {
        success: false,
        message: error.message || 'অটো-পোস্ট করার সময় ত্রুটি ঘটেছে।',
      };
    } finally {
      isAutoPostingRef.current = false;
    }
  };

  // Automatic website-driven in-stock Facebook posting (zero manual admin action required)
  useEffect(() => {
    if (!dbStatus.isConnected || isProductsLoading) return;
    if (!facebookConfig.enabled || facebookConfig.autoPostInStock === false) return;
    if (!facebookConfig.pageId || !facebookConfig.accessToken) return;

    const initialTimer = setTimeout(() => {
      runNextInStockFacebookAutoPost(false).catch(() => {
        // silent background runner
      });
    }, 5500);

    const intervalTimer = setInterval(() => {
      runNextInStockFacebookAutoPost(false).catch(() => {
        // silent background runner
      });
    }, 60 * 1000);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(intervalTimer);
    };
  }, [
    dbStatus.isConnected,
    isProductsLoading,
    facebookConfig.enabled,
    facebookConfig.autoPostInStock,
    facebookConfig.pageId,
    facebookConfig.accessToken,
  ]);

  // Retroactively assign/generate 15 to 20-digit alphanumeric IDs for all products
  const migrateProductsToAlphanumericIds = async (): Promise<{
    success: boolean;
    message: string;
    totalChecked: number;
    migratedCount: number;
  }> => {
    try {
      addToast('Checking & migrating product URLs to 15-20 digit alphanumeric IDs...', 'info');
      const res = await migrateFirestoreProductsToAlphanumericIds();
      // Update local state with fresh products
      const freshProducts = await fetchFirestoreProducts();
      if (freshProducts.length > 0) {
        setProducts(freshProducts);
      }
      addToast(`Alphanumeric ID migration complete! Checked ${res.totalChecked}, updated ${res.migratedCount} products.`, 'success');
      return {
        success: true,
        message: `Successfully migrated ${res.migratedCount} products.`,
        totalChecked: res.totalChecked,
        migratedCount: res.migratedCount,
      };
    } catch (err: any) {
      addToast(`Migration failed: ${err.message}`, 'error');
      return {
        success: false,
        message: err.message || 'Migration failed',
        totalChecked: 0,
        migratedCount: 0,
      };
    }
  };

  const updateOrderStatus = async (orderId: string, status: OrderStatus): Promise<boolean> => {
    if (!canUpdateOrderStatus) {
      addToast('Access Denied: Only Staff can update order status.', 'error');
      return false;
    }

    let targetOrder = orders.find(o => o.id === orderId);

    // If order was not found in local memory, fetch directly from Firestore
    if (!targetOrder) {
      try {
        const orderSnap = await getDoc(doc(db, 'orders', orderId));
        if (orderSnap.exists()) {
          targetOrder = orderSnap.data() as Order;
        }
      } catch (err) {
        console.warn('Error fetching order from Firestore:', err);
      }
    }

    if (!targetOrder) {
      addToast(`Order #${orderId} not found in database.`, 'error');
      return false;
    }

    const updatedOrder: Order = {
      ...targetOrder,
      status,
      updatedAt: new Date().toISOString(),
    };

    // 1. Save updated order in Firestore
    await saveFirestoreOrder(updatedOrder);

    // 2. Update local state
    setOrders(prev => prev.map(o => (o.id === orderId ? updatedOrder : o)));

    // 3. Resolve target customer ID, email, and phone strictly for customer notification
    let customerId = (targetOrder.userId || (targetOrder as any).customerId || '').trim();
    let customerEmail = (targetOrder.userEmail || '').trim();
    let customerPhone = (targetOrder.shippingAddress?.phone || '').replace(/[^0-9]/g, '');

    if (!customerId && customerEmail) {
      const match = users.find(u => u.email.toLowerCase() === customerEmail.toLowerCase());
      if (match) customerId = match.id;
    }
    if (!customerId && customerPhone) {
      const match = users.find(u => (u.phone || '').replace(/[^0-9]/g, '') === customerPhone);
      if (match) customerId = match.id;
    }

    const targetCustomerId = customerId || targetOrder.userId || (targetOrder as any).customerId || undefined;

    // 4. Create and trigger real-time notification document for customer in Firestore
    // STRICT RULE: Status update notifications (Processing, Shipped, Delivered) MUST be sent ONLY to the target customer's ID!
    const notifId = `notif-status-${orderId}-${Date.now()}`;
    await addNotification({
      id: notifId,
      userId: targetCustomerId,
      customerId: targetCustomerId,
      userEmail: customerEmail || undefined,
      phone: customerPhone || undefined,
      targetRole: 'customer',
      type: 'order_status',
      title: `Order #${orderId} Status: ${status.toUpperCase()}`,
      message: `Your order #${orderId} status has been updated to "${status.toUpperCase()}".`,
      orderId,
      orderStatus: status,
    });

    // Auto-trigger: Send a "Review Request" notification when status is 'delivered' strictly to the customer
    if (status === 'delivered' && targetOrder.items && targetOrder.items.length > 0) {
      for (const item of targetOrder.items) {
        const revNotifId = `notif-rev-${orderId}-${item.productId}-${Date.now()}`;
        await addNotification({
          id: revNotifId,
          userId: targetCustomerId,
          customerId: targetCustomerId,
          userEmail: customerEmail || undefined,
          phone: customerPhone || undefined,
          targetRole: 'customer',
          type: 'review_request',
          orderId,
          productId: item.productId,
          productTitle: item.productTitle,
          title: `Review Request: ${item.productTitle}`,
          message: `Your order #${orderId} has been delivered! How was your experience with ${item.productTitle}? Tap to leave a rating & review.`,
        });
      }
    }

    addToast(`Order #${orderId} marked as ${status.toUpperCase()}`, 'success');
    return true;
  };

  const refreshOrdersFromFirestore = async (): Promise<Order[]> => {
    try {
      const liveOrders = await fetchFirestoreOrders();
      if (liveOrders.length > 0) {
        setOrders(liveOrders);
        localStorage.setItem(STORAGE_KEY_ORDERS, JSON.stringify(liveOrders));
      }
      return liveOrders;
    } catch (err) {
      console.warn('Error refreshing orders from Firestore:', err);
      return orders;
    }
  };

  // Notification helper methods (Real-time Firestore)
  const addNotification = async (
    data: Omit<AppNotification, 'id' | 'createdAt' | 'isRead'> & { id?: string; createdAt?: string; isRead?: boolean }
  ): Promise<boolean> => {
    const newNotification: AppNotification = {
      ...data,
      id: data.id || `notif-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      isRead: data.isRead ?? false,
      createdAt: data.createdAt || new Date().toISOString(),
    };

    const isStaff = currentUser?.role === 'admin' || currentUser?.role === 'moderator';
    const isCustomerNotification =
      data.targetRole === 'customer' ||
      data.type === 'order_status' ||
      data.type === 'review_request' ||
      Boolean(data.customerId) ||
      (Boolean(data.userId) && data.userId !== currentUser?.id);

    // If staff is triggering a customer status update or customer notification,
    // NEVER put it into the staff member's local state or localStorage!
    // It is exclusively for the target customer to receive via Firestore.
    if (!isStaff || !isCustomerNotification) {
      setNotifications(prev => {
        const next = [newNotification, ...prev.filter(n => n.id !== newNotification.id)];
        try {
          localStorage.setItem(STORAGE_KEY_NOTIFICATIONS, JSON.stringify(next));
        } catch (e) {
          console.warn('LocalStorage error:', e);
        }
        return next;
      });
    }

    await saveFirestoreNotification(newNotification);
    return true;
  };

  const markNotificationAsRead = async (notificationId: string) => {
    setNotifications(prev => {
      const next = prev.map(n => (n.id === notificationId ? { ...n, isRead: true } : n));
      try {
        localStorage.setItem(STORAGE_KEY_NOTIFICATIONS, JSON.stringify(next));
      } catch (e) {
        console.warn('LocalStorage error:', e);
      }
      return next;
    });
    await updateFirestoreNotification(notificationId, { isRead: true });
  };

  const markAllNotificationsAsRead = async () => {
    const unreadIds = visibleNotifications.filter(n => !n.isRead).map(n => n.id);
    if (unreadIds.length === 0) return;
    setNotifications(prev => {
      const next = prev.map(n => (unreadIds.includes(n.id) ? { ...n, isRead: true } : n));
      try {
        localStorage.setItem(STORAGE_KEY_NOTIFICATIONS, JSON.stringify(next));
      } catch (e) {
        console.warn('LocalStorage error:', e);
      }
      return next;
    });
    await Promise.all(unreadIds.map(id => updateFirestoreNotification(id, { isRead: true })));
    addToast('All notifications marked as read', 'info');
  };

  const deleteNotification = async (notificationId: string) => {
    setNotifications(prev => {
      const next = prev.filter(n => n.id !== notificationId);
      try {
        localStorage.setItem(STORAGE_KEY_NOTIFICATIONS, JSON.stringify(next));
      } catch (e) {
        console.warn('LocalStorage error:', e);
      }
      return next;
    });
    await deleteFirestoreNotification(notificationId);
  };

  const clearAllNotifications = async () => {
    const idsToClear = visibleNotifications.map(n => n.id);
    setNotifications(prev => {
      const next = prev.filter(n => !idsToClear.includes(n.id));
      try {
        localStorage.setItem(STORAGE_KEY_NOTIFICATIONS, JSON.stringify(next));
      } catch (e) {
        console.warn('LocalStorage error:', e);
      }
      return next;
    });
    await Promise.all(idsToClear.map(id => deleteFirestoreNotification(id)));
    addToast('All notifications cleared', 'info');
  };

  // User-specific orders
  const userOrders = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.role === 'customer') {
      const currentId = (currentUser.id || '').trim();
      const currentEmail = (currentUser.email || '').toLowerCase().trim();
      const currentPhone = (currentUser.phone || '').replace(/[^0-9]/g, '');

      return orders.filter(o => {
        const orderUserId = (o.userId || (o as any).customerId || '').trim();
        const orderEmail = (o.userEmail || '').toLowerCase().trim();
        const orderPhone = (o.shippingAddress?.phone || '').replace(/[^0-9]/g, '');

        return (
          (orderUserId && (orderUserId === currentId || currentId.includes(orderUserId) || orderUserId.includes(currentId))) ||
          (currentEmail && orderEmail && orderEmail === currentEmail) ||
          (currentPhone && orderPhone && orderPhone === currentPhone)
        );
      });
    }
    return orders;
  }, [orders, currentUser]);

  const userOrderIds = useMemo(() => {
    return new Set(userOrders.map(o => o.id));
  }, [userOrders]);

  const visibleNotifications = useMemo(() => {
    if (!currentUser) {
      return notifications.filter(n => n.targetRole === 'all' && !n.orderId && !n.userId);
    }
    const isStaff = currentUser.role === 'admin' || currentUser.role === 'moderator';
    const currentId = (currentUser.id || '').trim();
    const currentEmail = (currentUser.email || '').toLowerCase().trim();
    const currentPhone = (currentUser.phone || '').replace(/[^0-9]/g, '');

    return notifications.filter(n => {
      const notifUserId = (n.userId || n.customerId || '').trim();
      const notifEmail = (n.userEmail || '').toLowerCase().trim();
      const notifPhone = (n.phone || '').replace(/[^0-9]/g, '');

      if (isStaff) {
        // CRITICAL BUG FIX: Staff/Admin accounts MUST NEVER receive or see customer order status updates
        // (Processing, Shipped, Delivered) or customer review requests!
        // These are strictly meant for the specific customer who placed the order.
        if (n.type === 'order_status' || n.type === 'review_request' || n.targetRole === 'customer') {
          return false;
        }

        return (
          n.targetRole === 'staff' ||
          n.type === 'order_placed' ||
          (n.targetRole === 'all' && !n.orderId && !n.userId)
        );
      }

      // Customer view:
      // STRICT RULE: Customer accounts MUST NEVER receive or see 'order_placed' notifications or staff-targeted notifications!
      if (n.targetRole === 'staff' || n.type === 'order_placed') {
        return false;
      }

      // Check if this notification is strictly meant for this customer:
      const isForThisCustomer =
        (notifUserId && (
          notifUserId === currentId ||
          currentId.includes(notifUserId) ||
          notifUserId.includes(currentId) ||
          (currentPhone && notifUserId === currentPhone)
        )) ||
        (currentEmail && notifEmail && notifEmail === currentEmail) ||
        (currentPhone && notifPhone && notifPhone === currentPhone) ||
        (Boolean(n.orderId) && userOrderIds.has(n.orderId!) && n.type === 'order_status');

      // Customers only receive order status updates (e.g. Processing, Shipped, Delivered) and review requests
      if (n.type === 'order_status' || n.type === 'review_request') {
        return isForThisCustomer;
      }

      if (n.targetRole === 'customer') {
        return isForThisCustomer;
      }

      // Only generic public broadcast notifications (without customer or order targeting)
      return n.targetRole === 'all' && !n.userId && !n.customerId && !n.orderId;
    });
  }, [notifications, currentUser, userOrderIds]);

  const unreadNotificationsCount = useMemo(() => {
    return visibleNotifications.filter(n => !n.isRead).length;
  }, [visibleNotifications]);

  // Reset to original mock data
  const resetDemoData = () => {
    setProducts(sortProductsWithPriorityAndShuffle(INITIAL_PRODUCTS));
    setCategories(INITIAL_CATEGORIES);
    setOrders(INITIAL_ORDERS);
    setUsers(INITIAL_USERS);
    setBanners(INITIAL_BANNERS);
    setCart([]);
    setCurrentUserId(null);
    addToast('All demo inventory, banners, and orders reset.', 'info');
  };

  const value: StoreContextType = {
    // Telegram Bot Settings
    telegramConfig,
    updateTelegramConfig,

    // Facebook Auto-Post Settings & Actions
    facebookConfig,
    updateFacebookConfig,
    postProductToFacebook,
    runNextInStockFacebookAutoPost,
    migrateProductsToAlphanumericIds,

    // Store-wide Guest Checkout Toggle
    guestCheckoutEnabled,
    toggleGuestCheckout,

    // Unified Admin Drawer
    isAdminDrawerOpen,
    setIsAdminDrawerOpen,
    openAdminDrawer,
    closeAdminDrawer,

    currentUser,
    users,
    isLoggedIn,
    login,
    loginAsAdmin,
    loginWithGoogle,
    loginWithGooglePopup,
    register,
    logout,
    switchUserRole,
    setUserById,
    updateUserRole,
    toggleUserBan,
    approveUser,
    rejectUser,

    isAuthModalOpen,
    setIsAuthModalOpen,
    authModalTab,
    setAuthModalTab,
    openLoginModal,
    openRegisterModal,
    openForgotPasswordModal,

    pendingRegistration,
    initiateRegistration,
    verifyOtpAndComplete,
    resendOtp,
    resetPassword,
    pendingPasswordReset,
    sendPasswordResetOtp,
    verifyPasswordResetOtpAndSetPassword,
    createAdminAccountInDatabase,

    isSettingsModalOpen,
    setIsSettingsModalOpen,
    settingsModalInitialTab,
    openSettingsModal,
    updateUserProfile,

    viewMode,
    setViewMode,
    selectedProductId,
    setSelectedProductId,
    dashboardTab,
    setDashboardTab,
    navigateTo,
    navigateToProduct,
    navigateToContact,
    navigateToCheckout,
    navigateToOrders,
    navigateToDashboard,
    navigateToStore,
    navigateToSchemaDocs,

    searchQuery,
    setSearchQuery,
    selectedCategory,
    setSelectedCategory,
    priceRange,
    setPriceRange,
    sortBy,
    setSortBy,
    inStockOnly,
    setInStockOnly,

    products,
    isProductsLoading,
    categories,
    addProduct,
    updateProduct,
    updateProductPriority,
    updateProductStock,
    deleteProduct,
    toggleProductPublish,
    addProductReview,
    updateProductReview,
    deleteProductReview,
    syncBusinessKoroProducts,

    // Real-time Notifications
    notifications: visibleNotifications,
    unreadNotificationsCount,
    addNotification,
    markNotificationAsRead,
    markAllNotificationsAsRead,
    deleteNotification,
    clearAllNotifications,

    addCategory,
    updateCategory,
    reorderCategories,
    deleteCategory,

    banners,
    addBanner,
    updateBanner,
    deleteBanner,
    toggleBannerActive,
    reorderBanners,

    cart,
    addToCart,
    updateCartQuantity,
    removeFromCart,
    clearCart,
    cartTotalCount,
    cartSubtotal,
    cartTax,
    deliveryCharge,
    getDeliveryChargeForLocation,
    cartTotal,
    isCheckoutOpen,
    setIsCheckoutOpen,
    openCheckoutModal,

    orders,
    createOrder,
    updateOrderStatus,
    refreshOrdersFromFirestore,
    userOrders,

    canAccessDashboard,
    isStaff,
    canManageUsers,
    canDeleteProduct,
    canEditProduct,
    canManageCategories,
    canViewAnalytics,
    canUpdateOrderStatus,

    // Database Status & Sync Operations
    dbStatus,
    testDbConnection,
    syncCatalogToDatabase,
    pullCatalogFromDatabase,

    toasts,
    addToast,
    removeToast,
    resetDemoData,
  };

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
};

export const useStore = () => {
  const context = useContext(StoreContext);
  if (!context) {
    throw new Error('useStore must be used within a StoreProvider');
  }
  return context;
};
