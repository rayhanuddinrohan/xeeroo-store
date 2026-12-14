/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { useStore } from '../../context/StoreContext';
import { DashboardTab } from '../../types';
import { AnalyticsTab } from './AnalyticsTab';
import { ProductManagementTab } from './ProductManagementTab';
import { OrderManagementTab } from './OrderManagementTab';
import { UserManagementTab } from './UserManagementTab';
import { CategoryManagementTab } from './CategoryManagementTab';
import { BannerManagementTab } from './BannerManagementTab';
import { ProductImportTab } from './ProductImportTab';
import { DatabaseManagementTab } from './DatabaseManagementTab';
import { SchemaDocsModal } from './SchemaDocsModal';
import { AccountSettingsTab } from './AccountSettingsTab';
import { FacebookIntegrationTab } from './FacebookIntegrationTab';
import { ProductFormModal } from './ProductFormModal';
import { SyncProductsModal } from './SyncProductsModal';
import { OrderHistory } from '../store/OrderHistory';
import {
  BarChart3,
  Package,
  ShoppingBag,
  Users,
  FolderTree,
  FileCode,
  ArrowLeft,
  Shield,
  Lock,
  Image as ImageIcon,
  DownloadCloud,
  Database,
  Settings,
  Share2,
  Plus,
  RefreshCw,
  UserCheck,
  UserX,
  PanelLeftOpen,
  Receipt,
  Store,
  LogOut,
} from 'lucide-react';

export const DashboardLayout: React.FC = () => {
  const {
    currentUser,
    dashboardTab,
    setDashboardTab,
    navigateToStore,
    openLoginModal,
    openAdminDrawer,
    orders,
    guestCheckoutEnabled,
    toggleGuestCheckout,
    logout,
  } = useStore();

  const [isQuickProductModalOpen, setIsQuickProductModalOpen] = useState(false);
  const [isQuickSyncModalOpen, setIsQuickSyncModalOpen] = useState(false);

  const isCustomer = currentUser?.role === 'customer';
  const isModerator = currentUser?.role === 'moderator';

  // Ensure customer stays on customer tabs, moderator on staff tabs
  useEffect(() => {
    if (isCustomer && !['my-orders', 'settings'].includes(dashboardTab)) {
      setDashboardTab('my-orders');
    } else if (isModerator && ['analytics', 'users', 'database', 'docs', 'importer'].includes(dashboardTab)) {
      setDashboardTab('orders');
    }
  }, [isCustomer, isModerator, dashboardTab, setDashboardTab]);

  const getTabTitle = (tab: DashboardTab): string => {
    switch (tab) {
      case 'orders': return 'Order Fulfillment & Lifecycle';
      case 'products': return 'Product Inventory Management';
      case 'banners': return 'Desktop Hero Banners';
      case 'categories': return 'Department Categories';
      case 'analytics': return 'Sales Analytics & Revenue';
      case 'users': return 'User Directory & Approvals';
      case 'importer': return 'Product Importer API';
      case 'facebook': return 'Facebook Page Auto-Post';
      case 'database': return 'Cloud Database (Firestore)';
      case 'docs': return 'Schema & SQL Docs';
      case 'my-orders': return 'My Orders & Invoices';
      case 'settings': return 'Account Settings & Address';
      default: return 'Admin Console';
    }
  };

  const getTabIcon = (tab: DashboardTab) => {
    switch (tab) {
      case 'orders': return <ShoppingBag className="w-4 h-4" />;
      case 'products': return <Package className="w-4 h-4" />;
      case 'banners': return <ImageIcon className="w-4 h-4" />;
      case 'categories': return <FolderTree className="w-4 h-4" />;
      case 'analytics': return <BarChart3 className="w-4 h-4 text-purple-600" />;
      case 'users': return <Users className="w-4 h-4 text-indigo-600" />;
      case 'importer': return <DownloadCloud className="w-4 h-4 text-emerald-600" />;
      case 'facebook': return <Share2 className="w-4 h-4 text-blue-600" />;
      case 'database': return <Database className="w-4 h-4 text-blue-500" />;
      case 'docs': return <FileCode className="w-4 h-4 text-purple-600" />;
      case 'my-orders': return <Package className="w-4 h-4 text-blue-600" />;
      case 'settings': return <Settings className="w-4 h-4 text-gray-600" />;
      default: return <Shield className="w-4 h-4 text-purple-600" />;
    }
  };

  // Guest Guard: Prompt to log in
  if (!currentUser) {
    return (
      <div className="max-w-xl mx-auto py-16 px-4 text-center">
        <div className="bg-white rounded-2xl border border-gray-200 p-8 shadow-xs">
          <div className="w-14 h-14 rounded-2xl bg-purple-50 text-purple-600 flex items-center justify-center mx-auto mb-4">
            <Shield className="w-7 h-7" />
          </div>
          <h2 className="text-xl font-bold text-gray-900 mb-2">
            Administrator Sign In Required
          </h2>
          <p className="text-xs text-gray-600 mb-6 leading-relaxed">
            The Admin Dashboard is strictly restricted to administrator accounts. Please sign in with an authorized administrator account to access backend controls.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              onClick={openLoginModal}
              className="w-full sm:w-auto px-6 py-2.5 text-xs font-semibold text-white bg-purple-600 hover:bg-purple-700 rounded-xl shadow-xs transition-colors cursor-pointer text-center"
            >
              Sign In as Admin
            </button>
            <a
              href="/#/"
              onClick={(e) => {
                e.preventDefault();
                navigateToStore();
              }}
              className="w-full sm:w-auto px-4 py-2.5 text-xs font-semibold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-xl transition-colors cursor-pointer text-center"
            >
              Return to Storefront
            </a>
          </div>
        </div>
      </div>
    );
  }

  // Customer / Non-admin role guard: strictly restricted to role === 'admin'
  if (currentUser.role !== 'admin') {
    return (
      <div className="max-w-xl mx-auto py-16 px-4 text-center">
        <div className="bg-white rounded-2xl border border-gray-200 p-8 shadow-xs">
          <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto mb-4">
            <Lock className="w-7 h-7" />
          </div>
          <h2 className="text-xl font-bold text-gray-900 mb-2">
            Admin Access Restricted
          </h2>
          <p className="text-xs text-gray-600 mb-6 leading-relaxed">
            The Admin Dashboard is only accessible to users with administrator privileges (<code className="px-1.5 py-0.5 rounded bg-gray-100 text-purple-700 font-bold font-mono">role === &apos;admin&apos;</code>). Your current account does not have access.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <a
              href="/#/"
              onClick={(e) => {
                e.preventDefault();
                navigateToStore();
              }}
              className="w-full sm:w-auto px-6 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors cursor-pointer text-center"
            >
              Return to Storefront
            </a>
          </div>
        </div>
      </div>
    );
  }

  const pendingOrdersCount = orders.filter(
    o => (o.status || 'pending').toLowerCase().trim() === 'pending'
  ).length;

  const railNavItemClass = (isActive: boolean) =>
    `relative w-10 h-10 rounded-xl flex items-center justify-center transition-colors duration-150 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
      isActive
        ? 'bg-blue-600 text-white shadow-xs'
        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'
    }`;

  return (
    <div className="min-h-[calc(100vh-120px)] flex items-start gap-3 sm:gap-5 py-4 w-full">
      {/* Persistent Collapsed Left Icon Rail — Always visible in Admin Dashboard */}
      <aside
        id="admin-collapsed-icon-rail"
        aria-label="Admin Quick Icon Navigation"
        className="w-13 sm:w-14 shrink-0 sticky top-20 z-20 bg-white border border-slate-200 rounded-2xl py-2.5 px-1.5 shadow-xs flex flex-col items-center gap-1 max-h-[calc(100vh-6rem)] overflow-y-auto scrollbar-none"
      >
        {/* Expand Full 3-Line Menu */}
        <button
          type="button"
          id="rail-btn-expand-menu"
          onClick={openAdminDrawer}
          className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-700 hover:bg-slate-100 hover:text-slate-950 transition-colors duration-150 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          title="Expand 3-Line Menu"
          aria-label="Expand 3-Line Menu"
        >
          <PanelLeftOpen className="w-4.5 h-4.5" />
        </button>

        <div className="w-7 h-px bg-slate-200 my-1 shrink-0" />

        {/* Quick Actions */}
        <button
          type="button"
          id="rail-action-new-product"
          onClick={() => {
            setDashboardTab('products');
            setIsQuickProductModalOpen(true);
          }}
          className="w-10 h-10 rounded-xl flex items-center justify-center bg-blue-50 text-blue-700 hover:bg-blue-600 hover:text-white transition-colors duration-150 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          title="Add New Product"
          aria-label="Add New Product"
        >
          <Plus className="w-4.5 h-4.5" />
        </button>

        <button
          type="button"
          id="rail-action-sync-import"
          onClick={() => setIsQuickSyncModalOpen(true)}
          className="w-10 h-10 rounded-xl flex items-center justify-center bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white transition-colors duration-150 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          title="Sync Import Products"
          aria-label="Sync Import Products"
        >
          <RefreshCw className="w-4 h-4" />
        </button>

        <button
          type="button"
          id="rail-action-guest-checkout"
          onClick={() => toggleGuestCheckout()}
          className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors duration-150 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
            guestCheckoutEnabled
              ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
              : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
          }`}
          title={
            guestCheckoutEnabled
              ? 'Guest Checkout: ON (Click to turn OFF)'
              : 'Guest Checkout: OFF (Click to turn ON)'
          }
          aria-label="Toggle Guest Checkout"
        >
          {guestCheckoutEnabled ? (
            <UserCheck className="w-4 h-4" />
          ) : (
            <UserX className="w-4 h-4" />
          )}
        </button>

        <div className="w-7 h-px bg-slate-200 my-1 shrink-0" />

        {/* Store & Operations */}
        <button
          type="button"
          id="rail-tab-orders"
          onClick={() => setDashboardTab('orders')}
          className={railNavItemClass(dashboardTab === 'orders')}
          title={`Orders & Fulfillments (${orders.length})`}
          aria-label="Orders & Fulfillments"
        >
          <ShoppingBag className="w-4.5 h-4.5" />
          {pendingOrdersCount > 0 && (
            <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-amber-600 text-white text-[9px] font-bold font-mono tabular-nums flex items-center justify-center">
              {pendingOrdersCount > 99 ? '99+' : pendingOrdersCount}
            </span>
          )}
        </button>

        <button
          type="button"
          id="rail-tab-products"
          onClick={() => setDashboardTab('products')}
          className={railNavItemClass(dashboardTab === 'products')}
          title="Product Catalog"
          aria-label="Product Catalog"
        >
          <Package className="w-4.5 h-4.5" />
        </button>

        <button
          type="button"
          id="rail-tab-categories"
          onClick={() => setDashboardTab('categories')}
          className={railNavItemClass(dashboardTab === 'categories')}
          title="Category Department"
          aria-label="Category Department"
        >
          <FolderTree className="w-4.5 h-4.5" />
        </button>

        <button
          type="button"
          id="rail-tab-banners"
          onClick={() => setDashboardTab('banners')}
          className={railNavItemClass(dashboardTab === 'banners')}
          title="Desktop Banners"
          aria-label="Desktop Banners"
        >
          <ImageIcon className="w-4.5 h-4.5" />
        </button>

        <div className="w-7 h-px bg-slate-200 my-1 shrink-0" />

        {/* Master Administration */}
        <button
          type="button"
          id="rail-tab-users"
          onClick={() => setDashboardTab('users')}
          className={railNavItemClass(dashboardTab === 'users')}
          title="Users & Approvals"
          aria-label="Users & Approvals"
        >
          <Users className="w-4.5 h-4.5" />
        </button>

        <button
          type="button"
          id="rail-tab-facebook"
          onClick={() => setDashboardTab('facebook')}
          className={railNavItemClass(dashboardTab === 'facebook')}
          title="Share Auto FB Post"
          aria-label="Share Auto FB Post"
        >
          <Share2 className="w-4.5 h-4.5" />
        </button>

        <button
          type="button"
          id="rail-tab-importer"
          onClick={() => setDashboardTab('importer')}
          className={railNavItemClass(dashboardTab === 'importer')}
          title="API Web Importer"
          aria-label="API Web Importer"
        >
          <DownloadCloud className="w-4.5 h-4.5" />
        </button>

        <button
          type="button"
          id="rail-tab-analytics"
          onClick={() => setDashboardTab('analytics')}
          className={railNavItemClass(dashboardTab === 'analytics')}
          title="Sales Analytics"
          aria-label="Sales Analytics"
        >
          <BarChart3 className="w-4.5 h-4.5" />
        </button>

        <button
          type="button"
          id="rail-tab-database"
          onClick={() => setDashboardTab('database')}
          className={railNavItemClass(dashboardTab === 'database')}
          title="Cloud Database"
          aria-label="Cloud Database"
        >
          <Database className="w-4.5 h-4.5" />
        </button>

        <button
          type="button"
          id="rail-tab-docs"
          onClick={() => setDashboardTab('docs')}
          className={railNavItemClass(dashboardTab === 'docs')}
          title="Schema & SQL Docs"
          aria-label="Schema & SQL Docs"
        >
          <FileCode className="w-4.5 h-4.5" />
        </button>

        <div className="w-7 h-px bg-slate-200 my-1 shrink-0" />

        {/* Personal Account & Navigation */}
        <button
          type="button"
          id="rail-tab-my-orders"
          onClick={() => setDashboardTab('my-orders')}
          className={railNavItemClass(dashboardTab === 'my-orders')}
          title="My Orders & Invoices"
          aria-label="My Orders & Invoices"
        >
          <Receipt className="w-4.5 h-4.5" />
        </button>

        <button
          type="button"
          id="rail-tab-settings"
          onClick={() => setDashboardTab('settings')}
          className={railNavItemClass(dashboardTab === 'settings')}
          title="Account Settings"
          aria-label="Account Settings"
        >
          <Settings className="w-4.5 h-4.5" />
        </button>

        <button
          type="button"
          id="rail-action-storefront"
          onClick={() => navigateToStore()}
          className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-600 hover:bg-slate-100 hover:text-slate-950 transition-colors duration-150 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          title="Return to XEEROO Storefront"
          aria-label="Return to XEEROO Storefront"
        >
          <Store className="w-4.5 h-4.5" />
        </button>

        <button
          type="button"
          id="rail-action-logout"
          onClick={() => logout()}
          className="w-10 h-10 rounded-xl flex items-center justify-center text-rose-600 hover:bg-rose-50 hover:text-rose-700 transition-colors duration-150 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
          title="Sign Out"
          aria-label="Sign Out"
        >
          <LogOut className="w-4.5 h-4.5" />
        </button>
      </aside>

      {/* Main Dashboard Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="bg-white rounded-2xl border border-slate-200 shadow-xs p-3 sm:p-4 mb-6 flex items-center justify-between gap-3 sticky top-2 z-30 backdrop-blur-md bg-white/95">
          <div className="flex items-center gap-3 min-w-0">
            {/* Active section title & icon indicator */}
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="p-2 rounded-xl bg-blue-50 text-blue-600 border border-blue-100/80 shrink-0 shadow-2xs">
                {getTabIcon(dashboardTab)}
              </span>
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block font-mono leading-none truncate">
                  {isCustomer ? 'Customer Portal' : isModerator ? 'Staff Dashboard' : 'Admin Console'}
                </span>
                <h1 className="text-xs sm:text-sm font-black text-gray-900 tracking-tight leading-tight truncate">
                  {getTabTitle(dashboardTab)}
                </h1>
              </div>
            </div>
          </div>

          {/* Right side controls: Role Badge & Return to Storefront */}
          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`text-[10px] sm:text-[11px] font-mono font-bold px-2 sm:px-2.5 py-1 rounded-lg uppercase whitespace-nowrap ${
                currentUser?.role === 'admin'
                  ? 'bg-purple-100 text-purple-800 border border-purple-200'
                  : currentUser?.role === 'moderator'
                  ? 'bg-amber-100 text-amber-800 border border-amber-200'
                  : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
              }`}
            >
              {currentUser?.role === 'admin' ? 'Master Admin' : currentUser?.role === 'moderator' ? 'Staff' : 'Customer'}
            </span>

            <button
              type="button"
              onClick={() => navigateToStore()}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-gray-700 hover:text-gray-950 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors cursor-pointer active:scale-95 whitespace-nowrap shrink-0"
              title="Return to XEEROO Storefront"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Storefront</span>
            </button>
          </div>
        </header>

        {/* Main Dashboard Content Area */}
        <main className="w-full min-w-0">
          {/* Tab Content Components */}
          {dashboardTab === 'analytics' && <AnalyticsTab />}
          {dashboardTab === 'products' && <ProductManagementTab />}
          {dashboardTab === 'orders' && <OrderManagementTab />}
          {dashboardTab === 'banners' && <BannerManagementTab />}
          {dashboardTab === 'users' && <UserManagementTab />}
          {dashboardTab === 'categories' && <CategoryManagementTab />}
          {dashboardTab === 'importer' && <ProductImportTab />}
          {dashboardTab === 'database' && <DatabaseManagementTab />}
          {dashboardTab === 'facebook' && <FacebookIntegrationTab />}
          {dashboardTab === 'docs' && <SchemaDocsModal />}
          {dashboardTab === 'my-orders' && <OrderHistory />}
          {dashboardTab === 'settings' && <AccountSettingsTab />}
        </main>
      </div>

      {/* Quick Action Modals triggered from collapsed left rail */}
      {isQuickProductModalOpen && (
        <ProductFormModal
          isOpen={isQuickProductModalOpen}
          onClose={() => setIsQuickProductModalOpen(false)}
        />
      )}
      {isQuickSyncModalOpen && (
        <SyncProductsModal
          isOpen={isQuickSyncModalOpen}
          onClose={() => setIsQuickSyncModalOpen(false)}
        />
      )}
    </div>
  );
};
