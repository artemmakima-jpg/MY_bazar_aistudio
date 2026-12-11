import {Check, Copy} from 'lucide-react';
import {AnimatePresence, motion, useReducedMotion, useScroll, useSpring, type HTMLMotionProps} from 'motion/react';
import {useEffect, useRef, useState, type ReactNode} from 'react';
import {
  EASE_SMOOTH,
  SPRINGS,
  VIEWPORT_ONCE,
  hoverButton,
  tapScale,
  tooltipReveal,
  useCanHover,
} from '../lib/motion';

export function MotionButton({
  children,
  disabled,
  whileHover,
  whileTap,
  transition,
  ...rest
}: HTMLMotionProps<'button'>) {
  const canHover = useCanHover();
  return (
    <motion.button
      disabled={disabled}
      whileHover={disabled ? undefined : (whileHover ?? hoverButton(canHover))}
      whileTap={disabled ? undefined : (whileTap ?? tapScale)}
      transition={transition ?? SPRINGS.snappy}
      {...rest}
    >
      {children}
    </motion.button>
  );
}

export function SlidingValue({
  value,
  direction = 'up',
  className = '',
}: {
  value: string | number;
  direction?: 'up' | 'down';
  className?: string;
}) {
  const initialY = direction === 'up' ? 8 : -8;
  const exitY = direction === 'up' ? -8 : 8;

  return (
    <span className={`inline-flex overflow-hidden align-baseline ${className}`}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={String(value)}
          initial={{y: initialY, opacity: 0}}
          animate={{y: 0, opacity: 1}}
          exit={{y: exitY, opacity: 0}}
          transition={{duration: 0.18, ease: EASE_SMOOTH}}
          className="inline-block"
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

export function FadeImage({
  className = '',
  onLoad,
  onError,
  alt,
  src,
  ...rest
}: HTMLMotionProps<'img'>) {
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    setLoaded(false);
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setLoaded(true);
    }
  }, [src]);

  return (
    <motion.img
      ref={imgRef}
      src={src}
      alt={alt}
      initial={false}
      animate={{opacity: loaded ? 1 : 0}}
      transition={{duration: 0.24, ease: 'easeOut'}}
      onLoad={(e) => {
        setLoaded(true);
        onLoad?.(e);
      }}
      onError={(e) => {
        setLoaded(true);
        onError?.(e);
      }}
      className={className}
      {...rest}
    />
  );
}

export function ShimmerBlock({
  className = '',
  children,
}: {
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={`relative overflow-hidden bg-slate-100 dark:bg-slate-800 ${className}`}
    >
      <div
        aria-hidden="true"
        className="shimmer-sweep absolute inset-0 pointer-events-none"
      />
      {children}
    </div>
  );
}

/* Animated SVG checkmark drawn with pathLength (#75) */
export function SvgCheckmark({
  className = 'w-4 h-4 text-emerald-600 dark:text-emerald-400',
}: {
  className?: string;
}) {
  const shouldReduceMotion = useReducedMotion();
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <motion.path
        d="M4.5 10.5L8.5 14.5L15.5 6"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={shouldReduceMotion ? false : {pathLength: 0, opacity: 0}}
        animate={{pathLength: 1, opacity: 1}}
        transition={{duration: 0.28, ease: EASE_SMOOTH}}
      />
    </svg>
  );
}

/* Section heading appearing word-by-word on scroll (#133) */
export function WordRevealHeading({
  text,
  as = 'h2',
  id,
  className = '',
}: {
  text: string;
  as?: 'h1' | 'h2' | 'h3' | 'span';
  id?: string;
  className?: string;
}) {
  const shouldReduceMotion = useReducedMotion();
  const words = text.split(' ');

  if (shouldReduceMotion) {
    const Tag = as;
    return (
      <Tag id={id} className={className}>
        {text}
      </Tag>
    );
  }

  const MotionTag =
    as === 'h1'
      ? motion.h1
      : as === 'h3'
        ? motion.h3
        : as === 'span'
          ? motion.span
          : motion.h2;

  return (
    <MotionTag
      id={id}
      initial="hidden"
      whileInView="visible"
      viewport={VIEWPORT_ONCE}
      className={className}
    >
      {words.map((word, idx) => (
        <motion.span
          key={`${word}-${idx}`}
          variants={{
            hidden: {opacity: 0, y: 8},
            visible: {
              opacity: 1,
              y: 0,
              transition: {
                duration: 0.24,
                delay: Math.min(idx, 10) * 0.035,
                ease: EASE_SMOOTH,
              },
            },
          }}
          className="inline-block mr-[0.26em] last:mr-0"
        >
          {word}
        </motion.span>
      ))}
    </MotionTag>
  );
}

/* Delayed Tooltip (#128) */
export function MotionTooltip({
  content,
  children,
  position = 'bottom',
}: {
  content: string;
  children: ReactNode;
  position?: 'top' | 'bottom';
}) {
  const canHover = useCanHover();
  const [open, setOpen] = useState(false);

  return (
    <div
      className="relative inline-flex"
      onMouseEnter={() => canHover && setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocusCapture={() => setOpen(true)}
      onBlurCapture={() => setOpen(false)}
    >
      {children}
      <AnimatePresence>
        {open && content && (
          <motion.span
            role="tooltip"
            variants={tooltipReveal}
            initial="hidden"
            animate="visible"
            exit="exit"
            className={`pointer-events-none absolute left-1/2 -translate-x-1/2 z-50 whitespace-nowrap rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-[11px] font-medium px-2.5 py-1 shadow-md ${
              position === 'top' ? 'bottom-full mb-2' : 'top-full mt-2'
            }`}
          >
            {content}
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  );
}

/* Copy Button with 1.5s checkmark morph (#129) */
export function CopyButton({
  value,
  label = 'Скопировать',
  className = '',
}: {
  value: string;
  label?: string;
  className?: string;
}) {
  const canHover = useCanHover();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        setCopied(false);
        timerRef.current = null;
      }, 1500);
    } catch {
      // Clipboard blocked in restricted frame
    }
  };

  return (
    <MotionTooltip content={copied ? 'Скопировано' : label} position="top">
      <motion.button
        type="button"
        onClick={() => void handleCopy()}
        aria-label={copied ? 'Скопировано' : label}
        whileHover={hoverButton(canHover)}
        whileTap={tapScale}
        transition={SPRINGS.snappy}
        className={`inline-flex items-center justify-center rounded-full p-1.5 text-slate-400 [@media(hover:hover)]:hover:text-[var(--brand)] [@media(hover:hover)]:hover:bg-[var(--brand-soft)] transition-colors cursor-pointer ${className}`}
      >
        <AnimatePresence mode="wait" initial={false}>
          {copied ? (
            <motion.span
              key="check"
              initial={{scale: 0.6, opacity: 0}}
              animate={{scale: 1, opacity: 1}}
              exit={{scale: 0.6, opacity: 0}}
              transition={{duration: 0.15}}
              className="inline-flex text-emerald-600 dark:text-emerald-400"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
            </motion.span>
          ) : (
            <motion.span
              key="copy"
              initial={{scale: 0.8, opacity: 0}}
              animate={{scale: 1, opacity: 1}}
              exit={{scale: 0.8, opacity: 0}}
              transition={{duration: 0.15}}
              className="inline-flex"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            </motion.span>
          )}
        </AnimatePresence>
      </motion.button>
    </MotionTooltip>
  );
}

/* Scroll Reading Progress Bar at top of long pages (#131) */
export function ReadingProgressBar() {
  const shouldReduceMotion = useReducedMotion();
  const {scrollYProgress} = useScroll();
  const scaleX = useSpring(scrollYProgress, {stiffness: 280, damping: 32, restDelta: 0.001});

  if (shouldReduceMotion) return null;

  return (
    <motion.div
      aria-hidden="true"
      style={{scaleX, transformOrigin: 'left'}}
      className="fixed top-0 inset-x-0 z-50 h-[2.5px] bg-[var(--brand)] pointer-events-none"
    />
  );
}
