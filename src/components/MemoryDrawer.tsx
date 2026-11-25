import { useEffect, useState } from 'react';
import { Download, LogIn, LogOut, Search, Trash2, X } from 'lucide-react';
import { downloadReflectionPdf } from '../utils/exportReport';
import type { User } from 'firebase/auth';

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

interface MemoryDrawerProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  getIdToken: () => Promise<string | null>;
  onSignIn: () => Promise<User | null>;
  onSignOut: () => Promise<void>;
  refreshKey: number;
}

export function MemoryDrawer({
  open,
  onClose,
  user,
  getIdToken,
  onSignIn,
  onSignOut,
  refreshKey,
}: MemoryDrawerProps) {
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
      if (!token) return;
      const res = await fetch('/api/sessions', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        throw new Error('Could not load saved memories.');
      }
      const data = await res.json();
      setSessions(Array.isArray(data.sessions) ? data.sessions : []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load memories.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && user) {
      loadSessions();
    }
    if (!open) {
      setConfirmDeleteAll(false);
      setSearchQuery('');
      setSearchMatches(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, user, refreshKey]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchMatches(null);
      return;
    }
    try {
      const token = await getIdToken();
      if (!token) return;
      const res = await fetch('/api/sessions/search', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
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
      if (!token) return;
      const res = await fetch(`/api/sessions/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setSessions((prev) => prev.filter((s) => s.id !== id));
      }
    } catch {
      setError('Failed to delete session memory.');
    }
  };

  const handleDeleteAll = async () => {
    setDeletingAll(true);
    setError(null);
    try {
      const token = await getIdToken();
      if (!token) return;
      const res = await fetch('/api/sessions', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Could not delete memories.');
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

  if (!open) return null;

  const visibleSessions =
    searchMatches !== null
      ? sessions.filter((s) => searchMatches.includes(s.id))
      : sessions;

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-[#060911]/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="memory-drawer-title"
    >
      <div className="w-full max-w-md h-full bg-[#0F1422] border-l border-slate-800/90 flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-slate-800/80">
          <div>
            <h2
              id="memory-drawer-title"
              className="font-display text-xl font-medium text-slate-100"
            >
              Memory &amp; Privacy
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Long-term context shared with StillMind
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Memory and Privacy drawer"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/70 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Account Section */}
        <div className="px-6 py-4 border-b border-slate-800/70 bg-[#0B0F19]/50">
          {user ? (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs text-slate-400">Signed in as</div>
                <div className="text-sm font-medium text-slate-200 truncate">
                  {user.email || user.displayName}
                </div>
              </div>
              <button
                type="button"
                onClick={onSignOut}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800/70 transition-colors cursor-pointer shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-slate-300">
                Sign in with Google so StillMind can remember your past 3 calls
                and save reflections privately.
              </p>
              <button
                type="button"
                onClick={onSignIn}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#A78BFA] hover:bg-[#B79CFF] text-[#0B0F19] font-semibold text-sm transition-colors cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>Sign in with Google</span>
              </button>
            </div>
          )}
        </div>

        {/* Semantic Search */}
        {user && sessions.length > 0 && (
          <form
            onSubmit={handleSearch}
            className="px-6 py-3 border-b border-slate-800/70"
          >
            <div className="relative flex items-center">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (!e.target.value.trim()) setSearchMatches(null);
                }}
                placeholder="Search memories by feeling or topic..."
                className="w-full min-h-[40px] pl-9 pr-16 py-2 rounded-xl bg-[#151C2E] border border-slate-800 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#A78BFA]/60"
              />
              {searchQuery && (
                <button
                  type="submit"
                  className="absolute right-2 px-2.5 py-1 text-xs font-medium text-[#5EEAD4] hover:text-white cursor-pointer"
                >
                  Find
                </button>
              )}
            </div>
          </form>
        )}

        {/* Sessions List */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-10 text-center text-sm text-slate-400">
              Loading saved reflections...
            </div>
          ) : !user ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Guest calls stay completely ephemeral in your browser.
            </div>
          ) : visibleSessions.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-400">
              {searchMatches !== null
                ? 'No matching memories found.'
                : 'No saved conversations yet. Your next call summary will appear here.'}
            </div>
          ) : (
            visibleSessions.map((session) => {
              const dateText = new Date(session.startedAt).toLocaleDateString(
                'en-IN',
                {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                }
              );
              return (
                <article
                  key={session.id}
                  className="pb-5 border-b border-slate-800/70 last:border-b-0"
                >
                  <div className="flex items-start justify-between gap-3 mb-2">
                    <div>
                      <div className="text-xs text-slate-400 flex items-center gap-2">
                        <span>{dateText}</span>
                        {session.moodScore !== null && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums text-[#5EEAD4]">
                              Mood {session.moodScore}/10
                            </span>
                          </>
                        )}
                      </div>
                      <h3 className="text-sm font-semibold text-slate-100 mt-1">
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
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-[#5EEAD4] hover:bg-slate-800/70 transition-colors cursor-pointer"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteOne(session.id)}
                        aria-label="Delete this memory"
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-300 hover:bg-slate-800/70 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {session.summary && (
                    <p className="text-xs leading-relaxed text-slate-300 mb-2">
                      {session.summary}
                    </p>
                  )}

                  {Array.isArray(session.takeaways) &&
                    session.takeaways.length > 0 && (
                      <ul className="space-y-1">
                        {session.takeaways.slice(0, 3).map((t, idx) => (
                          <li
                            key={idx}
                            className="text-xs text-slate-400 leading-relaxed flex items-start gap-2"
                          >
                            <span className="text-[#A78BFA]">•</span>
                            <span>{t}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                </article>
              );
            })
          )}
        </div>

        {/* Footer: Delete All My Memories */}
        {user && sessions.length > 0 && (
          <div className="p-6 border-t border-slate-800/80 bg-[#0B0F19]/60">
            {!confirmDeleteAll ? (
              <button
                type="button"
                onClick={() => setConfirmDeleteAll(true)}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-rose-500/35 text-rose-300 hover:bg-rose-500/10 text-sm font-medium transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete All My Memories</span>
              </button>
            ) : (
              <div className="space-y-2.5">
                <p className="text-xs text-rose-200 text-center">
                  Permanently erase all {sessions.length} saved session
                  memories?
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteAll(false)}
                    disabled={deletingAll}
                    className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-medium cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteAll}
                    disabled={deletingAll}
                    className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold cursor-pointer"
                  >
                    {deletingAll ? 'Deleting...' : 'Confirm Erase'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
