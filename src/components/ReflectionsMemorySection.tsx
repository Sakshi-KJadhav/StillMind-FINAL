import { useEffect, useState } from 'react';
import {
  BookOpen,
  Download,
  KeyRound,
  LogIn,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { downloadReflectionPdf } from '../utils/exportReport';
import type { AppAuthUser } from '../context/AuthContext';

export interface SavedSessionItem {
  id: number;
  startedAt: string;
  durationSeconds: number;
  moodScore: number | null;
  moodLabel: string | null;
  summary: string | null;
  takeaways: string[];
  crisisFlagged: boolean;
}

interface ReflectionsMemorySectionProps {
  user: AppAuthUser | null;
  getIdToken: () => Promise<string | null>;
  refreshKey: number;
  onSignIn: () => Promise<AppAuthUser | null>;
  onOpenEmailAuth: (tab: 'signin' | 'signup') => void;
  authError?: string | null;
}

export function ReflectionsMemorySection({
  user,
  getIdToken,
  refreshKey,
  onSignIn,
  onOpenEmailAuth,
  authError = null,
}: ReflectionsMemorySectionProps) {
  const [sessions, setSessions] = useState<SavedSessionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatches, setSearchMatches] = useState<number[] | null>(null);

  const loadSessions = async () => {
    if (!user) {
      setSessions([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const token = await getIdToken();
      const res = await fetch('/api/sessions', {
        credentials: 'include',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      if (!res.ok) {
        throw new Error('Could not load saved reflections.');
      }
      const data = await res.json();
      setSessions(Array.isArray(data.sessions) ? data.sessions : []);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Unable to load saved reflections.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user) {
      void loadSessions();
    } else {
      setSessions([]);
      setSearchQuery('');
      setSearchMatches(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, refreshKey]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchMatches(null);
      return;
    }
    try {
      const token = await getIdToken();
      const res = await fetch('/api/sessions/search', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ query: trimmed }),
      });
      if (res.ok) {
        const data = await res.json();
        const ids = Array.isArray(data.matches)
          ? data.matches.map((m: { id: number }) => m.id)
          : [];
        setSearchMatches(ids);
      }
    } catch {
      setSearchMatches(null);
    }
  };

  const handleDeleteOne = async (id: number) => {
    try {
      const token = await getIdToken();
      const res = await fetch(`/api/sessions/${id}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      if (res.ok) {
        setSessions((prev) => prev.filter((s) => s.id !== id));
      }
    } catch {
      setError('Failed to delete session reflection.');
    }
  };

  const handleDeleteAll = async () => {
    setDeletingAll(true);
    setError(null);
    try {
      const token = await getIdToken();
      const res = await fetch('/api/sessions', {
        method: 'DELETE',
        credentials: 'include',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      if (!res.ok) throw new Error('Could not delete reflection memories.');
      setSessions([]);
      setConfirmDeleteAll(false);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Unable to delete memories.'
      );
    } finally {
      setDeletingAll(false);
    }
  };

  const visibleSessions =
    searchMatches !== null
      ? sessions.filter((s) => searchMatches.includes(s.id))
      : sessions;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800/80">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200 text-teal-700 dark:bg-[#151D31] dark:border-slate-800 dark:text-[#5EEAD4] flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Reflections &amp; Long-Term Memory
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
              Post-call mood scores, summaries, and semantic long-term context.
              Kept separate from your Chat History sidebar.
            </p>
          </div>
        </div>

        {user && (
          <div className="text-xs font-medium text-teal-700 dark:text-[#5EEAD4] whitespace-nowrap shrink-0">
            {sessions.length} saved reflection{sessions.length === 1 ? '' : 's'}
          </div>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 dark:bg-rose-500/10 dark:border-rose-500/30 dark:text-rose-200">
          {error}
        </div>
      )}

      {!user ? (
        <div className="rounded-2xl bg-white dark:bg-[#101626] border border-slate-200 dark:border-slate-800/90 p-6 sm:p-8 text-center space-y-4 shadow-xs dark:shadow-none">
          <div className="w-11 h-11 rounded-full bg-violet-50 border border-violet-200 text-violet-700 dark:bg-[#151D31] dark:border-slate-800 dark:text-[#A78BFA] flex items-center justify-center mx-auto">
            <Sparkles className="w-5 h-5" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Sign in to save Reflections &amp; Long-Term Memory
            </h3>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              After each voice call, StillMind creates a private reflection card
              with your mood insights and key takeaways so future conversations
              carry context without you repeating yourself.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => onOpenEmailAuth('signup')}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-violet-300 bg-white hover:bg-slate-50 text-slate-900 dark:border-[#A78BFA]/50 dark:bg-[#121827] dark:hover:bg-slate-800/80 dark:text-slate-100 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              <KeyRound className="w-3.5 h-3.5 text-violet-700 dark:text-[#A78BFA]" />
              <span>Email &amp; Password / OTP</span>
            </button>
            <button
              type="button"
              onClick={onSignIn}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-violet-700 hover:bg-violet-600 text-white dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] dark:text-[#0B0F19] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign in with Google</span>
            </button>
          </div>
          {authError && (
            <p
              role="alert"
              className="max-w-md mx-auto rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 leading-relaxed"
            >
              {authError}
            </p>
          )}
        </div>
      ) : (
        <>
          {sessions.length > 0 && (
            <form onSubmit={handleSearch} className="relative flex items-center">
              <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (!e.target.value.trim()) setSearchMatches(null);
                }}
                placeholder="Search reflections & memory by feeling or topic..."
                aria-label="Search reflections and memory"
                className="w-full min-h-[44px] pl-10 pr-20 py-2 rounded-xl bg-white dark:bg-[#111726] border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]/70"
              />
              {searchQuery && (
                <button
                  type="submit"
                  className="absolute right-2.5 px-3 py-1.5 rounded-lg bg-teal-50 text-teal-700 hover:text-teal-900 dark:bg-[#5EEAD4]/15 text-[11px] font-semibold dark:text-[#5EEAD4] dark:hover:text-white cursor-pointer"
                >
                  Search
                </button>
              )}
            </form>
          )}

          {loading ? (
            <div className="py-12 text-center text-xs text-slate-600 dark:text-slate-400">
              Loading your saved reflections...
            </div>
          ) : visibleSessions.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#101626] border border-slate-200 dark:border-slate-800/80 p-8 text-center text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              {searchMatches !== null
                ? 'No matching reflections found for that search.'
                : 'No saved reflections yet. End a voice call to generate and store your first post-call reflection here.'}
            </div>
          ) : (
            <div className="space-y-4">
              {visibleSessions.map((session) => {
                const dateText = new Date(session.startedAt).toLocaleDateString(
                  'en-IN',
                  {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  }
                );
                return (
                  <article
                    key={session.id}
                    className="rounded-2xl bg-white dark:bg-[#101626] border border-slate-200 dark:border-slate-800/90 p-5 space-y-3 shadow-xs dark:shadow-none"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
                          <span>{dateText}</span>
                          {session.moodScore !== null && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums text-teal-700 dark:text-[#5EEAD4] font-medium">
                                Mood {session.moodScore}/10
                              </span>
                            </>
                          )}
                        </div>
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1 leading-snug">
                          {session.moodLabel || 'Session Reflection'}
                        </h3>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            downloadReflectionPdf({
                              startedAt: session.startedAt,
                              durationSeconds: session.durationSeconds,
                              moodScore: session.moodScore ?? 5,
                              moodLabel: session.moodLabel ?? 'Reflection',
                              summary: session.summary ?? '',
                              takeaways: session.takeaways ?? [],
                            })
                          }
                          aria-label="Export session report"
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-500 hover:text-teal-700 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-[#5EEAD4] dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteOne(session.id)}
                          aria-label="Delete this reflection"
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50 dark:text-slate-400 dark:hover:text-rose-300 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {session.summary && (
                      <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                        {session.summary}
                      </p>
                    )}

                    {Array.isArray(session.takeaways) &&
                      session.takeaways.length > 0 && (
                        <ul className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800/70">
                          {session.takeaways.slice(0, 3).map((t, idx) => (
                            <li
                              key={idx}
                              className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed flex items-start gap-2"
                            >
                              <span className="text-violet-700 dark:text-[#A78BFA]">
                                •
                              </span>
                              <span>{t}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                  </article>
                );
              })}
            </div>
          )}

          {sessions.length > 0 && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] text-slate-500">
                Deleting reflection memories keeps your Chat History intact.
              </p>

              {!confirmDeleteAll ? (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteAll(true)}
                  className="min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-rose-300 text-rose-700 hover:bg-rose-50 dark:border-rose-500/35 dark:text-rose-300 dark:hover:bg-rose-500/10 text-xs font-medium transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete All Memories</span>
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-rose-700 dark:text-rose-200 mr-1">
                    Erase all {sessions.length} memories?
                  </span>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteAll(false)}
                    disabled={deletingAll}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200 text-xs font-medium cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteAll}
                    disabled={deletingAll}
                    className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 dark:bg-rose-500 dark:hover:bg-rose-400 text-white text-xs font-semibold cursor-pointer"
                  >
                    {deletingAll ? 'Erasing...' : 'Confirm Erase'}
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
