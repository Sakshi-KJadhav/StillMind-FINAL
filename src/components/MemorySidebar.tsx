import { useEffect, useState } from 'react';
import {
  BookOpen,
  Download,
  LogIn,
  PanelLeftClose,
  Search,
  Trash2,
} from 'lucide-react';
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

interface MemorySidebarProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  getIdToken: () => Promise<string | null>;
  onSignIn: () => Promise<User | null>;
  onOpenAccount?: () => void;
  refreshKey: number;
  onMemoriesCleared?: () => void;
}

export function MemorySidebar({
  open,
  onClose,
  user,
  getIdToken,
  onSignIn,
  onOpenAccount,
  refreshKey,
  onMemoriesCleared,
}: MemorySidebarProps) {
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
      onMemoriesCleared?.();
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

  const sidebarBody = (
    <div className="h-full flex flex-col bg-[#0D121F] border-r border-slate-800/80">
      {/* Sidebar Header */}
      <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <BookOpen className="w-4 h-4 text-[#5EEAD4] shrink-0" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-100 truncate">
              Memory
            </h2>
            <p className="text-[11px] text-slate-400 truncate">
              {user
                ? `${sessions.length} saved reflection${sessions.length === 1 ? '' : 's'}`
                : 'Session context & reflections'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Hide Memory sidebar"
          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/70 transition-colors cursor-pointer shrink-0"
        >
          <PanelLeftClose className="w-4 h-4" />
        </button>
      </div>

      {/* Semantic Search */}
      {user && sessions.length > 0 && (
        <form
          onSubmit={handleSearch}
          className="px-4 py-3 border-b border-slate-800/70 shrink-0"
        >
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (!e.target.value.trim()) setSearchMatches(null);
              }}
              placeholder="Search memories..."
              aria-label="Search memories"
              className="w-full min-h-[38px] pl-8 pr-14 py-1.5 rounded-xl bg-[#141B2D] border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#A78BFA]/60"
            />
            {searchQuery && (
              <button
                type="submit"
                className="absolute right-2 px-2 py-1 text-[11px] font-medium text-[#5EEAD4] hover:text-white cursor-pointer"
              >
                Find
              </button>
            )}
          </div>
        </form>
      )}

      {/* Memories List */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
            {error}
          </div>
        )}

        {!user ? (
          <div className="py-6 space-y-4">
            <p className="text-xs leading-relaxed text-slate-400">
              Sign in with Google to save reflections privately and carry
              long-term memory across calls and chats. Guest conversations stay
              local to this browser.
            </p>
            <button
              type="button"
              onClick={onSignIn}
              className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#A78BFA] hover:bg-[#B79CFF] text-[#0B0F19] font-semibold text-xs transition-colors cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign in for Memory</span>
            </button>
            {onOpenAccount && (
              <button
                type="button"
                onClick={onOpenAccount}
                className="w-full text-center text-xs text-slate-400 hover:text-[#5EEAD4] underline underline-offset-4 decoration-slate-700 cursor-pointer"
              >
                Manage local profile in Account
              </button>
            )}
          </div>
        ) : loading ? (
          <div className="py-10 text-center text-xs text-slate-400">
            Loading saved reflections...
          </div>
        ) : visibleSessions.length === 0 ? (
          <div className="py-8 text-center text-xs leading-relaxed text-slate-400">
            {searchMatches !== null
              ? 'No matching memories found.'
              : 'No saved reflections yet. End a voice call to save your first reflection here.'}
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
                className="pb-4 border-b border-slate-800/70 last:border-b-0"
              >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <div className="min-w-0">
                    <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-1.5">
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
                    <h3 className="text-xs font-semibold text-slate-100 mt-1 leading-snug">
                      {session.moodLabel || 'Session Reflection'}
                    </h3>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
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
                      className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-slate-400 hover:text-[#5EEAD4] hover:bg-slate-800/70 transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteOne(session.id)}
                      aria-label="Delete this memory"
                      className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-300 hover:bg-slate-800/70 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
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
                          className="text-[11px] text-slate-400 leading-relaxed flex items-start gap-1.5"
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

      {/* Footer: Clear All Memories */}
      {user && sessions.length > 0 && (
        <div className="p-4 border-t border-slate-800/80 bg-[#0B0F19]/60 shrink-0">
          {!confirmDeleteAll ? (
            <button
              type="button"
              onClick={() => setConfirmDeleteAll(true)}
              className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-rose-500/35 text-rose-300 hover:bg-rose-500/10 text-xs font-medium transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete All Memories</span>
            </button>
          ) : (
            <div className="space-y-2">
              <p className="text-[11px] text-rose-200 text-center">
                Permanently erase all {sessions.length} memories?
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteAll(false)}
                  disabled={deletingAll}
                  className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 text-xs font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleDeleteAll}
                  disabled={deletingAll}
                  className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold cursor-pointer"
                >
                  {deletingAll ? 'Erasing...' : 'Erase'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );

  if (!open) return null;

  return (
    <>
      {/* Desktop persistent collapsible left sidebar */}
      <aside
        aria-label="Memory sidebar"
        className="hidden lg:block w-80 shrink-0 h-full min-h-0"
      >
        {sidebarBody}
      </aside>

      {/* Mobile / tablet slide-over sidebar */}
      <div
        className="lg:hidden fixed inset-0 z-40 flex bg-[#060911]/75 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-label="Memory sidebar"
      >
        <aside className="w-80 max-w-[85vw] h-full shadow-2xl">
          {sidebarBody}
        </aside>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Memory sidebar"
          className="flex-1 cursor-default"
        />
      </div>
    </>
  );
}
