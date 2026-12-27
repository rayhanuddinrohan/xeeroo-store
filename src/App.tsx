/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { StoreProvider, useStore } from './context/StoreContext';
import { initMetaPixel, trackPageView } from './utils/pixel.js';
import { Navbar } from './components/Navbar';
import { ToastContainer } from './components/ToastContainer';
import { HeroBanner } from './components/store/HeroBanner';
import { ProductListing } from './components/store/ProductListing';
import { ProductDetail } from './components/store/ProductDetail';
import { CartDrawer } from './components/store/CartDrawer';
import { CheckoutModal } from './components/store/CheckoutModal';
import { CheckoutPage } from './components/store/CheckoutPage';
import { OrderHistory } from './components/store/OrderHistory';
import { DashboardLayout } from './components/dashboard/DashboardLayout';
import { SchemaDocsModal } from './components/dashboard/SchemaDocsModal';
import { UnifiedAdminDrawer } from './components/dashboard/UnifiedAdminDrawer';
import { AuthModal } from './components/AuthModal';
import { CustomerSettingsModal } from './components/CustomerSettingsModal';
import { ContactModal } from './components/ContactModal';
import { ContactPage } from './components/store/ContactPage';
import {
  ShoppingBag,
  Shield,
  Layers,
  Database,
  ArrowRight,
  RotateCcw,
  CheckCircle2,
  Phone,
  Mail,
  Crown,
  MessageCircle,
} from 'lucide-react';
import { XEEROO_CONTACT } from './data/mockData';
import { BrandLogo } from './components/common/BrandLogo';

const AppContent: React.FC = () => {
  const {
    viewMode,
    selectedProductId,
    dashboardTab,
    setViewMode,
    currentUser,
    canAccessDashboard,
    resetDemoData,
    isCheckoutOpen,
    setIsCheckoutOpen,
    cartTotalCount,
    openLoginModal,
    addToast,
    navigateToStore,
    navigateToContact,
    navigateToOrders,
    navigateToDashboard,
    navigateToCheckout,
    navigateToSchemaDocs,
  } = useStore();
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isContactOpen, setIsContactOpen] = useState(false);
  const lastTrackedRouteRef = useRef<string | null>(null);

  // Meta Pixel initialization & automatic PageView tracking on route changes
  useEffect(() => {
    const routeKey = `${viewMode}:${selectedProductId || ''}:${viewMode === 'dashboard' ? dashboardTab : ''}`;
    if (lastTrackedRouteRef.current === routeKey) {
      return;
    }

    const isFirstRouteInSpa = lastTrackedRouteRef.current === null;
    lastTrackedRouteRef.current = routeKey;

    initMetaPixel();

    // Avoid double-firing PageView on initial page load if index.html snippet already fired it
    if (
      isFirstRouteInSpa &&
      typeof window !== 'undefined' &&
      (window as any).__xeerooInitialPageViewTracked
    ) {
      (window as any).__xeerooInitialPageViewTracked = false;
      return;
    }

    trackPageView();
  }, [viewMode, selectedProductId, dashboardTab]);

  const handleOpenCart = () => {
    setIsCartOpen(true);
  };

  const handleProceedToCheckout = () => {
    setIsCartOpen(false);
    navigateToCheckout();
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans antialiased selection:bg-blue-600 selection:text-white">
      {/* Navbar with Role Switcher */}
      <Navbar onOpenCart={handleOpenCart} />

      {/* Main Content Area */}
      <main className="flex-1 w-full px-3 sm:px-6 lg:px-8 py-5">
        {viewMode === 'store' && (
          <div>
            <HeroBanner />
            <ProductListing />
          </div>
        )}

        {viewMode === 'product-detail' && <ProductDetail />}

        {viewMode === 'contact' && <ContactPage />}

        {viewMode === 'checkout' && <CheckoutPage />}

        {viewMode === 'orders' && <OrderHistory />}

        {viewMode === 'dashboard' && (
          currentUser && canAccessDashboard ? (
            <DashboardLayout />
          ) : (
            <div className="max-w-md mx-auto my-16 bg-white rounded-2xl border border-gray-200 p-8 text-center shadow-xs space-y-4">
              <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center mx-auto">
                <Shield className="w-6 h-6" />
              </div>
              <h2 className="text-base font-bold text-gray-900">Restricted Area</h2>
              <p className="text-xs text-gray-500">
                Please sign in with an authorized administrator account to continue.
              </p>
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => openLoginModal()}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg cursor-pointer"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => navigateToStore()}
                  className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Return to Store
                </button>
              </div>
            </div>
          )
        )}

        {viewMode === 'schema-docs' && (
          currentUser?.role === 'admin' ? (
            <div>
              <div className="mb-4">
                <button
                  onClick={() => navigateToStore()}
                  className="text-xs font-semibold text-gray-600 hover:text-gray-900 flex items-center gap-1 cursor-pointer"
                >
                  ← Return to Storefront
                </button>
              </div>
              <SchemaDocsModal />
            </div>
          ) : (
            <div className="max-w-md mx-auto my-16 bg-white rounded-2xl border border-gray-200 p-8 text-center shadow-xs space-y-4">
              <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center mx-auto">
                <Shield className="w-6 h-6" />
              </div>
              <h2 className="text-base font-bold text-gray-900">Restricted Area</h2>
              <p className="text-xs text-gray-500">
                Administrator authentication is required to view system documentation.
              </p>
              <button
                type="button"
                onClick={() => navigateToStore()}
                className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-semibold rounded-lg cursor-pointer"
              >
                Return to Store
              </button>
            </div>
          )
        )}
      </main>

      {/* Slide-over Cart Drawer */}
      <CartDrawer
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        onProceedToCheckout={handleProceedToCheckout}
      />

      {/* Unified Slide-Over Admin Drawer & Action Center */}
      <UnifiedAdminDrawer />

      {/* Interactive Checkout Modal */}
      <CheckoutModal
        isOpen={isCheckoutOpen}
        onClose={() => setIsCheckoutOpen(false)}
        onIncompleteOrder={() => setIsCartOpen(true)}
      />

      {/* Login & Customer Registration Modal */}
      <AuthModal />

      {/* Customer Account Settings Modal */}
      <CustomerSettingsModal />

      {/* Customer Support & WhatsApp Contact Modal */}
      <ContactModal
        isOpen={isContactOpen}
        onClose={() => setIsContactOpen(false)}
      />

      {/* Toast Notification Stack */}
      <ToastContainer />



      {/* XEEROO Official Global Footer */}
      <footer className="bg-slate-950 text-slate-300 border-t border-slate-800 mt-16 pt-12 pb-8 text-xs">
        <div className="w-full px-3 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8 mb-10 pb-8 border-b border-slate-800">
            {/* Col 1: Brand */}
            <div className="space-y-3 md:col-span-1">
              <div className="flex items-center gap-2.5">
                <img
                  src="/xeeroo.jpg"
                  alt="XEEROO Logo"
                  className="w-8 h-8 object-cover rounded-lg shadow-xs shrink-0"
                  onError={(e) => {
                    const target = e.target as HTMLImageElement;
                    if (target.src.indexOf('favicon.png') === -1) {
                      target.src = '/favicon.png';
                    }
                  }}
                />
                <span className="text-xl font-black text-white tracking-wider">XEEROO</span>
              </div>
              <p className="text-slate-400 text-xs leading-relaxed">
                Official destination for high-performance audio, premium wearables, and precision tech hardware. Verified genuine products with rapid delivery.
              </p>
            </div>

            {/* Col 2: Official Direct Contacts */}
            <div className="space-y-3">
              <h4 className="text-white font-bold text-xs uppercase tracking-wider">
                Official Contact
              </h4>
              <ul className="space-y-2.5 text-xs">
                <li>
                  <span className="text-slate-400 block text-[11px]">Direct WhatsApp Order Desk:</span>
                  <a
                    href="https://wa.me/8801570243005"
                    target="_blank"
                    rel="noreferrer"
                    className="text-emerald-400 hover:text-emerald-300 transition-colors font-mono font-semibold flex items-center gap-1.5 mt-0.5"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>+880 1570-243005</span>
                  </a>
                </li>
                <li>
                  <span className="text-slate-400 block text-[11px]">Direct Support Line:</span>
                  <a
                    href={`tel:${XEEROO_CONTACT.phone}`}
                    className="text-white hover:text-blue-400 transition-colors font-mono font-semibold flex items-center gap-1.5 mt-0.5"
                  >
                    <Phone className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{XEEROO_CONTACT.phone}</span>
                  </a>
                </li>
                <li>
                  <span className="text-slate-400 block text-[11px]">Direct Support Email:</span>
                  <a
                    href={`mailto:${XEEROO_CONTACT.email}`}
                    className="text-white hover:text-blue-400 transition-colors font-mono flex items-center gap-1.5 mt-0.5"
                  >
                    <Mail className="w-3.5 h-3.5 text-cyan-400" />
                    <span>{XEEROO_CONTACT.email}</span>
                  </a>
                </li>
              </ul>
            </div>

            {/* Col 3: Official Social Channels */}
            <div className="space-y-3">
              <h4 className="text-white font-bold text-xs uppercase tracking-wider">
                Follow XEEROO
              </h4>
              <div className="flex flex-col gap-2">
                <a
                  href={XEEROO_CONTACT.facebook}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-850 text-slate-200 hover:text-white border border-slate-800 transition-colors group cursor-pointer"
                >
                  <img src="/facebook.png" alt="Facebook" className="w-5 h-5 object-contain shrink-0" />
                  <span className="text-xs font-semibold">Facebook</span>
                </a>
                <a
                  href={XEEROO_CONTACT.instagram}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-850 text-slate-200 hover:text-white border border-slate-800 transition-colors group cursor-pointer"
                >
                  <img src="/instagram.png" alt="Instagram" className="w-5 h-5 object-contain shrink-0" />
                  <span className="text-xs font-semibold">Instagram</span>
                </a>
                <a
                  href={XEEROO_CONTACT.messenger || 'https://m.me/xeeroo.0'}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-850 text-slate-200 hover:text-white border border-slate-800 transition-colors group cursor-pointer"
                >
                  <img src="/messenger.png" alt="Messenger" className="w-5 h-5 object-contain shrink-0" />
                  <span className="text-xs font-semibold">Messenger</span>
                </a>
                <a
                  href={XEEROO_CONTACT.whatsapp}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-850 text-slate-200 hover:text-white border border-slate-800 transition-colors group cursor-pointer"
                >
                  <img src="/whatsapp.png" alt="WhatsApp" className="w-5 h-5 object-contain shrink-0" />
                  <span className="text-xs font-semibold">WhatsApp Order</span>
                </a>
              </div>
            </div>

            {/* Col 4: Quick Store Links */}
            <div className="space-y-3">
              <h4 className="text-white font-bold text-xs uppercase tracking-wider">
                Store Navigation
              </h4>
              <ul className="space-y-2 text-xs">
                <li>
                  <a
                    href="/#/"
                    onClick={(e) => {
                      e.preventDefault();
                      navigateToStore();
                    }}
                    className="text-slate-400 hover:text-white transition-colors cursor-pointer block"
                  >
                    XEEROO Catalog
                  </a>
                </li>
                <li>
                  <a
                    href="/#/orders"
                    onClick={(e) => {
                      e.preventDefault();
                      navigateToOrders();
                    }}
                    className="text-slate-400 hover:text-white transition-colors cursor-pointer block"
                  >
                    Order History & Invoices
                  </a>
                </li>
                <li>
                  <a
                    href="/#/contact"
                    onClick={(e) => {
                      e.preventDefault();
                      navigateToContact();
                    }}
                    className="text-slate-400 hover:text-white transition-colors cursor-pointer block"
                  >
                    Customer Support
                  </a>
                </li>
                {currentUser?.role === 'admin' && (
                  <>
                    <li className="pt-2 border-t border-slate-800">
                      <a
                        href="/#/dashboard"
                        onClick={(e) => {
                          e.preventDefault();
                          navigateToDashboard();
                        }}
                        className="text-purple-400 hover:text-purple-300 transition-colors cursor-pointer font-semibold block"
                      >
                        Admin Dashboard
                      </a>
                    </li>
                    <li>
                      <a
                        href="/#/schema-docs"
                        onClick={(e) => {
                          e.preventDefault();
                          navigateToSchemaDocs();
                        }}
                        className="text-slate-400 hover:text-white transition-colors cursor-pointer block"
                      >
                        Architecture & DDL Schema
                      </a>
                    </li>
                  </>
                )}
                {currentUser?.role === 'admin' && (
                  <li className="pt-1">
                    <button
                      onClick={resetDemoData}
                      className="text-rose-400 hover:text-rose-300 transition-colors cursor-pointer flex items-center gap-1 text-[11px]"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset Store Data</span>
                    </button>
                  </li>
                )}
              </ul>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-[11px] text-slate-500">
            <p>© {new Date().getFullYear()} XEEROO. All rights reserved. Official Store.</p>
            <p className="flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
              <span>Authentic Electronics & Tech Hardware</span>
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default function App() {
  return (
    <StoreProvider>
      <AppContent />
    </StoreProvider>
  );
}
