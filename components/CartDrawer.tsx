import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useCart } from '../context/CartContext';
import { useCurrency } from '../context/CurrencyContext';
import { CartItem } from '../types';

const BILLING_LABELS: Record<string, string> = {
    monthly: 'Monthly',
    quarterly: 'Quarterly',
    'semi-annually': 'Semi-Annually',
    annually: 'Annually',
};

const CYCLE_SUFFIX: Record<string, string> = {
    monthly: '/mo',
    quarterly: '/qtr',
    'semi-annually': '/6mo',
    annually: '/yr',
};

const TYPE_ICON: Record<string, string> = {
    hosting: 'fa-server',
    domain: 'fa-globe',
    'domain-transfer': 'fa-exchange-alt',
};

const TYPE_COLOR: Record<string, string> = {
    hosting: 'bg-blue-100 text-blue-600',
    domain: 'bg-green-100 text-green-600',
    'domain-transfer': 'bg-orange-100 text-orange-600',
};

function getItemSubtitle(item: CartItem): string {
    const parts: string[] = [];
    if (item.billingCycle) parts.push(BILLING_LABELS[item.billingCycle] || item.billingCycle);
    if (item.domain) parts.push(item.domain);
    if (item.type === 'domain-transfer') parts.push('Transfer');
    return parts.join(' · ');
}

const CartDrawer: React.FC = () => {
    const { items, removeItem, clearCart, itemCount, isOpen, closeCart } = useCart();
    const { convertPrice } = useCurrency();
    const navigate = useNavigate();

    const totalUsd = items.reduce((sum, item) => sum + (item.isFree ? 0 : item.priceUsd), 0);

    const handleCheckout = () => {
        closeCart();
        navigate('/checkout');
    };

    return (
        <>
            {isOpen && (
                <div
                    className="fixed inset-0 bg-black/40 z-[200] backdrop-blur-sm"
                    onClick={closeCart}
                />
            )}

            <div className={`fixed top-0 right-0 h-full w-full max-w-sm bg-white z-[201] shadow-2xl flex flex-col transition-transform duration-300 ease-in-out ${isOpen ? 'translate-x-0' : 'translate-x-full'}`}>
                <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
                    <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 bg-primary/10 rounded-lg flex items-center justify-center">
                            <i className="fas fa-shopping-cart text-primary text-sm"></i>
                        </div>
                        <div>
                            <h2 className="font-bold text-gray-900 text-base leading-tight">Your Cart</h2>
                            <p className="text-xs text-gray-400">{itemCount} item{itemCount !== 1 ? 's' : ''}</p>
                        </div>
                    </div>
                    <button
                        onClick={closeCart}
                        className="w-8 h-8 flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
                    >
                        <i className="fas fa-times"></i>
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto">
                    {items.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-full text-center px-6 py-12">
                            <div className="w-16 h-16 bg-gray-100 rounded-2xl flex items-center justify-center mb-4">
                                <i className="fas fa-shopping-cart text-gray-300 text-2xl"></i>
                            </div>
                            <p className="font-semibold text-gray-700 mb-1">Your cart is empty</p>
                            <p className="text-sm text-gray-400">Browse our hosting plans and domains to get started.</p>
                            <button
                                onClick={closeCart}
                                className="mt-5 px-5 py-2.5 bg-primary text-white font-semibold rounded-xl text-sm hover:bg-primaryDark transition-colors"
                            >
                                Browse Plans
                            </button>
                        </div>
                    ) : (
                        <div className="divide-y divide-gray-50">
                            {items.map(item => (
                                <div key={item.id} className="px-5 py-4 flex gap-3">
                                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5 ${TYPE_COLOR[item.type] || 'bg-gray-100 text-gray-500'}`}>
                                        <i className={`fas ${TYPE_ICON[item.type] || 'fa-box'} text-sm`}></i>
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className="font-semibold text-gray-900 text-sm leading-tight break-all">{item.name}</p>
                                        <p className="text-xs text-gray-400 mt-0.5 break-all">{getItemSubtitle(item)}</p>
                                        {item.domain && item.type === 'domain-transfer' && (
                                            <p className="text-[10px] text-orange-500 mt-0.5 font-medium">
                                                <i className="fas fa-key mr-1"></i>EPP: {item.eppCode || 'Provided'}
                                            </p>
                                        )}
                                        <div className="mt-1.5">
                                            {item.isFree ? (
                                                <span className="text-xs font-bold text-green-600">FREE with plan</span>
                                            ) : (
                                                <span className="text-sm font-bold text-gray-800">
                                                    {convertPrice(`$${item.priceUsd.toFixed(2)}`)}
                                                    <span className="text-xs font-normal text-gray-400 ml-1">{CYCLE_SUFFIX[item.billingCycle] || '/yr'}</span>
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                    <button
                                        onClick={() => removeItem(item.id)}
                                        className="w-7 h-7 flex items-center justify-center text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors flex-shrink-0 mt-0.5"
                                        title="Remove item"
                                    >
                                        <i className="fas fa-trash-alt text-xs"></i>
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {items.length > 0 && (
                    <div className="border-t border-gray-100 px-5 py-4 space-y-3 bg-white">
                        <div className="flex justify-between items-center">
                            <span className="text-sm text-gray-500">Subtotal</span>
                            <span className="font-bold text-gray-900 text-base">{convertPrice(`$${totalUsd.toFixed(2)}`)}</span>
                        </div>
                        <p className="text-xs text-gray-400">
                            <i className="fas fa-info-circle mr-1"></i>
                            Promo codes and final pricing confirmed at checkout.
                        </p>
                        <button
                            onClick={handleCheckout}
                            className="w-full bg-primary hover:bg-primaryDark text-white font-bold py-3 rounded-xl text-sm transition-colors shadow-lg shadow-primary/20"
                        >
                            <i className="fas fa-lock mr-2"></i>Proceed to Checkout
                        </button>
                        <button
                            onClick={clearCart}
                            className="w-full text-xs text-gray-400 hover:text-red-500 transition-colors py-1"
                        >
                            Clear cart
                        </button>
                    </div>
                )}
            </div>
        </>
    );
};

export default CartDrawer;
