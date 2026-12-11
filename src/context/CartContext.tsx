import {Package} from 'lucide-react';
import {AnimatePresence, motion, useReducedMotion} from 'motion/react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type {CartItem, Product} from '../types/marketplace';
import {sanitizeImageUrl} from '../utils/format';

interface FlyingCartItem {
  id: string;
  imageUrl?: string;
  startX: number;
  startY: number;
  startW: number;
  startH: number;
  endX: number;
  endY: number;
}

interface CartContextValue {
  items: CartItem[];
  totalCount: number;
  subtotal: number;
  lastAddedTitle: string | null;
  cartPulseTick: number;
  addItem: (product: Product, quantity?: number) => void;
  flyToCart: (imageUrl?: string | null, sourceEl?: HTMLElement | null) => void;
  dismissAddedToast: () => void;
  updateQuantity: (productId: string, quantity: number) => void;
  removeItem: (productId: string) => void;
  clearCart: () => void;
}

const STORAGE_KEY = 'mybazar_cart_v1';

const CartContext = createContext<CartContextValue | null>(null);

function loadStoredCart(): CartItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is CartItem =>
        Boolean(entry) &&
        typeof entry === 'object' &&
        Boolean(entry.product) &&
        typeof entry.product.id === 'string' &&
        typeof entry.quantity === 'number' &&
        entry.quantity > 0,
    );
  } catch {
    return [];
  }
}

function findVisibleCartTargetRect(): DOMRect | null {
  if (typeof document === 'undefined') return null;
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>('[data-cart-target="true"]'),
  );
  for (const el of candidates) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return rect;
    }
  }
  return null;
}

export function CartProvider({children}: {children: ReactNode}) {
  const [items, setItems] = useState<CartItem[]>(() => loadStoredCart());
  const [lastAddedTitle, setLastAddedTitle] = useState<string | null>(null);
  const [cartPulseTick, setCartPulseTick] = useState(0);
  const [flyingItems, setFlyingItems] = useState<FlyingCartItem[]>([]);
  const shouldReduceMotion = useReducedMotion();

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // Ignore storage quota errors
    }
  }, [items]);

  useEffect(() => {
    if (!lastAddedTitle) return;
    const timer = window.setTimeout(() => setLastAddedTitle(null), 2800);
    return () => window.clearTimeout(timer);
  }, [lastAddedTitle]);

  const dismissAddedToast = useCallback(() => {
    setLastAddedTitle(null);
  }, []);

  const flyToCart = useCallback(
    (imageUrl?: string | null, sourceEl?: HTMLElement | null) => {
      if (shouldReduceMotion || !sourceEl) {
        setCartPulseTick((prev) => prev + 1);
        return;
      }

      const startRect = sourceEl.getBoundingClientRect();
      const targetRect = findVisibleCartTargetRect();
      if (!targetRect || startRect.width <= 0 || startRect.height <= 0) {
        setCartPulseTick((prev) => prev + 1);
        return;
      }

      const id = `fly-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const safeImg = imageUrl ? sanitizeImageUrl(imageUrl) ?? undefined : undefined;
      const startW = Math.min(startRect.width, 84);
      const startH = Math.min(startRect.height, 68);
      const startX = startRect.left + startRect.width / 2 - startW / 2;
      const startY = startRect.top + startRect.height / 2 - startH / 2;
      const endX = targetRect.left + targetRect.width / 2 - startW / 2;
      const endY = targetRect.top + targetRect.height / 2 - startH / 2;

      setFlyingItems((prev) => [
        ...prev.slice(-3),
        {id, imageUrl: safeImg, startX, startY, startW, startH, endX, endY},
      ]);

      window.setTimeout(() => {
        setCartPulseTick((prev) => prev + 1);
      }, 540);
      window.setTimeout(() => {
        setFlyingItems((prev) => prev.filter((item) => item.id !== id));
      }, 650);
    },
    [shouldReduceMotion],
  );

  const addItem = useCallback((product: Product, quantity = 1) => {
    const maxStock = Math.max(0, Math.floor(product.stock));
    if (quantity < 1 || maxStock <= 0) return;
    setItems((prev) => {
      const existing = prev.find((item) => item.product.id === product.id);
      if (existing) {
        return prev.map((item) =>
          item.product.id === product.id
            ? {
                ...item,
                product,
                quantity: Math.min(item.quantity + quantity, maxStock),
              }
            : item,
        );
      }
      return [...prev, {product, quantity: Math.min(quantity, maxStock)}];
    });
    setLastAddedTitle(product.title);
    setCartPulseTick((prev) => prev + 1);
  }, []);

  const updateQuantity = useCallback((productId: string, quantity: number) => {
    if (quantity <= 0) {
      setItems((prev) => prev.filter((item) => item.product.id !== productId));
      return;
    }
    setItems((prev) =>
      prev.map((item) => {
        if (item.product.id !== productId) return item;
        const maxStock = Math.max(0, Math.floor(item.product.stock));
        if (maxStock <= 0) return item;
        return {
          ...item,
          quantity: Math.min(quantity, maxStock),
        };
      }),
    );
  }, []);

  const removeItem = useCallback((productId: string) => {
    setItems((prev) => prev.filter((item) => item.product.id !== productId));
  }, []);

  const clearCart = useCallback(() => {
    setItems([]);
  }, []);

  const totalCount = useMemo(
    () => items.reduce((sum, item) => sum + item.quantity, 0),
    [items],
  );

  const subtotal = useMemo(
    () => items.reduce((sum, item) => sum + item.product.price * item.quantity, 0),
    [items],
  );

  const value = useMemo(
    () => ({
      items,
      totalCount,
      subtotal,
      lastAddedTitle,
      cartPulseTick,
      addItem,
      flyToCart,
      dismissAddedToast,
      updateQuantity,
      removeItem,
      clearCart,
    }),
    [
      items,
      totalCount,
      subtotal,
      lastAddedTitle,
      cartPulseTick,
      addItem,
      flyToCart,
      dismissAddedToast,
      updateQuantity,
      removeItem,
      clearCart,
    ],
  );

  return (
    <CartContext.Provider value={value}>
      {children}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[70] overflow-hidden"
      >
        <AnimatePresence>
          {flyingItems.map((fly) => {
            const dx = fly.endX - fly.startX;
            const dy = fly.endY - fly.startY;
            const midX = dx * 0.45;
            const arcY = Math.min(0, dy) - 56;
            return (
              <motion.div
                key={fly.id}
                initial={{x: 0, y: 0, scale: 1, opacity: 0.96}}
                animate={{
                  x: [0, midX, dx],
                  y: [0, arcY, dy],
                  scale: [1, 0.65, 0.16],
                  opacity: [0.98, 0.92, 0.15],
                }}
                exit={{opacity: 0}}
                transition={{
                  duration: 0.6,
                  times: [0, 0.45, 1],
                  ease: [0.22, 1, 0.36, 1],
                }}
                style={{
                  position: 'fixed',
                  left: fly.startX,
                  top: fly.startY,
                  width: fly.startW,
                  height: fly.startH,
                }}
                className="rounded-xl overflow-hidden shadow-lg border border-[var(--brand)]/40 bg-white dark:bg-slate-800 flex items-center justify-center"
              >
                {fly.imageUrl ? (
                  <img
                    src={fly.imageUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Package className="w-6 h-6 text-[var(--brand)]" />
                )}
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </CartContext.Provider>
  );
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be used within CartProvider');
  }
  return ctx;
}
