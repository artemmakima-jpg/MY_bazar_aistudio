import {Check, ChevronDown} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
import {useEffect, useId, useRef, useState, type KeyboardEvent} from 'react';
import {
  SPRINGS,
  dropdownScaleIn,
  hoverButton,
  stagger,
  staggerListItem,
  tapScale,
  useCanHover,
} from '../lib/motion';

export interface SelectOption {
  value: string;
  label: string;
}

interface CustomSelectProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  ariaLabel?: string;
  variant?: 'pill' | 'field' | 'inline';
  align?: 'left' | 'right';
  valid?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  menuClassName?: string;
}

export function CustomSelect({
  id,
  value,
  onChange,
  options,
  ariaLabel,
  variant = 'pill',
  align = 'left',
  valid = false,
  onOpenChange,
  className = '',
  menuClassName = '',
}: CustomSelectProps) {
  const [open, setOpen] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();
  const canHover = useCanHover();

  const selectedIndex = options.findIndex((opt) => opt.value === value);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : options[0];

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, []);

  useEffect(() => {
    onOpenChange?.(open);
    if (open) {
      setFocusedIndex(selectedIndex >= 0 ? selectedIndex : 0);
    }
  }, [open, selectedIndex, onOpenChange]);

  const selectOption = (nextValue: string) => {
    onChange(nextValue);
    setOpen(false);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (e.key === 'Escape' || e.key === 'Tab') {
      setOpen(false);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setFocusedIndex((prev) => (prev + 1) % Math.max(options.length, 1));
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setFocusedIndex((prev) => (prev - 1 + options.length) % Math.max(options.length, 1));
      return;
    }

    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const chosen = options[focusedIndex];
      if (chosen) {
        selectOption(chosen.value);
      }
    }
  };

  const triggerStyles =
    variant === 'pill'
      ? `inline-flex items-center justify-between gap-2.5 rounded-full border bg-white dark:bg-[#111827] px-4 py-2 text-sm font-medium text-slate-800 dark:text-slate-100 transition-colors cursor-pointer whitespace-nowrap ${
          open
            ? 'border-[var(--brand)] ring-2 ring-[var(--brand)]/15'
            : 'border-slate-300 dark:border-slate-700 [@media(hover:hover)]:hover:border-slate-400 dark:[@media(hover:hover)]:hover:border-slate-600 [@media(hover:hover)]:hover:bg-slate-50/70 dark:[@media(hover:hover)]:hover:bg-slate-800'
        }`
      : variant === 'inline'
        ? `inline-flex items-center justify-between gap-2 rounded-full px-3 py-2 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap max-w-[200px] ${
            open
              ? 'text-[var(--brand)] bg-[var(--brand-soft)]'
              : 'text-slate-700 dark:text-slate-200 [@media(hover:hover)]:hover:text-slate-900 dark:[@media(hover:hover)]:hover:text-white [@media(hover:hover)]:hover:bg-slate-100/70 dark:[@media(hover:hover)]:hover:bg-slate-800'
          }`
        : `w-full inline-flex items-center justify-between gap-2.5 rounded-xl border bg-white dark:bg-[#0F172A] px-4 py-2.5 text-sm text-slate-900 dark:text-slate-100 transition-colors cursor-pointer ${
            open
              ? 'border-[var(--brand)] ring-2 ring-[var(--brand)]/15'
              : valid
                ? 'border-emerald-500/80 [@media(hover:hover)]:hover:border-emerald-600'
                : 'border-slate-300 dark:border-slate-700 [@media(hover:hover)]:hover:border-slate-400 dark:[@media(hover:hover)]:hover:border-slate-600'
          }`;

  return (
    <div ref={rootRef} className={`relative ${variant === 'field' ? 'w-full' : ''} ${className}`}>
      <motion.button
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        aria-label={ariaLabel}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
        whileHover={hoverButton(canHover)}
        whileTap={tapScale}
        transition={SPRINGS.snappy}
        className={triggerStyles}
      >
        <span className="truncate">{selectedOption?.label ?? ''}</span>
        <span className="inline-flex items-center gap-1.5 shrink-0">
          {valid && <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />}
          <motion.span
            animate={{rotate: open ? 180 : 0}}
            transition={SPRINGS.snappy}
            className="inline-flex items-center justify-center"
          >
            <ChevronDown
              className={`w-4 h-4 transition-colors ${
                open ? 'text-[var(--brand)]' : 'text-slate-500 dark:text-slate-400'
              }`}
              aria-hidden="true"
            />
          </motion.span>
        </span>
      </motion.button>

      <AnimatePresence>
        {open && (
          <motion.div
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            variants={dropdownScaleIn}
            initial="hidden"
            animate="visible"
            exit="exit"
            style={{transformOrigin: 'top'}}
            className={`absolute top-full mt-2 z-50 rounded-2xl border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-[#111827] p-1.5 shadow-xl shadow-slate-900/10 dark:shadow-black/40 ${
              variant === 'field' ? 'w-full' : 'min-w-full w-max max-w-[280px]'
            } ${align === 'right' ? 'right-0' : 'left-0'} ${menuClassName}`}
          >
            <motion.div
              variants={stagger(0.03)}
              initial="hidden"
              animate="visible"
              className="max-h-64 overflow-y-auto space-y-0.5"
            >
              {options.map((option, index) => {
                const isSelected = option.value === value;
                const isFocused = index === focusedIndex;
                return (
                  <motion.button
                    key={option.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    variants={index < 12 ? staggerListItem : undefined}
                    onMouseEnter={() => setFocusedIndex(index)}
                    onClick={() => selectOption(option.value)}
                    whileTap={tapScale}
                    className={`w-full flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--brand-soft)] text-[var(--brand)] font-semibold'
                        : isFocused
                          ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                          : 'text-slate-700 dark:text-slate-300 [@media(hover:hover)]:hover:bg-slate-100 dark:[@media(hover:hover)]:hover:bg-slate-800'
                    }`}
                  >
                    <span className="truncate">{option.label}</span>
                    {isSelected && (
                      <Check className="w-4 h-4 text-[var(--brand)] shrink-0" aria-hidden="true" />
                    )}
                  </motion.button>
                );
              })}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
