import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface SwipeDeckProps {
  itemsCount: number;
  labels?: string[];
  children: ReactNode;
  ariaLabel: string;
}

export function SwipeDeck({
  itemsCount,
  labels,
  children,
  ariaLabel,
}: SwipeDeckProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const handleScroll = useCallback(() => {
    const el = trackRef.current;
    if (!el || el.children.length === 0) return;
    const scrollLeft = el.scrollLeft;
    const firstChild = el.children[0] as HTMLElement;
    const stepWidth = firstChild.offsetWidth + 20;
    if (stepWidth <= 0) return;
    const nextIdx = Math.min(
      itemsCount - 1,
      Math.max(0, Math.round(scrollLeft / stepWidth))
    );
    setActiveIndex(nextIdx);
  }, [itemsCount]);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    el.addEventListener('scroll', handleScroll, { passive: true });
    return () => el.removeEventListener('scroll', handleScroll);
  }, [handleScroll]);

  const scrollToIndex = (idx: number) => {
    const el = trackRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(itemsCount - 1, idx));
    const target = el.children[clamped] as HTMLElement | undefined;
    if (target) {
      el.scrollTo({
        left: target.offsetLeft - el.offsetLeft,
        behavior: 'smooth',
      });
      setActiveIndex(clamped);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        {labels && labels.length > 0 ? (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
            {labels.map((label, idx) => {
              const active = idx === activeIndex;
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => scrollToIndex(idx)}
                  className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                    active
                      ? 'bg-violet-700 text-white border-violet-700 dark:bg-[#A78BFA] dark:text-[#0B0F19] dark:border-[#A78BFA] font-semibold'
                      : 'bg-white dark:bg-[#111726] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
            Swipe options ({activeIndex + 1} / {itemsCount})
          </div>
        )}

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => scrollToIndex(activeIndex - 1)}
            disabled={activeIndex <= 0}
            aria-label={`Previous in ${ariaLabel}`}
            className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111726] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#172033] disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => scrollToIndex(activeIndex + 1)}
            disabled={activeIndex >= itemsCount - 1}
            aria-label={`Next in ${ariaLabel}`}
            className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111726] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#172033] disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div
        ref={trackRef}
        aria-label={ariaLabel}
        className="flex gap-5 overflow-x-auto snap-x snap-mandatory scroll-smooth no-scrollbar pb-2"
      >
        {children}
      </div>
    </div>
  );
}
