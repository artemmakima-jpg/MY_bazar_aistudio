import {Check, Package, ShoppingCart} from 'lucide-react';
import {AnimatePresence, motion, useReducedMotion} from 'motion/react';
import {useEffect, useRef, useState} from 'react';
import {Link} from 'react-router-dom';
import {useCart} from '../context/CartContext';
import {useFavorites} from '../context/FavoritesContext';
import {
  EASE_SMOOTH,
  SPRINGS,
  hoverCard,
  tapScale,
  useCanHover,
} from '../lib/motion';
import type {Product} from '../types/marketplace';
import {formatUzs, sanitizeImageUrl} from '../utils/format';
import {FavoriteButton} from './FavoriteButton';
import {FadeImage, MotionButton} from './MotionPrimitives';

export function ProductCard({product}: {product: Product}) {
  const {addItem, flyToCart} = useCart();
  const {isFavorite} = useFavorites();
  const canHover = useCanHover();
  const shouldReduceMotion = useReducedMotion();

  const [imgFailed, setImgFailed] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focusedInside, setFocusedInside] = useState(false);

  const imageBoxRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const safeImage = sanitizeImageUrl(product.imageUrl);
  const inStock = product.stock > 0;
  const liked = isFavorite(product.id);
  const isActiveHover = (canHover && hovered) || focusedInside;

  const handleAdd = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!inStock) return;
    addItem(product, 1);
    flyToCart(safeImage, imageBoxRef.current);
    setJustAdded(true);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setJustAdded(false);
      timerRef.current = null;
    }, 1500);
  };

  return (
    <motion.article
      onHoverStart={() => canHover && setHovered(true)}
      onHoverEnd={() => setHovered(false)}
      onFocusCapture={() => setFocusedInside(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setFocusedInside(false);
        }
      }}
      whileHover={hoverCard(canHover)}
      whileTap={{scale: 0.98}}
      transition={SPRINGS.snappy}
      className="season-card group flex flex-col h-full rounded-2xl border overflow-hidden transition-shadow duration-200 [@media(hover:hover)]:hover:shadow-lg dark:[@media(hover:hover)]:hover:shadow-black/40"
    >
      <div
        ref={imageBoxRef}
        className="relative aspect-[4/3] w-full bg-slate-50 dark:bg-slate-800/60 overflow-hidden"
      >
        <Link
          to={`/product/${encodeURIComponent(product.id)}`}
          className="h-full w-full flex items-center justify-center"
        >
          {safeImage && !imgFailed ? (
            <motion.div
              animate={shouldReduceMotion ? undefined : {scale: canHover && hovered ? 1.05 : 1}}
              transition={{duration: 0.28, ease: EASE_SMOOTH}}
              className="h-full w-full"
            >
              <FadeImage
                src={safeImage}
                alt={product.title}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="h-full w-full object-cover"
              />
            </motion.div>
          ) : (
            <div className="flex flex-col items-center justify-center gap-2 p-4 text-center text-slate-400">
              <Package className="w-8 h-8 stroke-[1.6]" aria-hidden="true" />
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 line-clamp-1">
                {product.categoryName || 'MyBazar'}
              </span>
            </div>
          )}
        </Link>

        <motion.div
          initial={false}
          animate={{
            opacity: !canHover || isActiveHover || liked ? 1 : 0,
          }}
          transition={{duration: 0.18}}
          className="absolute top-2.5 right-2.5 z-10"
        >
          <FavoriteButton
            productId={product.id}
            productTitle={product.title}
            variant="card"
          />
        </motion.div>
      </div>

      <div className="flex flex-col flex-1 p-3 sm:p-4">
        <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
          <span className="truncate">{product.categoryName}</span>
          {product.condition && (
            <>
              <span aria-hidden="true">·</span>
              {product.condition === 'new' ? (
                <motion.span
                  animate={shouldReduceMotion ? undefined : {scale: [1, 1.06, 1]}}
                  transition={{duration: 2.4, repeat: Infinity, ease: 'easeInOut'}}
                  className="inline-block origin-center text-emerald-700 dark:text-emerald-400 font-medium"
                >
                  Новый
                </motion.span>
              ) : (
                <span>Б/у</span>
              )}
            </>
          )}
        </div>

        <Link
          to={`/product/${encodeURIComponent(product.id)}`}
          className="mt-1.5 font-display text-sm sm:text-[15px] font-semibold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2 [@media(hover:hover)]:hover:text-[var(--brand)] transition-colors"
        >
          {product.title}
        </Link>

        <div className="mt-auto pt-3">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span
              className={`font-display text-base sm:text-lg font-bold tabular-nums transition-colors duration-200 ${
                canHover && hovered
                  ? 'text-[var(--brand)]'
                  : 'text-slate-900 dark:text-slate-50'
              }`}
            >
              {formatUzs(product.price)}
            </span>
            {product.oldPrice && product.oldPrice > product.price && (
              <motion.span
                animate={shouldReduceMotion ? undefined : {scale: [1, 1.06, 1]}}
                transition={{duration: 2.6, repeat: Infinity, ease: 'easeInOut'}}
                className="text-xs text-slate-400 dark:text-slate-500 line-through tabular-nums inline-block"
              >
                {formatUzs(product.oldPrice)}
              </motion.span>
            )}
          </div>

          <div className="mt-1 flex items-center gap-1.5 text-[11px] sm:text-xs min-w-0">
            <span
              className={`whitespace-nowrap shrink-0 ${
                inStock
                  ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                  : 'text-red-600 dark:text-red-400 font-semibold'
              }`}
            >
              {inStock ? `В наличии: ${product.stock} шт.` : 'Распродано'}
            </span>
            {product.deliveryText && (
              <>
                <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                  ·
                </span>
                <span className="text-slate-500 dark:text-slate-400 truncate">
                  {product.deliveryText}
                </span>
              </>
            )}
          </div>

          <div className="mt-3 min-h-[38px]">
            <motion.div
              initial={false}
              animate={{
                opacity: !canHover || !inStock || isActiveHover || justAdded ? 1 : 0,
                y: !canHover || !inStock || isActiveHover || justAdded ? 0 : 10,
              }}
              transition={{duration: 0.2, ease: EASE_SMOOTH}}
            >
              <MotionButton
                type="button"
                onClick={handleAdd}
                disabled={!inStock}
                whileTap={inStock ? tapScale : undefined}
                className={`w-full inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  !inStock
                    ? 'bg-red-600 text-white cursor-not-allowed'
                    : justAdded
                      ? 'bg-emerald-600 text-white cursor-pointer'
                      : 'bg-[var(--brand-solid)] text-white [@media(hover:hover)]:hover:bg-[var(--brand-solid-hover)] cursor-pointer'
                }`}
              >
                <AnimatePresence mode="wait" initial={false}>
                  {!inStock ? (
                    <span key="soldout">Распродано</span>
                  ) : justAdded ? (
                    <motion.span
                      key="added"
                      initial={shouldReduceMotion ? {opacity: 0} : {scale: 0.85, opacity: 0}}
                      animate={{scale: 1, opacity: 1}}
                      exit={{scale: 0.85, opacity: 0}}
                      transition={{duration: 0.16}}
                      className="inline-flex items-center gap-1.5"
                    >
                      <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Добавлено</span>
                    </motion.span>
                  ) : (
                    <motion.span
                      key="add"
                      initial={shouldReduceMotion ? {opacity: 0} : {scale: 0.9, opacity: 0}}
                      animate={{scale: 1, opacity: 1}}
                      exit={{scale: 0.9, opacity: 0}}
                      transition={{duration: 0.16}}
                      className="inline-flex items-center gap-1.5"
                    >
                      <ShoppingCart className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>В корзину</span>
                    </motion.span>
                  )}
                </AnimatePresence>
              </MotionButton>
            </motion.div>
          </div>
        </div>
      </div>
    </motion.article>
  );
}
