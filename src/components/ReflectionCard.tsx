import { Download, FileText, X } from 'lucide-react';
import {
  downloadReflectionPdf,
  downloadReflectionTxt,
  type ReflectionReportData,
} from '../utils/exportReport';

interface ReflectionCardProps {
  report: ReflectionReportData | null;
  savedToMemory: boolean;
  isGenerating: boolean;
  onClose: () => void;
  onSignInToSave?: () => void;
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}m ${secs.toString().padStart(2, '0')}s`;
}

export function ReflectionCard({
  report,
  savedToMemory,
  isGenerating,
  onClose,
  onSignInToSave,
}: ReflectionCardProps) {
  if (!isGenerating && !report) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-slate-900/50 dark:bg-[#070A12]/80 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reflection-title"
    >
      <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#121827] border border-slate-200 dark:border-slate-800 p-6 sm:p-8 shadow-2xl">
        {isGenerating ? (
          <div className="py-12 flex flex-col items-center text-center">
            <div className="w-12 h-12 rounded-full border-2 border-violet-300 border-t-teal-600 dark:border-[#A78BFA]/30 dark:border-t-[#5EEAD4] animate-spin mb-5" />
            <h2
              id="reflection-title"
              className="font-display text-xl text-slate-900 dark:text-slate-100 mb-2"
            >
              Gathering your reflection...
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Creating a calm summary of your call.
            </p>
          </div>
        ) : report ? (
          <div>
            <div className="flex items-start justify-between gap-4 mb-6">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mb-1.5">
                  <span>Session Reflection</span>
                  <span aria-hidden="true" className="mx-2">
                    ·
                  </span>
                  <span className="font-mono tabular-nums">
                    {formatDuration(report.durationSeconds)}
                  </span>
                </div>
                <h2
                  id="reflection-title"
                  className="font-display text-2xl font-medium text-slate-900 dark:text-slate-100 tracking-tight"
                >
                  {report.moodLabel}
                </h2>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close reflection"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Mood Score */}
            <div className="flex items-baseline justify-between py-4 px-5 rounded-xl bg-slate-50 dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800/80 mb-6">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mb-0.5">
                  Mood Score
                </div>
                <div className="text-sm text-slate-800 dark:text-slate-200">
                  {report.moodLabel}
                </div>
              </div>
              <div className="font-mono tabular-nums text-2xl font-medium text-teal-700 dark:text-[#5EEAD4]">
                {report.moodScore}
                <span className="text-sm text-slate-400 dark:text-slate-500">
                  {' '}
                  / 10
                </span>
              </div>
            </div>

            {/* Summary */}
            <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300 mb-6">
              {report.summary}
            </p>

            {/* 3-Bullet Key Takeaways */}
            <div className="mb-7">
              <h3 className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-3">
                Key Takeaways
              </h3>
              <ul className="space-y-2.5">
                {report.takeaways.map((item, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-3 text-sm leading-relaxed text-slate-800 dark:text-slate-200"
                  >
                    <span className="font-mono text-xs text-violet-700 dark:text-[#A78BFA] mt-1 tabular-nums">
                      0{idx + 1}.
                    </span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            {!savedToMemory && onSignInToSave && (
              <div className="mb-5 flex items-center justify-between gap-3 py-3 px-4 rounded-xl bg-violet-50 border border-violet-200 dark:bg-[#A78BFA]/8 dark:border-[#A78BFA]/20">
                <p className="text-xs text-slate-700 dark:text-slate-300">
                  Sign in with Google to remember future sessions.
                </p>
                <button
                  type="button"
                  onClick={onSignInToSave}
                  className="text-xs font-semibold text-violet-700 hover:text-violet-900 dark:text-[#A78BFA] dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Sign In
                </button>
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-4 border-t border-slate-200 dark:border-slate-800/80">
              <button
                type="button"
                onClick={() => downloadReflectionPdf(report)}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-violet-700 hover:bg-violet-600 text-white dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] dark:text-[#0B0F19] font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                <span>Export Report (PDF)</span>
              </button>

              <button
                type="button"
                onClick={() => downloadReflectionTxt(report)}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-slate-800/70 dark:hover:bg-slate-800 dark:text-slate-200 font-medium text-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileText className="w-4 h-4 text-teal-700 dark:text-[#5EEAD4]" />
                <span>Save .txt</span>
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
