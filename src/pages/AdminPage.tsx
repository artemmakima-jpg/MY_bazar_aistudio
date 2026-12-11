import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Check,
  Crown,
  Eye,
  Flower2,
  Ghost,
  Layers,
  Loader2,
  Lock,
  Package,
  Palette,
  Phone,
  RefreshCw,
  ShieldCheck,
  Snowflake,
  Sun,
  Trash2,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import {AnimatePresence, motion, useInView, useReducedMotion} from 'motion/react';
import {useCallback, useEffect, useRef, useState, type FormEvent} from 'react';
import {EmptyState} from '../components/EmptyState';
import {
  CopyButton,
  FadeImage,
  MotionButton,
  ShimmerBlock,
  SlidingValue,
  WordRevealHeading,
} from '../components/MotionPrimitives';
import {useAuth} from '../context/AuthContext';
import {useCatalog} from '../context/CatalogContext';
import {SITE_STYLES, useTheme, type SiteStyle} from '../context/ThemeContext';
import {
  db,
  emailToAdminId,
  handleFirestoreError,
  OperationType,
  OWNER_EMAIL,
} from '../firebase';
import {
  SPRINGS,
  VIEWPORT_ONCE,
  fadeIn,
  fadeUp,
  fadeUpCompact,
  scaleIn,
  shakeX,
  stagger,
  staggerItem,
  useCanHover,
} from '../lib/motion';
import type {AdminMember, AdminModerationProduct} from '../types/marketplace';
import {formatUzs, sanitizeImageUrl} from '../utils/format';
import {create14DayExpiryDate, mapFirestoreProduct} from '../utils/firestoreProducts';

const HIGHLIGHT_LISTING_KEY = 'mybazar_highlighted_listing_id';

function QueuePulseDot() {
  const shouldReduceMotion = useReducedMotion();
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, {amount: 0.2});

  return (
    <span ref={ref} className="relative inline-flex w-2.5 h-2.5 shrink-0" aria-hidden="true">
      {!shouldReduceMotion && inView && (
        <motion.span
          animate={{scale: [1, 1.85], opacity: [0.65, 0]}}
          transition={{duration: 1.4, repeat: Infinity, ease: 'easeOut'}}
          className="absolute inset-0 rounded-full bg-red-500"
        />
      )}
      <span className="relative w-2.5 h-2.5 rounded-full bg-red-500" />
    </span>
  );
}

function renderSeasonIcon(styleId: SiteStyle) {
  const cls = 'w-5 h-5 shrink-0';
  switch (styleId) {
    case 'winter':
      return <Snowflake className={cls} aria-hidden="true" />;
    case 'halloween':
      return <Ghost className={cls} aria-hidden="true" />;
    case 'summer':
      return <Sun className={cls} aria-hidden="true" />;
    case 'spring':
      return <Flower2 className={cls} aria-hidden="true" />;
    case 'default':
    default:
      return <Layers className={cls} aria-hidden="true" />;
  }
}

export function AdminPage() {
  const {user, authReady, authBusy, isOwner, isAdmin, authError, signInWithGoogle, signOutUser} =
    useAuth();
  const {refreshCategories} = useCatalog();
  const {
    savedSiteStyle,
    previewStyle,
    setPreviewStyle,
    isPreviewingStyle,
    updateSiteStyle,
    savingSiteStyle,
  } = useTheme();
  const canHover = useCanHover();
  const shouldReduceMotion = useReducedMotion();

  const [pendingItems, setPendingItems] = useState<AdminModerationProduct[]>([]);
  const [loadingQueue, setLoadingQueue] = useState(false);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [exitDirections, setExitDirections] = useState<Record<string, 'approve' | 'reject'>>({});

  const [admins, setAdmins] = useState<AdminMember[]>([]);
  const [loadingAdmins, setLoadingAdmins] = useState(false);
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [adminActionError, setAdminActionError] = useState<string | null>(null);
  const [savingAdmin, setSavingAdmin] = useState(false);
  const [adminShakeTick, setAdminShakeTick] = useState(0);
  const [loginShakeTick, setLoginShakeTick] = useState(0);

  const [styleError, setStyleError] = useState<string | null>(null);
  const [styleSavedNotice, setStyleSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (authError) {
      setLoginShakeTick((n) => n + 1);
    }
  }, [authError]);

  useEffect(() => {
    return () => {
      setPreviewStyle(null);
    };
  }, [setPreviewStyle]);

  const loadAdmins = useCallback(async () => {
    if (!isOwner) return;
    setLoadingAdmins(true);
    setAdminActionError(null);
    const path = 'admins';
    try {
      const q = query(collection(db, path), limit(50));
      const snap = await getDocs(q);
      const list: AdminMember[] = snap.docs.map((docSnap) => {
        const data = docSnap.data();
        const createdAt =
          data.createdAt instanceof Timestamp
            ? data.createdAt.toDate().toISOString()
            : undefined;
        return {
          id: docSnap.id,
          email: typeof data.email === 'string' ? data.email : docSnap.id,
          addedBy: typeof data.addedBy === 'string' ? data.addedBy : '',
          createdAt,
        };
      });
      setAdmins(list);
    } catch (err) {
      setAdminActionError('Не удалось загрузить список администраторов');
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch {
        // Surfaced via adminActionError
      }
    } finally {
      setLoadingAdmins(false);
    }
  }, [isOwner]);

  const loadModerationQueue = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingQueue(true);
    setQueueError(null);
    const path = 'products';
    try {
      const q = query(
        collection(db, path),
        where('is_active', '==', false),
        limit(50),
      );
      const snap = await getDocs(q);
      const candidates = snap.docs
        .map((docSnap) => mapFirestoreProduct(docSnap.id, docSnap.data()))
        .filter((p) => p.hasSellerPhone);

      const hydrated: AdminModerationProduct[] = [];
      for (const item of candidates) {
        let phoneText = '';
        try {
          const contactSnap = await getDoc(
            doc(db, 'products', item.id, 'private', 'contact'),
          );
          if (contactSnap.exists()) {
            const cData = contactSnap.data();
            phoneText =
              typeof cData.seller_phone === 'string' ? cData.seller_phone : '';
          }
        } catch {
          phoneText = '';
        }

        if (phoneText.trim().length > 0) {
          hydrated.push({
            ...item,
            is_active: false,
            seller_phone: phoneText,
          });
        }
      }

      hydrated.sort((a, b) => {
        const tA = a.createdAt ? Date.parse(a.createdAt) : 0;
        const tB = b.createdAt ? Date.parse(b.createdAt) : 0;
        return tB - tA;
      });
      setPendingItems(hydrated);
    } catch (err) {
      setQueueError('Не удалось загрузить раздел «На проверке»');
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch {
        // Surfaced via queueError
      }
    } finally {
      setLoadingQueue(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (authReady && isAdmin) {
      void loadModerationQueue();
    }
    if (authReady && isOwner) {
      void loadAdmins();
    }
  }, [authReady, isAdmin, isOwner, loadModerationQueue, loadAdmins]);

  const handlePreviewSiteStyle = (nextStyle: SiteStyle) => {
    if (!isAdmin || savingSiteStyle) return;
    setStyleError(null);
    setStyleSavedNotice(null);
    if (nextStyle === savedSiteStyle) {
      setPreviewStyle(null);
    } else {
      setPreviewStyle(nextStyle);
    }
  };

  const handleApplySiteStyle = async () => {
    if (!isAdmin || savingSiteStyle || !previewStyle || previewStyle === savedSiteStyle) return;
    setStyleError(null);
    setStyleSavedNotice(null);
    const meta = SITE_STYLES.find((s) => s.id === previewStyle);
    try {
      await updateSiteStyle(previewStyle);
      setStyleSavedNotice(`Стиль «${meta?.label ?? previewStyle}» применён для всех посетителей.`);
      window.setTimeout(() => setStyleSavedNotice(null), 3000);
    } catch {
      setStyleError('Не удалось сохранить стиль сайта. Проверьте права доступа.');
    }
  };

  const handleCancelPreview = () => {
    setStyleError(null);
    setPreviewStyle(null);
  };

  const handleAddAdmin = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !isOwner) return;
    setAdminActionError(null);

    const normalizedEmail = newAdminEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setAdminActionError('Введите корректный Gmail или email адрес');
      setAdminShakeTick((n) => n + 1);
      return;
    }
    if (normalizedEmail === OWNER_EMAIL) {
      setAdminActionError('Этот email уже является владельцем сайта');
      setAdminShakeTick((n) => n + 1);
      return;
    }

    const adminId = emailToAdminId(normalizedEmail);
    setSavingAdmin(true);
    try {
      await setDoc(doc(db, 'admins', adminId), {
        email: normalizedEmail,
        addedBy: user.uid,
        createdAt: serverTimestamp(),
      });
      setNewAdminEmail('');
      await loadAdmins();
    } catch (err) {
      setAdminActionError('Не удалось добавить администратора');
      setAdminShakeTick((n) => n + 1);
      try {
        handleFirestoreError(err, OperationType.CREATE, `admins/${adminId}`);
      } catch {
        // Surfaced via adminActionError
      }
    } finally {
      setSavingAdmin(false);
    }
  };

  const handleRemoveAdmin = async (adminId: string) => {
    if (!isOwner) return;
    setAdminActionError(null);
    try {
      await deleteDoc(doc(db, 'admins', adminId));
      setAdmins((prev) => prev.filter((a) => a.id !== adminId));
    } catch (err) {
      setAdminActionError('Не удалось удалить администратора');
      try {
        handleFirestoreError(err, OperationType.DELETE, `admins/${adminId}`);
      } catch {
        // Surfaced via adminActionError
      }
    }
  };

  const handleModerate = async (
    item: AdminModerationProduct,
    action: 'approve' | 'reject',
  ) => {
    if (!isAdmin) return;
    setProcessingId(item.id);
    setQueueError(null);

    try {
      const batch = writeBatch(db);
      const productRef = doc(db, 'products', item.id);

      if (action === 'approve') {
        batch.update(productRef, {
          is_active: true,
          categoryId: item.categoryId,
          categoryName: item.categoryName,
          expiresAt: Timestamp.fromDate(create14DayExpiryDate()),
        });

        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `products/${item.id}`);
        }

        try {
          window.sessionStorage.setItem(HIGHLIGHT_LISTING_KEY, item.id);
        } catch {
          // Ignore restricted sessionStorage
        }
        setExitDirections((prev) => ({...prev, [item.id]: 'approve'}));
        window.setTimeout(() => {
          setPendingItems((prev) => prev.filter((p) => p.id !== item.id));
        }, shouldReduceMotion ? 0 : 120);
        void refreshCategories();
      } else {
        const contactRef = doc(db, 'products', item.id, 'private', 'contact');
        batch.delete(contactRef);
        batch.delete(productRef);

        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `products/${item.id}`);
        }

        setExitDirections((prev) => ({...prev, [item.id]: 'reject'}));
        window.setTimeout(() => {
          setPendingItems((prev) => prev.filter((p) => p.id !== item.id));
        }, shouldReduceMotion ? 0 : 120);
      }
    } catch {
      setQueueError('Не удалось обновить статус объявления');
    } finally {
      setProcessingId(null);
    }
  };

  if (!authReady) {
    return (
      <div className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-12">
        <ShimmerBlock className="h-64 rounded-3xl border border-slate-200 dark:border-slate-800" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-md w-full mx-auto px-4 sm:px-6 py-12">
        <motion.div
          key={`admin-login-${loginShakeTick}`}
          variants={scaleIn}
          initial="hidden"
          animate={loginShakeTick > 0 && !shouldReduceMotion ? {...shakeX, opacity: 1, scale: 1} : 'visible'}
          className="season-card rounded-3xl border p-7 sm:p-8 space-y-5 text-center"
        >
          <div className="mx-auto w-12 h-12 rounded-2xl bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center">
            <Lock className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-extrabold text-slate-900 dark:text-slate-50">
              Панель администратора
            </h1>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Войдите через Google-аккаунт владельца ({OWNER_EMAIL}) или назначенного
              администратора.
            </p>
          </div>
          <AnimatePresence>
            {authError && (
              <motion.p
                variants={fadeIn}
                initial="hidden"
                animate="visible"
                exit="exit"
                role="alert"
                className="text-sm text-red-600 dark:text-red-400"
              >
                {authError}
              </motion.p>
            )}
          </AnimatePresence>
          <MotionButton
            type="button"
            disabled={authBusy}
            onClick={() => void signInWithGoogle()}
            className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[var(--brand-solid)] hover:bg-[var(--brand-solid-hover)] disabled:opacity-60 text-white font-semibold text-sm py-3 transition-colors cursor-pointer"
          >
            {authBusy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            <span>{authBusy ? 'Вход...' : 'Войти через Google'}</span>
          </MotionButton>
        </motion.div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="max-w-md w-full mx-auto px-4 sm:px-6 py-12">
        <motion.div
          variants={scaleIn}
          initial="hidden"
          animate="visible"
          className="season-card rounded-3xl border p-7 sm:p-8 space-y-4 text-center"
        >
          <div className="mx-auto w-12 h-12 rounded-2xl bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 flex items-center justify-center">
            <Lock className="w-5 h-5" aria-hidden="true" />
          </div>
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-50">
            Доступ ограничен
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Аккаунт <strong className="text-slate-900 dark:text-slate-100">{user.email}</strong>{' '}
            не имеет прав администратора. Обратитесь к владельцу площадки.
          </p>
          <MotionButton
            type="button"
            onClick={() => void signOutUser()}
            className="rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-6 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            Сменить аккаунт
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
      className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-8 space-y-10"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--brand)]">
            {isOwner ? (
              <>
                <Crown className="w-4 h-4" aria-hidden="true" />
                <span>Владелец-админ · {user.email}</span>
              </>
            ) : (
              <>
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                <span>Администратор · {user.email}</span>
              </>
            )}
          </div>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50">
            Админ-панель MyBazar
          </h1>
        </div>

        <div className="flex items-center gap-3">
          <MotionButton
            type="button"
            onClick={() => {
              void loadModerationQueue();
              if (isOwner) void loadAdmins();
            }}
            disabled={loadingQueue}
            className="inline-flex items-center gap-2 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loadingQueue ? 'animate-spin' : ''}`} />
            <span>Обновить</span>
          </MotionButton>
        </div>
      </div>

      {/* Site Seasonal Style Selector with local preview before Apply */}
      <motion.section
        variants={fadeUp}
        initial="hidden"
        whileInView="visible"
        viewport={VIEWPORT_ONCE}
        aria-labelledby="site-style-heading"
        className="season-card rounded-3xl border p-6 sm:p-7 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--brand)] mb-1">
              <Palette className="w-4 h-4" aria-hidden="true" />
              <span>Оформление витрины</span>
            </div>
            <WordRevealHeading
              id="site-style-heading"
              text="Стиль сайта"
              className="font-display text-xl font-bold text-slate-900 dark:text-slate-50"
            />
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Нажмите на любой из 5 сезонных стилей для локального предпросмотра — после кнопки
              «Применить» он сохранится для всех посетителей.
            </p>
          </div>
          {savingSiteStyle && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--brand)]">
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              <span>Сохранение стиля...</span>
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {SITE_STYLES.map((styleOption) => {
            const active = (previewStyle ?? savedSiteStyle) === styleOption.id;
            const isPreviewCard =
              previewStyle === styleOption.id && previewStyle !== savedSiteStyle;
            const isLiveCard = savedSiteStyle === styleOption.id;
            return (
              <motion.button
                key={styleOption.id}
                type="button"
                disabled={savingSiteStyle}
                onClick={() => handlePreviewSiteStyle(styleOption.id)}
                aria-pressed={active}
                whileHover={canHover && !savingSiteStyle ? {y: -3} : undefined}
                whileTap={{scale: 0.98}}
                transition={SPRINGS.snappy}
                className={`group relative text-left rounded-2xl border p-4 transition-colors cursor-pointer disabled:opacity-60 flex flex-col justify-between gap-3 ${
                  active
                    ? 'border-[var(--brand)] bg-[var(--brand-soft)] ring-2 ring-[var(--brand)]/20'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-white dark:hover:bg-slate-900'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0 shadow-xs"
                    style={{backgroundColor: styleOption.swatches[0]}}
                  >
                    {renderSeasonIcon(styleOption.id)}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {isPreviewCard ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--brand-solid)] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                        <Eye className="w-3 h-3" aria-hidden="true" />
                        <span>Предпросмотр</span>
                      </span>
                    ) : isLiveCard && isPreviewingStyle ? (
                      <span className="inline-flex items-center rounded-full border border-slate-300 dark:border-slate-600 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Сейчас на сайте
                      </span>
                    ) : null}
                    <AnimatePresence>
                      {active && !isPreviewCard && (
                        <motion.span
                          initial={{scale: 0.5, opacity: 0}}
                          animate={{scale: 1, opacity: 1}}
                          exit={{scale: 0.5, opacity: 0}}
                          transition={SPRINGS.bouncy}
                          className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[var(--brand-solid)] text-white shrink-0"
                        >
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </div>
                </div>

                <div>
                  <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    {styleOption.label}
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {styleOption.description}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 pt-1" aria-hidden="true">
                  {styleOption.swatches.map((hex, i) => (
                    <span
                      key={i}
                      className="w-4 h-4 rounded-full border border-black/10 dark:border-white/15"
                      style={{backgroundColor: hex}}
                    />
                  ))}
                </div>
              </motion.button>
            );
          })}
        </div>

        <AnimatePresence>
          {isPreviewingStyle && previewStyle && (
            <motion.div
              variants={fadeIn}
              initial="hidden"
              animate="visible"
              exit="exit"
              role="region"
              aria-label="Панель предпросмотра стиля"
              className="rounded-2xl border border-[var(--brand)]/40 bg-[var(--brand-soft)] px-4 py-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start sm:items-center gap-2.5 text-sm">
                <Eye className="w-4 h-4 text-[var(--brand)] shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
                <div>
                  <span className="font-bold text-slate-900 dark:text-slate-50">Предпросмотр:</span>{' '}
                  <span className="text-slate-700 dark:text-slate-200">
                    стиль «{SITE_STYLES.find((s) => s.id === previewStyle)?.label ?? previewStyle}»
                    виден только вам и ещё не применён для посетителей.
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2.5 shrink-0 self-end sm:self-auto">
                <MotionButton
                  type="button"
                  disabled={savingSiteStyle}
                  onClick={handleCancelPreview}
                  className="rounded-full border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-4 py-2 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                >
                  Отмена
                </MotionButton>
                <MotionButton
                  type="button"
                  disabled={savingSiteStyle}
                  onClick={() => void handleApplySiteStyle()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--brand-solid)] hover:bg-[var(--brand-solid-hover)] disabled:opacity-60 px-5 py-2 text-xs sm:text-sm font-semibold text-white transition-colors cursor-pointer"
                >
                  {savingSiteStyle ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{savingSiteStyle ? 'Применение...' : 'Применить'}</span>
                </MotionButton>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {styleSavedNotice && (
            <motion.p
              variants={fadeIn}
              initial="hidden"
              animate="visible"
              exit="exit"
              role="status"
              className="text-xs font-semibold text-emerald-700 dark:text-emerald-400"
            >
              {styleSavedNotice}
            </motion.p>
          )}
          {styleError && (
            <motion.p
              variants={fadeIn}
              initial="hidden"
              animate="visible"
              exit="exit"
              role="alert"
              className="text-xs font-semibold text-red-600 dark:text-red-400"
            >
              {styleError}
            </motion.p>
          )}
        </AnimatePresence>
      </motion.section>

      {/* Owner-only Admin Management */}
      {isOwner && (
        <motion.section
          variants={fadeUp}
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_ONCE}
          aria-labelledby="admins-heading"
          className="season-card rounded-3xl border p-6 sm:p-7 space-y-5"
        >
          <div>
            <WordRevealHeading
              id="admins-heading"
              text="Управление администраторами"
              className="font-display text-xl font-bold text-slate-900 dark:text-slate-50"
            />
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Как владелец ({OWNER_EMAIL}), вы можете назначать и удалять администраторов по
              их Gmail.
            </p>
          </div>

          <motion.form
            key={adminShakeTick}
            animate={adminShakeTick > 0 ? shakeX : undefined}
            onSubmit={handleAddAdmin}
            className="flex flex-col sm:flex-row gap-3"
          >
            <input
              type="email"
              required
              value={newAdminEmail}
              onChange={(e) => setNewAdminEmail(e.target.value)}
              placeholder="Введите Gmail нового администратора..."
              aria-label="Gmail нового администратора"
              className="flex-1 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[var(--brand)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/15"
            />
            <MotionButton
              type="submit"
              disabled={savingAdmin}
              className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--brand-solid)] hover:bg-[var(--brand-solid-hover)] disabled:opacity-60 text-white font-semibold text-sm px-6 py-2.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {savingAdmin ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <UserPlus className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{savingAdmin ? 'Добавление...' : 'Добавить админа'}</span>
            </MotionButton>
          </motion.form>

          <AnimatePresence>
            {adminActionError && (
              <motion.p
                variants={fadeIn}
                initial="hidden"
                animate="visible"
                exit="exit"
                role="alert"
                className="text-sm text-red-600 dark:text-red-400"
              >
                {adminActionError}
              </motion.p>
            )}
          </AnimatePresence>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-4 py-3 bg-slate-50/70 dark:bg-slate-900/70 flex items-center justify-between gap-4 text-sm">
              <div className="flex items-center gap-2.5 min-w-0">
                <Crown className="w-4 h-4 text-[var(--brand)] shrink-0" aria-hidden="true" />
                <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {OWNER_EMAIL}
                </span>
              </div>
              <span className="text-xs font-semibold text-[var(--brand)] shrink-0">Владелец</span>
            </div>

            {loadingAdmins ? (
              <div className="px-4 py-4 text-sm text-slate-500 dark:text-slate-400">
                Загрузка списка администраторов...
              </div>
            ) : admins.length === 0 ? (
              <div className="px-4 py-4 text-sm text-slate-500 dark:text-slate-400">
                Дополнительные администраторы пока не назначены.
              </div>
            ) : (
              <motion.div
                variants={stagger(0.05)}
                initial="hidden"
                animate="visible"
                className="divide-y divide-slate-100 dark:divide-slate-800"
              >
                {admins.map((admin, idx) => (
                  <motion.div
                    key={admin.id}
                    variants={idx < 12 ? staggerItem : undefined}
                    className="px-4 py-3 bg-white dark:bg-[#111827] [@media(hover:hover)]:hover:bg-slate-50/80 dark:[@media(hover:hover)]:hover:bg-slate-800/40 transition-colors flex items-center justify-between gap-4 text-sm"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                        {admin.email}
                      </span>
                    </div>
                    <MotionButton
                      type="button"
                      onClick={() => void handleRemoveAdmin(admin.id)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-950/70 px-3.5 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Удалить</span>
                    </MotionButton>
                  </motion.div>
                ))}
              </motion.div>
            )}
          </div>
        </motion.section>
      )}

      {/* Moderation Queue: На проверке */}
      <motion.section
        variants={fadeUp}
        initial="hidden"
        whileInView="visible"
        viewport={VIEWPORT_ONCE}
        aria-labelledby="moderation-heading"
        className="space-y-5 overflow-x-clip"
      >
        <div className="flex items-center justify-between">
          <h2
            id="moderation-heading"
            className="font-display text-xl font-bold text-slate-900 dark:text-slate-50 inline-flex items-center gap-2.5"
          >
            <WordRevealHeading text="На проверке" as="span" className="inline" />
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <span>(</span>
              <SlidingValue value={pendingItems.length} />
              <span>)</span>
              {pendingItems.length > 0 && <QueuePulseDot />}
            </span>
          </h2>
        </div>

        <AnimatePresence>
          {queueError && (
            <motion.div
              variants={fadeIn}
              initial="hidden"
              animate="visible"
              exit="exit"
              role="alert"
              className="rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300"
            >
              {queueError}
            </motion.div>
          )}
        </AnimatePresence>

        {loadingQueue ? (
          <div className="space-y-4">
            {Array.from({length: 3}).map((_, idx) => (
              <ShimmerBlock
                key={idx}
                className="h-36 rounded-2xl border border-slate-200 dark:border-slate-800"
              />
            ))}
          </div>
        ) : pendingItems.length === 0 ? (
          <EmptyState
            icon="box"
            title="Нет объявлений на проверке"
            description="Новые объявления от пользователей со статусом ожидания и телефоном продавца появятся в этом разделе."
            actionLabel="Обновить список"
            onAction={() => void loadModerationQueue()}
          />
        ) : (
          <motion.div
            variants={stagger(0.05)}
            initial="hidden"
            animate="visible"
            className="space-y-4"
          >
            <AnimatePresence mode="popLayout">
              {pendingItems.map((item, idx) => {
                const safeImg = sanitizeImageUrl(item.imageUrl);
                const busy = processingId === item.id;
                const exitDir = exitDirections[item.id];
                const flashColor =
                  exitDir === 'approve'
                    ? 'bg-emerald-500/15'
                    : exitDir === 'reject'
                      ? 'bg-red-500/15'
                      : '';
                return (
                  <motion.article
                    key={item.id}
                    layout={!shouldReduceMotion}
                    variants={idx < 12 ? staggerItem : undefined}
                    whileHover={canHover ? {y: -2} : undefined}
                    exit={
                      shouldReduceMotion
                        ? {opacity: 0}
                        : {opacity: 0, x: exitDir === 'approve' ? -72 : 72, transition: {duration: 0.22}}
                    }
                    className="season-card relative overflow-hidden rounded-2xl border [@media(hover:hover)]:hover:border-slate-300 dark:[@media(hover:hover)]:hover:border-slate-700 transition-colors p-4 sm:p-6 flex flex-col md:flex-row gap-5 items-start"
                  >
                    {exitDir && (
                      <motion.div
                        aria-hidden="true"
                        initial={{opacity: 0}}
                        animate={{opacity: 1}}
                        className={`pointer-events-none absolute inset-0 ${flashColor}`}
                      />
                    )}
                    <div className="w-full md:w-44 aspect-[4/3] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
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
                    </div>

                    <div className="flex-1 min-w-0 space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span>{item.categoryName}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.condition === 'new' ? 'Новый' : 'Б/у'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          Количество: {item.stock} шт.
                        </span>
                      </div>

                      <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </h3>

                      <p className="font-display text-xl font-extrabold text-[var(--brand)] tabular-nums">
                        {formatUzs(item.price)}
                      </p>

                      <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-3">
                        {item.description}
                      </p>

                      <div className="pt-1 flex flex-wrap items-center gap-4 text-sm text-slate-700 dark:text-slate-300">
                        <span className="inline-flex items-center gap-1.5">
                          <User className="w-4 h-4 text-slate-400" aria-hidden="true" />
                          <span>{item.sellerName}</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 font-medium tabular-nums">
                          <Phone className="w-4 h-4 text-slate-400" aria-hidden="true" />
                          <span>{item.seller_phone}</span>
                          <CopyButton value={item.seller_phone} label="Скопировать телефон" />
                        </span>
                      </div>
                    </div>

                    <div className="w-full md:w-auto flex sm:flex-row md:flex-col gap-2.5 shrink-0 pt-2 md:pt-0">
                      <MotionButton
                        type="button"
                        disabled={busy}
                        onClick={() => void handleModerate(item, 'approve')}
                        className="flex-1 md:flex-none inline-flex items-center justify-center gap-2 rounded-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold text-sm px-6 py-2.5 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        {busy ? (
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Check className="w-4 h-4" aria-hidden="true" />
                        )}
                        <span>Одобрить</span>
                      </MotionButton>

                      <MotionButton
                        type="button"
                        disabled={busy}
                        onClick={() => void handleModerate(item, 'reject')}
                        className="flex-1 md:flex-none inline-flex items-center justify-center gap-2 rounded-full border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-950/70 disabled:opacity-50 text-red-700 dark:text-red-300 font-semibold text-sm px-6 py-2.5 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                        <span>Отклонить</span>
                      </MotionButton>
                    </div>
                  </motion.article>
                );
              })}
            </AnimatePresence>
          </motion.div>
        )}
      </motion.section>
    </motion.div>
  );
}
