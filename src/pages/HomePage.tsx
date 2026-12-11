import {collection, getDocs, limit, query, where} from 'firebase/firestore';
import {
  ArrowRight,
  Baby,
  Car,
  Dumbbell,
  Layers,
  Package,
  RefreshCw,
  ShieldCheck,
  Shirt,
  Smartphone,
  Sofa,
  Sparkles,
  Truck,
  Tv,
  Wallet,
} from 'lucide-react';
import {AnimatePresence, motion, useReducedMotion, useScroll, useTransform} from 'motion/react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Link} from 'react-router-dom';
import {EmptyState} from '../components/EmptyState';
import {
  FadeImage,
  MotionButton,
  ReadingProgressBar,
  WordRevealHeading,
} from '../components/MotionPrimitives';
import {ProductCard} from '../components/ProductCard';
import {ProductCardSkeleton} from '../components/Skeletons';
import {DEFAULT_CATEGORIES, type MarketplaceCategoryMeta} from '../constants/categories';
import {useCatalog} from '../context/CatalogContext';
import {useTheme, type SiteStyle} from '../context/ThemeContext';
import {db, handleFirestoreError, OperationType} from '../firebase';
import {
  EASE_SMOOTH,
  SPRINGS,
  VIEWPORT_ONCE,
  fadeUp,
  hoverButton,
  hoverCard,
  hoverSlideRight,
  stagger,
  staggerItem,
  tapScale,
  useCanHover,
} from '../lib/motion';
import type {Product} from '../types/marketplace';
import {isProductExpired, mapFirestoreProduct} from '../utils/firestoreProducts';

function renderCategoryIcon(iconKey?: MarketplaceCategoryMeta['iconKey']) {
  const cls = 'w-5 h-5 shrink-0';
  switch (iconKey) {
    case 'electronics':
      return <Smartphone className={cls} aria-hidden="true" />;
    case 'kids':
      return <Baby className={cls} aria-hidden="true" />;
    case 'fashion':
      return <Shirt className={cls} aria-hidden="true" />;
    case 'home':
      return <Sofa className={cls} aria-hidden="true" />;
    case 'appliances':
      return <Tv className={cls} aria-hidden="true" />;
    case 'beauty':
      return <Sparkles className={cls} aria-hidden="true" />;
    case 'sports':
      return <Dumbbell className={cls} aria-hidden="true" />;
    case 'auto':
      return <Car className={cls} aria-hidden="true" />;
    case 'other':
      return <Package className={cls} aria-hidden="true" />;
    default:
      return <Layers className={cls} aria-hidden="true" />;
  }
}

const HERO_KICKER: Record<SiteStyle, string> = {
  default: 'Маркетплейс Узбекистана',
  winter: 'Зимний сезон на MyBazar',
  halloween: 'Хэллоуин на MyBazar',
  summer: 'Летняя коллекция MyBazar',
  spring: 'Весеннее обновление MyBazar',
};

const HERO_WORDS = 'Всё нужное для дома и жизни на MyBazar'.split(' ');

interface HeroMediaConfig {
  src: string;
  alt: string;
  filterClass: string;
  nightOverlay: boolean;
}

function getHeroMedia(siteStyle: SiteStyle, colorMode: 'light' | 'dark'): HeroMediaConfig {
  const isDark = colorMode === 'dark';

  switch (siteStyle) {
    case 'winter':
      return isDark
        ? {
            src: '/src/assets/images/hero_winter_night_1796892500583.jpg',
            alt: 'Ночной зимний пейзаж с ёлкой, санями Деда Мороза и подарками MyBazar',
            filterClass: 'brightness-95 contrast-105',
            nightOverlay: false,
          }
        : {
            src: '/src/assets/images/hero_winter_day_1796892499338.jpg',
            alt: 'Зимняя витрина MyBazar со снеговиком, ёлкой и посылками',
            filterClass: '',
            nightOverlay: false,
          };

    case 'halloween':
      return {
        src: '/src/assets/images/hero_halloween_1796892502308.jpg',
        alt: 'Хэллоуинская витрина MyBazar с тыквами, сладостями и паутиной',
        filterClass: isDark ? 'brightness-[0.82] contrast-110 saturate-110' : 'brightness-105 saturate-105',
        nightOverlay: isDark,
      };

    case 'summer':
      return {
        src: '/src/assets/images/hero_summer_1796892500653.jpg',
        alt: 'Летний пляж MyBazar со спасательным кругом, сёрфом, скейтом и посылками',
        filterClass: isDark ? 'brightness-[0.62] contrast-110 saturate-90' : '',
        nightOverlay: isDark,
      };

    case 'spring':
      return {
        src: '/src/assets/images/hero_spring_1796892501463.jpg',
        alt: 'Весенняя витрина MyBazar с цветущей сакурой и подарками',
        filterClass: isDark ? 'brightness-[0.68] contrast-110 saturate-110' : '',
        nightOverlay: isDark,
      };

    case 'default':
    default:
      return isDark
        ? {
            src: '/src/assets/images/hero_default_dark_1796892498605.jpg',
            alt: 'Ночная витрина посылок и заказов маркетплейса MyBazar',
            filterClass: '',
            nightOverlay: false,
          }
        : {
            src: '/src/assets/images/hero_mybazar_banner_1796885948174.jpg',
            alt: 'Посылки и заказы маркетплейса MyBazar',
            filterClass: '',
            nightOverlay: false,
          };
  }
}

export function HomePage() {
  const {categories} = useCatalog();
  const {siteStyle, colorMode} = useTheme();
  const canHover = useCanHover();
  const shouldReduceMotion = useReducedMotion();
  const heroMedia = getHeroMedia(siteStyle, colorMode);
  const heroRef = useRef<HTMLElement>(null);
  const {scrollYProgress: heroScrollProgress} = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  });
  const heroImageParallaxY = useTransform(heroScrollProgress, [0, 1], ['0%', '8%']);

  const [products, setProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [refreshTick, setRefreshTick] = useState<number>(0);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [hoveredLink, setHoveredLink] = useState<'cats' | 'products' | null>(null);

  const categoryCards = useMemo(() => {
    const metaMap = new Map(
      DEFAULT_CATEGORIES.map((c) => [(c.slug || c.id).toLowerCase(), c]),
    );
    return categories.slice(0, 9).map((cat) => {
      const meta = metaMap.get((cat.slug || cat.id).toLowerCase());
      return {
        ...cat,
        subtitle: meta?.subtitle ?? 'Выбрать товары раздела',
        iconKey: meta?.iconKey,
      };
    });
  }, [categories]);

  const loadProducts = useCallback(async (manualRefresh = false) => {
    if (manualRefresh) {
      setIsRefreshing(true);
    } else {
      setLoadingProducts(true);
    }
    setProductsError(null);
    const path = 'products';
    const startedAt = Date.now();
    try {
      const q = query(
        collection(db, path),
        where('is_active', '==', true),
        limit(24),
      );
      const snap = await getDocs(q);
      const loaded = snap.docs
        .map((docSnap) => mapFirestoreProduct(docSnap.id, docSnap.data()))
        .filter((item) => !isProductExpired(item))
        .sort((a, b) => {
          const tA = a.createdAt ? Date.parse(a.createdAt) : 0;
          const tB = b.createdAt ? Date.parse(b.createdAt) : 0;
          return tB - tA;
        })
        .slice(0, 12);
      if (manualRefresh) {
        const elapsed = Date.now() - startedAt;
        if (elapsed < 380) {
          await new Promise((resolve) => setTimeout(resolve, 380 - elapsed));
        }
      }
      setProducts(loaded);
      setRefreshTick((prev) => prev + 1);
    } catch (err) {
      setProductsError('Не удалось загрузить товары из базы данных');
      setProducts([]);
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch {
        // Error surfaced gracefully via productsError state
      }
    } finally {
      setLoadingProducts(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadProducts(false);
  }, [loadProducts]);

  return (
    <div className="space-y-12 sm:space-y-16">
      <ReadingProgressBar />
      {/* Large Hero Banner (#26-#28 + #132 parallax) */}
      <motion.section
        ref={heroRef}
        initial={shouldReduceMotion ? false : {opacity: 0, y: 14}}
        animate={{opacity: 1, y: 0}}
        transition={{duration: 0.35, ease: EASE_SMOOTH}}
        className="max-w-[1280px] mx-auto px-4 sm:px-6 pt-6"
      >
        <div className="relative overflow-hidden rounded-3xl border border-slate-200/80 dark:border-slate-800 bg-[var(--hero-bg)] min-h-[300px] sm:min-h-[360px] lg:min-h-[410px] grid grid-cols-1 lg:grid-cols-12 items-stretch transition-colors">
          <div className="lg:col-span-6 p-6 sm:p-10 lg:p-12 flex flex-col justify-center relative z-10">
            <motion.p
              initial={shouldReduceMotion ? false : {opacity: 0, y: 8}}
              animate={{opacity: 1, y: 0}}
              transition={{duration: 0.25, ease: EASE_SMOOTH}}
              className="text-xs sm:text-sm font-semibold text-[var(--brand)] tracking-wide"
            >
              {HERO_KICKER[siteStyle]}
            </motion.p>

            {/* Word-by-word Hero Headline (#27) */}
            <h1 className="mt-2.5 font-display text-3xl sm:text-4xl lg:text-[44px] font-extrabold text-slate-900 dark:text-slate-50 leading-[1.12] text-balance">
              {HERO_WORDS.map((word, idx) => (
                <motion.span
                  key={`${word}-${idx}`}
                  initial={shouldReduceMotion ? false : {opacity: 0, y: 12}}
                  animate={{opacity: 1, y: 0}}
                  transition={{
                    duration: 0.26,
                    delay: idx * 0.04,
                    ease: EASE_SMOOTH,
                  }}
                  className="inline-block mr-[0.26em] last:mr-0"
                >
                  {word}
                </motion.span>
              ))}
            </h1>

            <motion.p
              initial={shouldReduceMotion ? false : {opacity: 0, y: 10}}
              animate={{opacity: 1, y: 0}}
              transition={{duration: 0.3, delay: 0.22, ease: EASE_SMOOTH}}
              className="mt-4 text-sm sm:text-base text-slate-600 dark:text-slate-300 max-w-lg leading-relaxed"
            >
              Тысячи предложений от проверенных продавцов, честные цены в сумах и быстрая
              доставка в любой регион.
            </motion.p>

            <motion.div
              initial={shouldReduceMotion ? false : {opacity: 0, y: 10}}
              animate={{opacity: 1, y: 0}}
              transition={{duration: 0.3, delay: 0.28, ease: EASE_SMOOTH}}
              className="mt-7 flex flex-wrap items-center gap-3"
            >
              <motion.div
                whileHover={hoverButton(canHover)}
                whileTap={tapScale}
                transition={SPRINGS.snappy}
              >
                <Link
                  to="/catalog"
                  className="hero-cta-pulse inline-flex items-center gap-2 rounded-full bg-[var(--brand-solid)] [@media(hover:hover)]:hover:bg-[var(--brand-solid-hover)] text-white font-semibold text-sm sm:text-[15px] px-7 py-3 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Смотреть товары</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
              </motion.div>

              <motion.div
                whileHover={hoverButton(canHover)}
                whileTap={tapScale}
                transition={SPRINGS.snappy}
              >
                <Link
                  to="/about"
                  className="inline-flex items-center justify-center rounded-full bg-white dark:bg-slate-900/90 [@media(hover:hover)]:hover:bg-slate-50 dark:[@media(hover:hover)]:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 font-semibold text-sm sm:text-[15px] px-6 py-3 transition-colors whitespace-nowrap shrink-0"
                >
                  О магазине
                </Link>
              </motion.div>
            </motion.div>
          </div>

          <div className="lg:col-span-6 relative min-h-[210px] lg:min-h-full overflow-hidden">
            <motion.div
              style={shouldReduceMotion ? undefined : {y: heroImageParallaxY}}
              className="w-full h-full lg:absolute lg:inset-0 scale-[1.06]"
            >
              <motion.div
                animate={shouldReduceMotion ? undefined : {scale: [1, 1.03, 1]}}
                transition={{duration: 12, repeat: Infinity, ease: 'easeInOut'}}
                className="w-full h-full"
              >
                <FadeImage
                  key={`${siteStyle}-${colorMode}`}
                  src={heroMedia.src}
                  alt={heroMedia.alt}
                  referrerPolicy="no-referrer"
                  className={`w-full h-full object-cover object-center ${heroMedia.filterClass}`}
                />
              </motion.div>
            </motion.div>
            {heroMedia.nightOverlay && (
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-tr from-[#0B1120]/55 via-[#0F172A]/25 to-indigo-950/35 pointer-events-none"
              >
                <span className="absolute top-5 right-7 w-7 h-7 rounded-full bg-amber-100/80 shadow-[0_0_24px_rgba(254,243,199,0.7)]" />
                <span className="absolute top-12 right-24 w-1.5 h-1.5 rounded-full bg-white/80" />
                <span className="absolute top-7 right-40 w-1 h-1 rounded-full bg-white/70" />
              </div>
            )}
            <div
              aria-hidden="true"
              className="hidden lg:block absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-[var(--hero-bg)] to-transparent pointer-events-none"
            />
            <div
              aria-hidden="true"
              className="lg:hidden absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-[var(--hero-bg)] to-transparent pointer-events-none"
            />
          </div>
        </div>
      </motion.section>

      {/* Clickable Category Cards (#29-#32) */}
      <motion.section
        variants={fadeUp}
        initial="hidden"
        whileInView="visible"
        viewport={VIEWPORT_ONCE}
        className="max-w-[1280px] mx-auto px-4 sm:px-6"
      >
        <div className="flex items-center justify-between gap-4 mb-6">
          <div>
            <WordRevealHeading
              text="Категории"
              className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-50"
            />
            <motion.div
              initial={shouldReduceMotion ? false : {scaleX: 0}}
              whileInView={{scaleX: 1}}
              viewport={VIEWPORT_ONCE}
              transition={{duration: 0.35, ease: EASE_SMOOTH}}
              style={{transformOrigin: 'left'}}
              className="h-[2px] w-12 rounded-full bg-[var(--brand)] mt-1.5"
            />
          </div>
          <Link
            to="/catalog"
            onMouseEnter={() => canHover && setHoveredLink('cats')}
            onMouseLeave={() => setHoveredLink(null)}
            className="text-sm font-semibold text-[var(--brand)] [@media(hover:hover)]:hover:opacity-80 whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-opacity link-underline-grow"
          >
            <span>Все товары</span>
            <motion.span
              animate={shouldReduceMotion ? undefined : {x: hoveredLink === 'cats' ? 4 : 0}}
              transition={SPRINGS.snappy}
              className="inline-flex"
            >
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </motion.span>
          </Link>
        </div>

        <motion.div
          variants={stagger(0.05)}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_ONCE}
          className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4"
        >
          {categoryCards.map((cat) => (
            <motion.div
              key={cat.id}
              variants={staggerItem}
              whileHover={canHover ? 'hover' : undefined}
              whileTap={{scale: 0.98}}
              transition={SPRINGS.snappy}
            >
              <Link
                to={`/catalog?category=${encodeURIComponent(cat.slug || cat.id)}`}
                className="season-card group flex items-start gap-3.5 rounded-2xl border p-4 transition-all duration-200 [@media(hover:hover)]:hover:border-[var(--brand)]/50 [@media(hover:hover)]:hover:bg-[var(--brand-soft)]/50 [@media(hover:hover)]:hover:shadow-md"
              >
                <motion.div
                  variants={{
                    hover: {scale: 1.12},
                  }}
                  transition={SPRINGS.snappy}
                  className="w-11 h-11 rounded-xl bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center shrink-0 transition-colors duration-200 [@media(hover:hover)]:group-hover:bg-[var(--brand-solid)] [@media(hover:hover)]:group-hover:text-white"
                >
                  {renderCategoryIcon(cat.iconKey)}
                </motion.div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <h3 className="font-display text-sm sm:text-[15px] font-bold text-slate-900 dark:text-slate-100 [@media(hover:hover)]:group-hover:text-[var(--brand)] transition-colors truncate">
                      {cat.name}
                    </h3>
                    <ArrowRight
                      className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 [@media(hover:hover)]:group-hover:text-[var(--brand)] [@media(hover:hover)]:group-hover:translate-x-1 transition-all shrink-0"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                    {cat.subtitle}
                  </p>
                </div>
              </Link>
            </motion.div>
          ))}
        </motion.div>
      </motion.section>

      {/* Product Cards Grid (#29-#31, #34) */}
      <motion.section
        variants={fadeUp}
        initial="hidden"
        whileInView="visible"
        viewport={VIEWPORT_ONCE}
        className="max-w-[1280px] mx-auto px-4 sm:px-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div>
            <WordRevealHeading
              text="Товары на витрине"
              className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-50"
            />
            <motion.div
              initial={shouldReduceMotion ? false : {scaleX: 0}}
              whileInView={{scaleX: 1}}
              viewport={VIEWPORT_ONCE}
              transition={{duration: 0.35, ease: EASE_SMOOTH}}
              style={{transformOrigin: 'left'}}
              className="h-[2px] w-12 rounded-full bg-[var(--brand)] mt-1.5"
            />
          </div>
          <div className="flex items-center gap-3">
            <MotionButton
              type="button"
              disabled={isRefreshing || loadingProducts}
              onClick={() => void loadProducts(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] [@media(hover:hover)]:hover:border-[var(--brand)]/40 [@media(hover:hover)]:hover:bg-[var(--brand-soft)] px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 [@media(hover:hover)]:hover:text-[var(--brand)] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 transition-transform ${
                  isRefreshing ? 'animate-spin text-[var(--brand)]' : ''
                }`}
                aria-hidden="true"
              />
              <span>{isRefreshing ? 'Обновление...' : 'Обновить витрину'}</span>
            </MotionButton>
            <Link
              to="/catalog"
              onMouseEnter={() => canHover && setHoveredLink('products')}
              onMouseLeave={() => setHoveredLink(null)}
              className="text-sm font-semibold text-[var(--brand)] [@media(hover:hover)]:hover:opacity-80 whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-opacity link-underline-grow"
            >
              <span>Все товары</span>
              <motion.span
                animate={shouldReduceMotion ? undefined : {x: hoveredLink === 'products' ? 4 : 0}}
                transition={SPRINGS.snappy}
                className="inline-flex"
              >
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </motion.span>
            </Link>
          </div>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          {loadingProducts || isRefreshing ? (
            <motion.div
              key="home-skeleton"
              initial={{opacity: 0}}
              animate={{opacity: 1}}
              exit={{opacity: 0}}
              transition={{duration: 0.18}}
            >
              <ProductCardSkeleton count={8} />
            </motion.div>
          ) : productsError ? (
            <motion.div
              key={`err-${refreshTick}`}
              initial={{opacity: 0}}
              animate={{opacity: 1}}
              exit={{opacity: 0}}
              transition={{duration: 0.2}}
            >
              <EmptyState
                icon="box"
                title="Не удалось загрузить товары"
                description={productsError}
                actionLabel="Повторить попытку"
                onAction={() => void loadProducts(true)}
              />
            </motion.div>
          ) : products.length > 0 ? (
            <motion.div
              key={`grid-${refreshTick}`}
              variants={stagger(0.05)}
              initial="hidden"
              animate="visible"
              exit={{opacity: 0, transition: {duration: 0.15}}}
              className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5"
            >
              {products.map((product, idx) => (
                <motion.div
                  key={product.id}
                  variants={idx < 12 ? staggerItem : undefined}
                >
                  <ProductCard product={product} />
                </motion.div>
              ))}
            </motion.div>
          ) : (
            <motion.div
              key={`empty-${refreshTick}`}
              initial={{opacity: 0}}
              animate={{opacity: 1}}
              exit={{opacity: 0}}
              transition={{duration: 0.2}}
            >
              <EmptyState
                icon="box"
                title="В базе данных пока нет товаров"
                description="Витрина MyBazar готова к работе. Как только товары будут добавлены в базу данных, они сразу отобразятся в этой сетке с ценами в сумах."
                actionLabel="Обновить витрину"
                onAction={() => void loadProducts(true)}
                secondaryAction={
                  <Link
                    to="/catalog"
                    className="inline-flex items-center justify-center rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-6 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 [@media(hover:hover)]:hover:bg-slate-50 dark:[@media(hover:hover)]:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    Перейти к товарам
                  </Link>
                }
              />
            </motion.div>
          )}
        </AnimatePresence>
      </motion.section>

      {/* Clean Marketplace Advantages (#29 + #124 hover bounce on icon boxes) */}
      <motion.section
        variants={fadeUp}
        initial="hidden"
        whileInView="visible"
        viewport={VIEWPORT_ONCE}
        className="max-w-[1280px] mx-auto px-4 sm:px-6"
      >
        <div className="season-card grid grid-cols-1 md:grid-cols-3 gap-5 rounded-3xl border p-6 sm:p-8">
          <motion.div
            whileHover={canHover ? 'hover' : undefined}
            className="flex items-start gap-4"
          >
            <motion.div
              variants={{hover: {y: -4, scale: 1.08}}}
              transition={SPRINGS.bouncy}
              className="w-11 h-11 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0 text-[var(--brand)]"
            >
              <Truck className="w-5 h-5" aria-hidden="true" />
            </motion.div>
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                Доставка по Узбекистану
              </h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Курьерская доставка по Ташкенту и отправка заказов во все области страны.
              </p>
            </div>
          </motion.div>

          <motion.div
            whileHover={canHover ? 'hover' : undefined}
            className="flex items-start gap-4"
          >
            <motion.div
              variants={{hover: {y: -4, scale: 1.08}}}
              transition={SPRINGS.bouncy}
              className="w-11 h-11 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0 text-[var(--brand)]"
            >
              <Wallet className="w-5 h-5" aria-hidden="true" />
            </motion.div>
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                Удобная оплата в сумах
              </h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Фиксированные цены в национальной валюте — оплачивайте картой или при получении.
              </p>
            </div>
          </motion.div>

          <motion.div
            whileHover={canHover ? 'hover' : undefined}
            className="flex items-start gap-4"
          >
            <motion.div
              variants={{hover: {y: -4, scale: 1.08}}}
              transition={SPRINGS.bouncy}
              className="w-11 h-11 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0 text-[var(--brand)]"
            >
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </motion.div>
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                Защита покупателя
              </h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Проверка продавцов и поддержка на каждом этапе от оформления до вручения.
              </p>
            </div>
          </motion.div>
        </div>
      </motion.section>
    </div>
  );
}
