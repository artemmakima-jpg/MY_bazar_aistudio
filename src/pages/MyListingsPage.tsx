import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  CalendarClock,
  Check,
  Clock,
  Loader2,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {AnimatePresence, motion, useInView, useReducedMotion} from 'motion/react';
import {useCallback, useEffect, useRef, useState, type FormEvent} from 'react';
import {Link} from 'react-router-dom';
import {CustomSelect} from '../components/CustomSelect';
import {EmptyState} from '../components/EmptyState';
import {FadeImage, MotionButton, ShimmerBlock} from '../components/MotionPrimitives';
import {useAuth} from '../context/AuthContext';
import {useCatalog} from '../context/CatalogContext';
import {db, handleFirestoreError, OperationType} from '../firebase';
import {
  SPRINGS,
  fadeIn,
  fadeUpCompact,
  hoverButton,
  scaleIn,
  shakeX,
  slideOverRight,
  stagger,
  staggerItem,
  tapScale,
  useCanHover,
} from '../lib/motion';
import type {Product} from '../types/marketplace';
import {formatUzs, sanitizeImageUrl} from '../utils/format';
import {
  create14DayExpiryDate,
  getRemainingListingDays,
  isProductExpired,
  mapFirestoreProduct,
} from '../utils/firestoreProducts';

const HIGHLIGHT_LISTING_KEY = 'mybazar_highlighted_listing_id';

/* Pulsing amber dot on moderation badge gated by viewport visibility (#98) */
function ModerationPulseDot({pulse = true}: {pulse?: boolean}) {
  const shouldReduceMotion = useReducedMotion();
  const dotRef = useRef<HTMLSpanElement>(null);
  const inView = useInView(dotRef, {amount: 0.2});

  return (
    <span ref={dotRef} className="relative inline-flex w-2 h-2 shrink-0" aria-hidden="true">
      {pulse && !shouldReduceMotion && inView && (
        <motion.span
          animate={{scale: [1, 1.85], opacity: [0.65, 0]}}
          transition={{duration: 1.5, repeat: Infinity, ease: 'easeOut'}}
          className="absolute inset-0 rounded-full bg-amber-500"
        />
      )}
      <span className="relative w-2 h-2 rounded-full bg-amber-500" />
    </span>
  );
}

export function MyListingsPage() {
  const {user, authReady, authBusy, openAuthModal} = useAuth();
  const {categories} = useCatalog();
  const canHover = useCanHover();
  const shouldReduceMotion = useReducedMotion();

  const [listings, setListings] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const val = window.sessionStorage.getItem(HIGHLIGHT_LISTING_KEY);
      if (val) window.sessionStorage.removeItem(HIGHLIGHT_LISTING_KEY);
      return val;
    } catch {
      return null;
    }
  });

  // Edit modal/panel state
  const [editingItem, setEditingItem] = useState<Product | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editCondition, setEditCondition] = useState<'new' | 'used'>('new');
  const [editStock, setEditStock] = useState('1');
  const [editDescription, setEditDescription] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editShakeTick, setEditShakeTick] = useState(0);

  useEffect(() => {
    if (!highlightedId) return;
    const timer = window.setTimeout(() => setHighlightedId(null), 1300);
    return () => window.clearTimeout(timer);
  }, [highlightedId]);

  const loadMyListings = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    const path = 'products';
    try {
      const q = query(
        collection(db, path),
        where('sellerUid', '==', user.uid),
        limit(50),
      );
      const snap = await getDocs(q);
      const loaded = snap.docs
        .map((docSnap) => mapFirestoreProduct(docSnap.id, docSnap.data()))
        .sort((a, b) => {
          const tA = a.createdAt ? Date.parse(a.createdAt) : 0;
          const tB = b.createdAt ? Date.parse(b.createdAt) : 0;
          return tB - tA;
        });
      setListings(loaded);
    } catch (err) {
      setError('Не удалось загрузить ваши объявления');
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch {
        // Error surfaced cleanly via error state
      }
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (authReady && user) {
      void loadMyListings();
    } else if (authReady && !user) {
      setLoading(false);
    }
  }, [authReady, user, loadMyListings]);

  const startEditing = (item: Product) => {
    setEditingItem(item);
    setEditTitle(item.title);
    setEditCategory(item.categoryId || categories[0]?.id || 'other');
    setEditPrice(String(item.price));
    setEditCondition(item.condition === 'used' ? 'used' : 'new');
    setEditStock(String(Math.max(0, item.stock)));
    setEditDescription(item.description);
    setEditError(null);
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingItem || !user) return;
    setEditError(null);

    const trimmedTitle = editTitle.trim();
    const trimmedDesc = editDescription.trim();
    const numericPrice = Number(editPrice.replace(/\s+/g, ''));
    const numericStock = Math.floor(Number(editStock));

    if (trimmedTitle.length < 3 || trimmedTitle.length > 120) {
      setEditError('Название должно содержать от 3 до 120 символов.');
      setEditShakeTick((n) => n + 1);
      return;
    }
    if (!Number.isFinite(numericPrice) || numericPrice <= 0 || numericPrice > 1_000_000_000_000) {
      setEditError('Укажите корректную цену в сумах.');
      setEditShakeTick((n) => n + 1);
      return;
    }
    if (!Number.isFinite(numericStock) || numericStock < 0 || numericStock > 100_000) {
      setEditError('Укажите количество от 0 до 100 000 шт.');
      setEditShakeTick((n) => n + 1);
      return;
    }
    if (trimmedDesc.length < 10 || trimmedDesc.length > 3000) {
      setEditError('Описание должно содержать от 10 до 3000 символов.');
      setEditShakeTick((n) => n + 1);
      return;
    }

    const matchedCat =
      categories.find((c) => c.id === editCategory || c.slug === editCategory) ??
      categories[categories.length - 1];

    setSavingEdit(true);
    const productPath = `products/${editingItem.id}`;
    try {
      await updateDoc(doc(db, 'products', editingItem.id), {
        title: trimmedTitle,
        price: Math.round(numericPrice),
        categoryId: matchedCat.id,
        categoryName: matchedCat.name,
        condition: editCondition,
        stock: numericStock,
        description: trimmedDesc,
      });
      setListings((prev) =>
        prev.map((p) =>
          p.id === editingItem.id
            ? {
                ...p,
                title: trimmedTitle,
                price: Math.round(numericPrice),
                categoryId: matchedCat.id,
                categoryName: matchedCat.name,
                condition: editCondition,
                stock: numericStock,
                description: trimmedDesc,
              }
            : p,
        ),
      );
      setHighlightedId(editingItem.id);
      setEditingItem(null);
    } catch (err) {
      setEditError('Не удалось сохранить изменения.');
      setEditShakeTick((n) => n + 1);
      try {
        handleFirestoreError(err, OperationType.UPDATE, productPath);
      } catch {
        // Error surfaced cleanly via editError
      }
    } finally {
      setSavingEdit(false);
    }
  };

  const handleExtend14Days = async (item: Product) => {
    if (!user) return;
    setBusyId(item.id);
    setError(null);
    const nextExpiry = create14DayExpiryDate();
    const productPath = `products/${item.id}`;
    try {
      await updateDoc(doc(db, 'products', item.id), {
        expiresAt: Timestamp.fromDate(nextExpiry),
      });
      setListings((prev) =>
        prev.map((p) =>
          p.id === item.id ? {...p, expiresAt: nextExpiry.toISOString()} : p,
        ),
      );
    } catch (err) {
      setError('Не удалось продлить срок объявления');
      try {
        handleFirestoreError(err, OperationType.UPDATE, productPath);
      } catch {
        // Surfaced via error state
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleActive = async (item: Product) => {
    if (!user || !item.is_active) return;
    setBusyId(item.id);
    setError(null);
    const productPath = `products/${item.id}`;
    try {
      await updateDoc(doc(db, 'products', item.id), {
        is_active: false,
      });
      setListings((prev) =>
        prev.map((p) => (p.id === item.id ? {...p, is_active: false} : p)),
      );
    } catch (err) {
      setError('Не удалось снять объявление с публикации');
      try {
        handleFirestoreError(err, OperationType.UPDATE, productPath);
      } catch {
        // Surfaced via error state
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: Product) => {
    if (!user) return;
    setBusyId(item.id);
    setError(null);
    const productPath = `products/${item.id}`;
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'products', item.id, 'private', 'contact'));
      batch.delete(doc(db, 'products', item.id));
      await batch.commit();
      setListings((prev) => prev.filter((p) => p.id !== item.id));
      setConfirmDeleteId(null);
    } catch (err) {
      setError('Не удалось удалить объявление');
      try {
        handleFirestoreError(err, OperationType.DELETE, productPath);
      } catch {
        // Surfaced via error state
      }
    } finally {
      setBusyId(null);
    }
  };

  if (!authReady) {
    return (
      <div className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-10">
        <ShimmerBlock className="h-52 rounded-3xl border border-slate-200 dark:border-slate-800" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-lg w-full mx-auto px-4 sm:px-6 py-12">
        <motion.div
          variants={scaleIn}
          initial="hidden"
          animate="visible"
          className="season-card rounded-3xl border p-8 text-center space-y-5"
        >
          <div className="mx-auto w-12 h-12 rounded-2xl bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center">
            <UserPlus className="w-6 h-6" aria-hidden="true" />
          </div>
          <h1 className="font-display text-2xl font-extrabold text-slate-900 dark:text-slate-50">
            Мои объявления
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Войдите в свой аккаунт, чтобы просматривать, редактировать, продлевать и удалять
            свои объявления.
          </p>
          <MotionButton
            type="button"
            disabled={authBusy}
            onClick={() => openAuthModal('login')}
            className="w-full rounded-full bg-[var(--brand-solid)] hover:bg-[var(--brand-solid-hover)] disabled:opacity-60 text-white font-semibold text-sm py-3.5 px-6 transition-colors cursor-pointer"
          >
            Войти или зарегистрироваться
          </MotionButton>
        </motion.div>
      </div>
    );
  }

  return (
    <motion.div
      variants={fadeUpCompact}
      initial="hidden"
      animate="visible"
      className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-8 space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50">
            Мои объявления
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Управляйте вашими товарами — каждое объявление действует 14 дней с возможностью
            продления.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <MotionButton
            type="button"
            onClick={() => void loadMyListings()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] hover:border-[var(--brand)]/40 hover:bg-[var(--brand-soft)] px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:text-[var(--brand)] transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-[var(--brand)]' : ''}`} />
            <span>Обновить</span>
          </MotionButton>

          <motion.div whileHover={hoverButton(canHover)} whileTap={tapScale} transition={SPRINGS.snappy}>
            <Link
              to="/sell"
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--brand-solid)] hover:bg-[var(--brand-solid-hover)] text-white font-semibold text-sm px-5 py-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Подать объявление</span>
            </Link>
          </motion.div>
        </div>
      </div>

      <AnimatePresence>
        {error && (
          <motion.div
            variants={fadeIn}
            initial="hidden"
            animate="visible"
            exit="exit"
            role="alert"
            className="rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300"
          >
            {error}
          </motion.div>
        )}
      </AnimatePresence>

      {loading ? (
        <div className="space-y-4">
          {Array.from({length: 3}).map((_, idx) => (
            <ShimmerBlock
              key={idx}
              className="h-36 rounded-2xl border border-slate-200 dark:border-slate-800"
            />
          ))}
        </div>
      ) : listings.length === 0 ? (
        <EmptyState
          icon="box"
          title="У вас пока нет объявлений"
          description="Разместите свой первый товар на MyBazar — после быстрой проверки он появится в общем списке на 14 дней."
          actionLabel="Подать объявление"
          actionTo="/sell"
        />
      ) : (
        <motion.div
          variants={stagger(0.05)}
          initial="hidden"
          animate="visible"
          className="space-y-4"
        >
          <AnimatePresence mode="popLayout">
            {listings.map((item, idx) => {
              const safeImg = sanitizeImageUrl(item.imageUrl);
              const expired = isProductExpired(item);
              const remainingDays = getRemainingListingDays(item);
              const isBusy = busyId === item.id;
              const expiryFormatted = item.expiresAt
                ? new Date(item.expiresAt).toLocaleDateString('ru-RU')
                : null;

              const isHighlighted = highlightedId === item.id;

              return (
                <motion.article
                  key={item.id}
                  layout
                  variants={idx < 12 ? staggerItem : undefined}
                  exit={{opacity: 0, x: 48, transition: {duration: 0.2}}}
                  className={`season-card relative rounded-2xl border p-4 sm:p-5 flex flex-col lg:flex-row gap-5 items-start transition-colors duration-300 ${
                    isHighlighted
                      ? 'border-[var(--brand)] ring-4 ring-[var(--brand)]/20'
                      : ''
                  }`}
                >
                  <Link
                    to={`/product/${encodeURIComponent(item.id)}`}
                    className="w-full lg:w-44 aspect-[4/3] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700 overflow-hidden flex items-center justify-center shrink-0"
                  >
                    {safeImg ? (
                      <FadeImage
                        src={safeImg}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Package className="w-8 h-8 text-slate-400" aria-hidden="true" />
                    )}
                  </Link>

                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      {!item.is_active ? (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-400 transition-colors">
                          <ModerationPulseDot pulse={idx < 2} />
                          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>На проверке модератором</span>
                        </span>
                      ) : expired ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-red-600 dark:text-red-400 transition-colors">
                          <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Срок 14 дней истёк</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400 transition-colors">
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Опубликовано · осталось {remainingDays} дн.</span>
                        </span>
                      )}
                      {expiryFormatted && (
                        <span className="text-slate-400 dark:text-slate-500 tabular-nums">
                          до {expiryFormatted}
                        </span>
                      )}
                      <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">{item.categoryName}</span>
                      <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {item.condition === 'new' ? 'Новый' : 'Б/у'}
                      </span>
                      <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span
                        className={`font-medium ${
                          item.stock > 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {item.stock > 0 ? `Остаток: ${item.stock} шт.` : 'Распродано'}
                      </span>
                    </div>

                    <Link
                      to={`/product/${encodeURIComponent(item.id)}`}
                      className="block font-display text-lg font-bold text-slate-900 dark:text-slate-100 hover:text-[var(--brand)] transition-colors truncate"
                    >
                      {item.title}
                    </Link>

                    <p className="font-display text-xl font-extrabold text-[var(--brand)] tabular-nums">
                      {formatUzs(item.price)}
                    </p>

                    <p className="text-sm text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                      {item.description}
                    </p>
                  </div>

                  <div className="w-full lg:w-auto flex flex-wrap lg:flex-col gap-2 shrink-0 pt-2 lg:pt-0">
                    <MotionButton
                      type="button"
                      disabled={isBusy}
                      onClick={() => startEditing(item)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[var(--brand)]/50 hover:bg-[var(--brand-soft)] px-4 py-2 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 hover:text-[var(--brand)] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Редактировать</span>
                    </MotionButton>

                    <MotionButton
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleExtend14Days(item)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--brand-soft)] hover:bg-[var(--brand-solid)] text-[var(--brand)] hover:text-white px-4 py-2 text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Продлить 14 дн.</span>
                    </MotionButton>

                    {item.is_active && (
                      <MotionButton
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleActive(item)}
                        className="inline-flex items-center justify-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-4 py-2 text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        <span>Снять с показа</span>
                      </MotionButton>
                    )}

                    {confirmDeleteId === item.id ? (
                      <div className="flex items-center gap-1.5">
                        <MotionButton
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDelete(item)}
                          className="flex-1 inline-flex items-center justify-center gap-1 rounded-full bg-red-600 hover:bg-red-700 text-white px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Подтвердить
                        </MotionButton>
                        <MotionButton
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(null)}
                          aria-label="Отмена удаления"
                          className="p-2 rounded-full border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </MotionButton>
                      </div>
                    ) : (
                      <MotionButton
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteId(item.id)}
                        className="inline-flex items-center justify-center gap-1.5 rounded-full border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-950/70 px-4 py-2 text-xs sm:text-sm font-semibold text-red-700 dark:text-red-300 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Удалить</span>
                      </MotionButton>
                    )}
                  </div>
                </motion.article>
              );
            })}
          </AnimatePresence>
        </motion.div>
      )}

      {/* Edit Listing Right Slide-Over Panel (#117) */}
      <AnimatePresence>
        {editingItem && (
          <div
            className="fixed inset-0 z-50 flex justify-end"
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-listing-title"
          >
            <motion.div
              variants={fadeIn}
              initial="hidden"
              animate="visible"
              exit="exit"
              className="fixed inset-0 bg-slate-900/45 dark:bg-black/65 backdrop-blur-sm"
              onClick={() => setEditingItem(null)}
            />
            <motion.div
              variants={shouldReduceMotion ? fadeIn : slideOverRight}
              initial="hidden"
              animate="visible"
              exit="exit"
              className="relative z-10 w-full max-w-lg h-full border-l border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] p-6 sm:p-7 shadow-2xl overflow-y-auto"
            >
              <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
                <h2
                  id="edit-listing-title"
                  className="font-display text-lg font-extrabold text-slate-900 dark:text-slate-50"
                >
                  Редактировать объявление
                </h2>
                <MotionButton
                  type="button"
                  onClick={() => setEditingItem(null)}
                  aria-label="Закрыть окно редактирования"
                  className="p-2 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </MotionButton>
              </div>

              <motion.form
                key={editShakeTick}
                animate={editShakeTick > 0 ? shakeX : undefined}
                onSubmit={handleSaveEdit}
                className="mt-5 space-y-4"
              >
                <div>
                  <label
                    htmlFor="edit-title"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Название
                  </label>
                  <input
                    id="edit-title"
                    type="text"
                    required
                    minLength={3}
                    maxLength={120}
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-[var(--brand)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/15"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="edit-category"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Категория
                    </label>
                    <CustomSelect
                      id="edit-category"
                      value={editCategory}
                      onChange={setEditCategory}
                      ariaLabel="Категория"
                      variant="field"
                      options={categories.map((c) => ({
                        value: c.id,
                        label: c.name,
                      }))}
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="edit-price"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Цена, сум (шаг 1 000)
                    </label>
                    <input
                      id="edit-price"
                      type="number"
                      required
                      min={1000}
                      step={1000}
                      inputMode="numeric"
                      value={editPrice}
                      onChange={(e) => setEditPrice(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-[var(--brand)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/15 tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  {(['new', 'used'] as const).map((cond) => {
                    const active = editCondition === cond;
                    return (
                      <MotionButton
                        key={cond}
                        type="button"
                        whileHover={undefined}
                        onClick={() => setEditCondition(cond)}
                        className={`relative rounded-xl border px-3 py-2 text-sm font-semibold transition-colors cursor-pointer overflow-hidden ${
                          active
                            ? 'border-[var(--brand)] text-[var(--brand)]'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="edit-condition-pill"
                            transition={SPRINGS.snappy}
                            className="absolute inset-0 bg-[var(--brand-soft)]"
                          />
                        )}
                        <span className="relative z-10">{cond === 'new' ? 'Новый' : 'Б/у'}</span>
                      </MotionButton>
                    );
                  })}
                </div>

                <div>
                  <label
                    htmlFor="edit-stock"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Количество, шт. (0 — распродано)
                  </label>
                  <input
                    id="edit-stock"
                    type="number"
                    required
                    min={0}
                    max={100000}
                    step={1}
                    inputMode="numeric"
                    value={editStock}
                    onChange={(e) => setEditStock(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-[var(--brand)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/15 tabular-nums"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-description"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Описание
                  </label>
                  <textarea
                    id="edit-description"
                    required
                    minLength={10}
                    maxLength={3000}
                    rows={4}
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-[var(--brand)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/15"
                  />
                </div>

                <AnimatePresence>
                  {editError && (
                    <motion.p
                      variants={fadeIn}
                      initial="hidden"
                      animate="visible"
                      exit="exit"
                      role="alert"
                      className="text-xs font-medium text-red-600 dark:text-red-400"
                    >
                      {editError}
                    </motion.p>
                  )}
                </AnimatePresence>

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <MotionButton
                    type="button"
                    onClick={() => setEditingItem(null)}
                    className="rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-5 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Отмена
                  </MotionButton>
                  <MotionButton
                    type="submit"
                    disabled={savingEdit}
                    className="inline-flex items-center gap-2 rounded-full bg-[var(--brand-solid)] hover:bg-[var(--brand-solid-hover)] disabled:opacity-60 text-white px-6 py-2.5 text-sm font-semibold cursor-pointer"
                  >
                    {savingEdit && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                    <span>{savingEdit ? 'Сохранение...' : 'Сохранить'}</span>
                  </MotionButton>
                </div>
              </motion.form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
