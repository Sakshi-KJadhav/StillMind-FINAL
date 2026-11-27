import { HeartHandshake, PhoneCall } from 'lucide-react';

interface EmergencyOverlayProps {
  open: boolean;
  onDismiss: () => void;
}

export function EmergencyOverlay({ open, onDismiss }: EmergencyOverlayProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/65 dark:bg-[#070910]/95 backdrop-blur-lg"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="crisis-heading"
    >
      <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#16121C] border border-rose-300 dark:border-rose-400/35 p-7 sm:p-8 shadow-2xl">
        <div className="flex items-center gap-3 text-rose-700 dark:text-rose-300 mb-4">
          <div className="flex items-center justify-center w-10 h-10 rounded-full bg-rose-100 dark:bg-rose-500/15">
            <HeartHandshake className="w-5 h-5" />
          </div>
          <span className="text-sm font-semibold tracking-wide text-rose-800 dark:text-rose-200">
            Immediate Support Available
          </span>
        </div>

        <h2
          id="crisis-heading"
          className="font-display text-2xl sm:text-3xl font-medium text-slate-900 dark:text-white mb-3 text-balance"
        >
          You don&apos;t have to carry this alone right now.
        </h2>

        <p className="text-[15px] leading-relaxed text-slate-700 dark:text-slate-300 mb-6">
          I&apos;ve paused our call because it sounds like you may be going
          through a really painful moment. Please reach out right now to a
          trained human counselor who can support you safely.
        </p>

        <div className="space-y-3 mb-7">
          <a
            href="tel:+919999666555"
            className="flex items-center justify-between w-full min-h-[56px] px-5 py-3.5 rounded-xl bg-rose-600 hover:bg-rose-500 dark:bg-rose-500 dark:hover:bg-rose-400 text-white font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600 dark:focus-visible:outline-white"
          >
            <div className="text-left">
              <div className="text-sm font-semibold">Vandrevala Foundation</div>
              <div className="text-xs text-rose-100 font-mono tabular-nums">
                +91 9999 666 555 · 24/7 Free Helpline
              </div>
            </div>
            <PhoneCall className="w-5 h-5 shrink-0" />
          </a>

          <a
            href="tel:18005990019"
            className="flex items-center justify-between w-full min-h-[56px] px-5 py-3.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-slate-900 dark:bg-[#1F1A29] dark:hover:bg-[#292236] dark:border-rose-400/30 dark:text-slate-100 font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-500 dark:focus-visible:outline-rose-300"
          >
            <div className="text-left">
              <div className="text-sm font-semibold">
                Kiran Mental Health Helpline
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                1800-599-0019 · Toll-Free (Govt. of India)
              </div>
            </div>
            <PhoneCall className="w-5 h-5 shrink-0 text-rose-600 dark:text-rose-300" />
          </a>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 hover:text-slate-950 hover:bg-slate-100 dark:border-slate-700/80 text-sm font-medium dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
        >
          I&apos;m Safe &amp; Return to Screen
        </button>
      </div>
    </div>
  );
}
