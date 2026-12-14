/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { useStore } from '../../context/StoreContext';
import { formatBDT } from '../../utils/currency';
import { getCartItemUnitPrice, getCartItemImage, getEffectiveVariantStock } from '../../utils/productVariants';
import { WhatsAppIcon } from '../common/WhatsAppIcon';
import { ShoppingBag, X, Trash2, ArrowRight, ShieldCheck, AlertCircle, Package, Sparkles } from 'lucide-react';

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onProceedToCheckout: () => void;
}

export const CartDrawer: React.FC<CartDrawerProps> = ({
  isOpen,
  onClose,
  onProceedToCheckout,
}) => {
  const {
    cart,
    products,
    updateCartQuantity,
    removeFromCart,
    clearCart,
    cartTotalCount,
    cartSubtotal,
    deliveryCharge,
    cartTotal,
    setViewMode,
    currentUser,
    guestCheckoutEnabled,
    openLoginModal,
    addToast,
  } = useStore();

  const hasFullPaymentRequiredItem = cart.some(item => {
    const liveProd = products.find(p => p.id === item.product.id);
    return Boolean(liveProd?.requireFullPayment ?? item.product.requireFullPayment);
  });
  const isGuestBlocked = (!guestCheckoutEnabled || hasFullPaymentRequiredItem) && !currentUser;

  const handleProceedClick = () => {
    onProceedToCheckout();
  };

  const cartItemsText = cart
    .map((item, idx) => {
      const liveProd = products.find(p => p.id === item.product.id) || item.product;
      const unitPrice = getCartItemUnitPrice({ ...item, product: liveProd });
      const variantParts = [
        item.selectedColor ? `Color: ${item.selectedColor}` : null,
        item.selectedSize ? `Size: ${item.selectedSize}` : null,
      ].filter(Boolean);
      const variantSuffix = variantParts.length > 0 ? ` [${variantParts.join(' | ')}]` : '';
      return `${idx + 1}. ${item.product.title}${variantSuffix} x ${item.quantity} = ${formatBDT(unitPrice * item.quantity)}`;
    })
    .join('\n');

  const cartWhatsappUrl = `https://wa.me/8801570243005?text=${encodeURIComponent(
    `Hello! I would like to order the following items from my cart:

🛒 Items List:
${cartItemsText}

Items Subtotal: ${formatBDT(cartSubtotal)}
Delivery Charge: ${formatBDT(deliveryCharge)}
Total Payable: ${formatBDT(cartTotal)}

My Delivery Address:`
  )}`;

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-hidden">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-xs transition-opacity"
        onClick={onClose}
      />

      <div className="fixed inset-y-0 right-0 max-w-full flex pl-10">
        <div className="w-screen max-w-md bg-white shadow-2xl flex flex-col border-l border-gray-200">
          {/* Header */}
          <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShoppingBag className="w-5 h-5 text-gray-900" />
              <h2 className="text-base font-bold text-gray-900">
                Shopping Cart ({cartTotalCount})
              </h2>
            </div>
            <button
              id="btn-close-cart"
              onClick={onClose}
              className="p-1 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Cart Items List */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {cart.length === 0 ? (
              <div className="text-center py-16">
                <div className="w-16 h-16 rounded-full bg-gray-100 text-gray-400 flex items-center justify-center mx-auto mb-4">
                  <ShoppingBag className="w-7 h-7" />
                </div>
                <h3 className="text-sm font-bold text-gray-900 mb-1">Your cart is empty</h3>
                <p className="text-xs text-gray-500 mb-6 max-w-xs mx-auto">
                  Browse our high-performance hardware and acoustics catalog to add items.
                </p>
                <button
                  onClick={() => {
                    onClose();
                    setViewMode('store');
                  }}
                  className="px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 shadow-xs transition-colors cursor-pointer"
                >
                  Explore Products
                </button>
              </div>
            ) : (
              cart.map((item, idx) => {
                const { product, quantity, selectedColor, selectedSize } = item;
                const liveProd = products.find(p => p.id === product.id) || product;
                const maxStock = getEffectiveVariantStock(liveProd, selectedColor, selectedSize);
                const unitPrice = getCartItemUnitPrice({ ...item, product: liveProd });
                const itemImg = getCartItemImage(item, liveProd);
                const isMax = quantity >= maxStock;
                const itemKey = `${product.id}-${selectedColor || 'none'}-${selectedSize || 'none'}-${idx}`;

                return (
                  <div
                    key={itemKey}
                    className="flex gap-3.5 p-3 rounded-xl border border-gray-100 bg-gray-50/50 hover:bg-gray-50 transition-colors"
                  >
                    {itemImg ? (
                      <img
                        src={itemImg}
                        alt={product.title}
                        className="w-16 h-16 rounded-lg object-cover bg-gray-200 shrink-0"
                      />
                    ) : (
                      <div className="w-16 h-16 rounded-lg bg-gray-100 border border-gray-200 flex items-center justify-center text-gray-400 shrink-0">
                        <Package className="w-6 h-6 text-gray-300" />
                      </div>
                    )}

                    <div className="flex-1 min-w-0 flex flex-col justify-between">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4
                            className="text-xs font-semibold text-gray-900 line-clamp-2 leading-snug"
                            style={{
                              display: '-webkit-box',
                              WebkitLineClamp: 2,
                              WebkitBoxOrient: 'vertical',
                              overflow: 'hidden',
                              wordBreak: 'break-word',
                            }}
                            title={product.title}
                          >
                            {product.title}
                          </h4>

                          {/* Selected Color & Size Badges */}
                          {(selectedColor || selectedSize) && (
                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                              {selectedColor && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-purple-700 bg-purple-50 border border-purple-200 px-1.5 py-0.5 rounded">
                                  <span>Color:</span>
                                  <span>{selectedColor}</span>
                                </span>
                              )}
                              {selectedSize && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded">
                                  <span>Size:</span>
                                  <span>{selectedSize}</span>
                                </span>
                              )}
                            </div>
                          )}

                          <span className="text-[11px] font-mono text-gray-400 block mt-0.5">
                            {formatBDT(unitPrice)} each
                          </span>
                          {(liveProd.requireFullPayment ?? product.requireFullPayment) && (
                            <span className="inline-block mt-1 text-[9px] font-black uppercase tracking-wide text-rose-700 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded">
                              Prepaid Only • No COD
                            </span>
                          )}
                        </div>
                        <button
                          onClick={() => removeFromCart(product.id, selectedColor, selectedSize)}
                          className="text-gray-400 hover:text-rose-600 p-1 transition-colors cursor-pointer"
                          title="Remove item"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between mt-2">
                        {/* Quantity Controls */}
                        <div className="flex items-center border border-gray-200 rounded-md bg-white">
                          <button
                            onClick={() => updateCartQuantity(product.id, quantity - 1, selectedColor, selectedSize)}
                            className="px-2 py-0.5 text-xs font-bold text-gray-600 hover:bg-gray-100 cursor-pointer"
                          >
                            -
                          </button>
                          <span className="px-2.5 py-0.5 text-xs font-semibold text-gray-800 min-w-6 text-center">
                            {quantity}
                          </span>
                          <button
                            onClick={() => updateCartQuantity(product.id, quantity + 1, selectedColor, selectedSize)}
                            disabled={isMax}
                            className="px-2 py-0.5 text-xs font-bold text-gray-600 hover:bg-gray-100 disabled:opacity-30 cursor-pointer"
                          >
                            +
                          </button>
                        </div>

                        <span className="text-xs font-bold text-gray-900 font-mono">
                          {formatBDT(unitPrice * quantity)}
                        </span>
                      </div>

                      {isMax && (
                        <span className="text-[10px] text-amber-600 font-medium mt-1">
                          Max stock reached ({maxStock})
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Footer Summary & Checkout Button */}
          {cart.length > 0 && (
            <div className="p-4 sm:p-5 border-t border-gray-200 bg-gray-50/80 space-y-3">
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between text-gray-500">
                  <span>Items Subtotal</span>
                  <span className="font-mono">{formatBDT(cartSubtotal)}</span>
                </div>
                <div className="flex justify-between items-center text-gray-500">
                  <span className="flex items-center gap-1.5">
                    <span>Delivery Charge</span>
                    <span className="text-[10px] text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded font-medium">
                      {deliveryCharge === 80 ? 'Dhaka City' : 'Sub-urban / Outside'}
                    </span>
                  </span>
                  <span className="font-mono font-medium text-gray-900">{formatBDT(deliveryCharge)}</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-gray-900 pt-2 border-t border-gray-200">
                  <span>Total Amount Due</span>
                  <span className="font-mono text-blue-600 font-bold">{formatBDT(cartTotal)}</span>
                </div>

                {/* Advance Payment Discount Notice */}
                <div className="flex items-center gap-1.5 p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-medium">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>
                    <strong>Save ৳50:</strong> Pay in full advance via bKash, Nagad, or Rocket to get an instant ৳50 discount!
                  </span>
                </div>
              </div>

              {hasFullPaymentRequiredItem && (
                <div className="flex items-start gap-1.5 p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-900 text-[11px] font-medium">
                  <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                  <span>
                    <strong>Full Advance Payment Only:</strong> Cash on Delivery (COD) & Guest Checkout are unavailable for marked item(s) in your cart.
                  </span>
                </div>
              )}

              {isGuestBlocked && (
                <div className="flex items-start gap-1.5 p-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-medium">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    <strong>Login Required:</strong>{' '}
                    {hasFullPaymentRequiredItem
                      ? 'Guest checkout is OFF for prepaid-only product(s). Sign in or register to pay in full advance.'
                      : 'Guest checkout is currently paused. Sign in or register at checkout to place your order.'}
                  </span>
                </div>
              )}

              {/* Primary Online Checkout Button */}
              <button
                id="btn-proceed-online-checkout"
                type="button"
                onClick={handleProceedClick}
                className="w-full inline-flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs uppercase tracking-wider shadow-lg shadow-blue-600/25 transition-all cursor-pointer hover:scale-[1.01] active:scale-98"
              >
                <span>
                  {isGuestBlocked
                    ? `Sign In & Checkout • ${formatBDT(cartTotal)}`
                    : `Proceed to Checkout • ${formatBDT(cartTotal)}`}
                </span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>

              {/* WhatsApp Cart Order Button */}
              {isGuestBlocked ? (
                <button
                  id="btn-whatsapp-cart-checkout-locked"
                  type="button"
                  onClick={() => {
                    onClose();
                    addToast(
                      hasFullPaymentRequiredItem
                        ? 'Please sign in and complete full advance payment to order prepaid-only products.'
                        : 'Please sign in or register to complete your order.',
                      'info'
                    );
                    openLoginModal();
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 font-bold text-xs transition-all cursor-pointer border border-amber-200"
                >
                  <WhatsAppIcon className="w-4 h-4 shrink-0" />
                  <span>Sign In to Order via WhatsApp</span>
                </button>
              ) : hasFullPaymentRequiredItem ? (
                <button
                  id="btn-whatsapp-cart-checkout-prepaid"
                  type="button"
                  onClick={handleProceedClick}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-xs transition-all cursor-pointer border border-emerald-200"
                >
                  <WhatsAppIcon className="w-4 h-4 shrink-0" />
                  <span>Proceed to Advance Payment Desk</span>
                </button>
              ) : (
                <a
                  id="btn-whatsapp-cart-checkout"
                  href={cartWhatsappUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#25D366]/10 hover:bg-[#25D366]/20 text-[#128C7E] font-bold text-xs transition-all cursor-pointer border border-[#25D366]/30"
                >
                  <WhatsAppIcon className="w-4 h-4 shrink-0" />
                  <span>Order via WhatsApp</span>
                </a>
              )}

              <div className="flex items-center justify-center gap-1.5 text-[11px] text-gray-500 pt-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>256-Bit SSL Encrypted & Verified Stock</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
