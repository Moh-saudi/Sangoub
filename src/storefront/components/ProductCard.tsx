import { responsiveImage } from '../../lib/responsiveImage';
import { hasProductOffer } from '../../utils/productOffers';
import React from 'react';
import type { Product } from '../../types';
import { useStore } from '../context/StoreContext';
import { formatEGP } from '../../utils/orderCalculations';
import { LAUNCH_CONFIG } from '../../config/launchConfig';
import { Plus, Minus, Heart, ShoppingBag, Clock, Star, Check, Lock } from 'lucide-react';
import { getProductSlug, matchStoreId } from '../../utils/storeAssets';

interface ProductCardProps {
  product: Product;
  onOpenModal?: (product: Product) => void;
  priority?: boolean;
}

export const ProductCard: React.FC<ProductCardProps> = ({ product, onOpenModal, priority = false }) => {
  const { cartItems, addToCart, updateQuantity, toggleWishlist, isWishlisted, isProductOrderedBefore, navigate, stores, showToast } = useStore();

  const productStore = stores.find((s) => matchStoreId(s.id, product.storeId) || s.id === product.storeId || (s.name && product.storeName === s.name));
  const isStoreClosed = productStore?.status === 'closed';

  const cartItem = cartItems.find((item) => item.product.id === product.id);
  const quantity = cartItem ? cartItem.quantity : 0;
  const wishlisted = isWishlisted(product.id);
  const orderedBefore = isProductOrderedBefore(product.id, product.name);

  const handleCardClick = () => {
    if (onOpenModal) {
      onOpenModal(product);
    } else {
      navigate(`/products/${getProductSlug(product)}`);
    }
  };

  const handleFavClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    toggleWishlist(product.id);
  };

  const handleAddClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isStoreClosed) {
      showToast(`عذراً، متجر (${productStore?.name || product.storeName || 'المحدد'}) مغلق حالياً ولا يستقبل طلبات جديدة.`, 'warning');
      return;
    }
    if (product.optionGroups && product.optionGroups.length > 0) {
      if (onOpenModal) {
        onOpenModal(product);
      } else {
        navigate(`/products/${getProductSlug(product)}`);
      }
    } else {
      addToCart(product, 1);
    }
  };

  const handlePlus = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (cartItem) {
      updateQuantity(cartItem.id, 1);
    } else {
      addToCart(product, 1);
    }
  };

  const handleMinus = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (cartItem) {
      updateQuantity(cartItem.id, -1);
    }
  };

  return (
    <article
      onClick={handleCardClick}
      className="bg-white border border-[#E5E7EB] hover:border-[#FF5900]/40 rounded-2xl p-2 sm:p-3 flex flex-col justify-between shadow-2xs hover:shadow-md transition-all cursor-pointer group relative select-none"
      aria-label={product.name}
    >
      {/* Wishlist Button */}
      <button
        type="button"
        onClick={handleFavClick}
        className={`absolute top-3 left-3 z-10 w-7 h-7 rounded-full flex items-center justify-center transition-all ${wishlisted
            ? 'bg-white text-[#FF5900] shadow-xs'
            : 'bg-white/80 backdrop-blur-xs text-[#9CA3AF] hover:text-[#FF5900] hover:bg-white'
          }`}
        aria-label={wishlisted ? 'إزالة من المفضلة' : 'إضافة للمفضلة'}
      >
        <Heart size={14} fill={wishlisted ? '#FF5900' : 'none'} />
      </button>

      {/* Product Image Box (1:1 Ratio) */}
      <div className="relative aspect-square w-full rounded-xl overflow-hidden bg-[#F9FAFB] mb-2">
        <img
          {...responsiveImage(product.imageUrl || '/brand/sangoub-market-logo.jpg', '(max-width: 640px) 46vw, 220px')}
          alt={product.name}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
          loading={priority ? 'eager' : 'lazy'}
          {...(priority ? { fetchPriority: 'high' } : {})}
          decoding="async"
          onError={(e) => {
            const target = e.currentTarget as HTMLImageElement;
            if (!target.src.includes('sangoub-market-logo.jpg')) {
              target.srcset = '';
              target.src = '/brand/sangoub-market-logo.jpg';
            }
          }}
        />
        {/* Badges (Previously Ordered / Offers / Popular / Closed) */}
        <div className="absolute top-2 right-2 flex flex-col gap-1 items-end z-10">
          {isStoreClosed && (
            <span className="bg-slate-700/90 text-white text-[8px] sm:text-[8.5px] font-bold px-1.5 py-0.5 rounded-md shadow-xs">
              مغلق حالياً
            </span>
          )}
          {orderedBefore && (
            <span className="bg-emerald-600 text-white text-[8px] sm:text-[8.5px] font-black px-1.5 py-0.5 rounded-md shadow-xs flex items-center gap-0.5">
              <Check size={9} strokeWidth={3} />
              <span>طلبته سابقاً</span>
            </span>
          )}
          {product.badge && (
            <span className="bg-[#FF5900] text-white text-[9px] font-black px-2 py-0.5 rounded-md shadow-xs">
              {product.badge}
            </span>
          )}
          {product.optionGroups && product.optionGroups.length > 0 && (
            <span className="bg-white/95 text-[#FF5900] border border-orange-200 text-[8.5px] font-black px-1.5 py-0.5 rounded-md shadow-xs">
              + إضافات
            </span>
          )}
        </div>
      </div>

      {/* Product Details */}
      <div className="flex-1 flex flex-col justify-between">
        <div>
          {/* Store Name */}
          <p className="text-[10px] font-bold text-[#6B7280] truncate mb-0.5" title={product.storeName}>
            {product.storeName || 'سنجوب'}
          </p>

          {/* Product Name */}
          <h3 className="text-xs sm:text-sm font-black text-[#111827] group-hover:text-[#FF5900] transition-colors line-clamp-2 min-h-[30px] leading-tight mb-1" title={product.name}>
            {product.name}
          </h3>

          {/* Delivery speed / Prep pill */}
          {LAUNCH_CONFIG.showEta && (
            <div className="flex items-center gap-1.5 text-[9px] font-bold text-emerald-700 bg-emerald-50 w-fit px-1.5 py-0.5 rounded mb-1.5">
              <Clock size={10} />
              <span>15-25 دقيقة</span>
            </div>
          )}
        </div>

        {/* Price & Action Row */}
        <div className="flex items-center justify-between pt-1.5 border-t border-[#F3F4F6] mt-auto">
          <div className="flex flex-col leading-tight">
            <span className="text-xs sm:text-sm font-black text-[#FF5900]">
              {formatEGP(product.price)}
            </span>
            {hasProductOffer(product) && (
              <span className="text-[10px] text-[#9CA3AF] line-through">
                {formatEGP(product.originalPrice)}
              </span>
            )}
          </div>

          {quantity > 0 ? (
            <div
              className="flex items-center gap-1 bg-[#FFF2EC] border border-[#FFD4C2] rounded-xl px-1.5 py-0.5"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={handleMinus}
                className="w-5 h-5 rounded-lg bg-white text-[#FF5900] flex items-center justify-center active:scale-95 shadow-2xs font-black cursor-pointer"
                aria-label="تقليل الكمية"
              >
                <Minus size={11} strokeWidth={3} />
              </button>
              <span className="text-xs font-black text-[#FF5900] px-1">{quantity}</span>
              <button
                type="button"
                onClick={handlePlus}
                className="w-5 h-5 rounded-lg bg-[#FF5900] text-white flex items-center justify-center active:scale-95 shadow-2xs font-black cursor-pointer"
                aria-label="زيادة الكمية"
              >
                <Plus size={11} strokeWidth={3} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={isStoreClosed}
              onClick={handleAddClick}
              className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full sm:rounded-xl transition-all flex items-center justify-center shadow-2xs font-black ${isStoreClosed
                  ? 'bg-slate-100 text-slate-400 cursor-not-allowed opacity-75'
                  : 'bg-[#FFF2EC] hover:bg-[#FF5900] text-[#FF5900] hover:text-white cursor-pointer active:scale-95'
                }`}
              aria-label={isStoreClosed ? `متجر ${product.name} مغلق حالياً` : `إضافة ${product.name} إلى السلة`}
              title={isStoreClosed ? 'المتجر مغلق حالياً ولا يستقبل طلبات' : 'إضافة إلى السلة'}
            >
              {isStoreClosed ? <Lock size={13} /> : <Plus size={16} strokeWidth={2.5} />}
            </button>
          )}
        </div>
      </div>
    </article>
  );
};
