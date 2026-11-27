import { useMemo, useState } from 'react';
import {
  BookOpen,
  LogIn,
  MessageSquare,
  PanelLeftClose,
  Search,
  SquarePen,
  Trash2,
} from 'lucide-react';
import type { AppAuthUser } from '../context/AuthContext';
import type { ChatThreadSummary } from '../shared/conversation';

interface ChatHistorySidebarProps {
  open: boolean;
  onClose: () => void;
  user: AppAuthUser | null;
  threads: ChatThreadSummary[];
  activeThreadId: string | null;
  loading: boolean;
  onSelectThread: (threadId: string) => void;
  onNewChat: () => void;
  onDeleteThread: (threadId: string) => Promise<void>;
  onClearAllChats: () => Promise<void>;
  onSignIn: () => Promise<AppAuthUser | null>;
  onOpenReflections: () => void;
}

function formatThreadTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.round(
    (startOfToday.getTime() - startOfDate.getTime()) / (1000 * 60 * 60 * 24)
  );
  if (diffDays === 0) {
    return date.toLocaleTimeString('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
    });
  }
  if (diffDays === 1) return 'Yesterday';
  return date.toLocaleDateString('en-IN', {
    month: 'short',
    day: 'numeric',
  });
}

export function ChatHistorySidebar({
  open,
  onClose,
  user,
  threads,
  activeThreadId,
  loading,
  onSelectThread,
  onNewChat,
  onDeleteThread,
  onClearAllChats,
  onSignIn,
  onOpenReflections,
}: ChatHistorySidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  const visibleThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        (t.lastMessagePreview ?? '').toLowerCase().includes(q)
    );
  }, [threads, searchQuery]);

  const sidebarBody = (
    <div className="h-full flex flex-col bg-[#0D121F] border-r border-slate-800/80">
      {/* Sidebar Header */}
      <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <MessageSquare className="w-4 h-4 text-[#5EEAD4] shrink-0" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-100 truncate">
              Chat History
            </h2>
            <p className="text-[11px] text-slate-400 truncate">
              {threads.length > 0
                ? `${threads.length} saved conversation${threads.length === 1 ? '' : 's'}`
                : user
                  ? 'Synced across devices'
                  : 'Saved in this browser'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Hide Chat History sidebar"
          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/70 transition-colors cursor-pointer shrink-0"
        >
          <PanelLeftClose className="w-4 h-4" />
        </button>
      </div>

      {/* Primary Action: + New Chat & Quick Search */}
      <div className="px-4 py-3 border-b border-slate-800/70 space-y-2.5 shrink-0">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            if (typeof window !== 'undefined' && window.innerWidth < 1024) {
              onClose();
            }
          }}
          className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#A78BFA]/15 hover:bg-[#A78BFA]/25 border border-[#A78BFA]/40 text-xs font-semibold text-[#DDD6FE] transition-colors cursor-pointer"
        >
          <SquarePen className="w-3.5 h-3.5 text-[#5EEAD4]" />
          <span>New Chat</span>
        </button>

        {threads.length > 0 && (
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search previous chats..."
              aria-label="Search previous chats"
              className="w-full min-h-[36px] pl-8 pr-3 py-1.5 rounded-xl bg-[#141B2D] border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#A78BFA]/60"
            />
          </div>
        )}
      </div>

      {/* Previous Chat Threads List */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-1.5">
        {loading ? (
          <div className="py-10 text-center text-xs text-slate-400">
            Loading chat history...
          </div>
        ) : visibleThreads.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs leading-relaxed text-slate-400">
            {searchQuery.trim()
              ? 'No chats match your search.'
              : 'No previous chats yet. Start a message or voice call and your conversations will appear here.'}
          </div>
        ) : (
          visibleThreads.map((thread) => {
            const isActive = activeThreadId === thread.id;
            const isDeleting = deletingId === thread.id;
            return (
              <div
                key={thread.id}
                className={`group relative rounded-xl border transition-colors ${
                  isActive
                    ? 'bg-[#171F35] border-[#A78BFA]/50'
                    : 'bg-transparent border-transparent hover:bg-[#131A2C] hover:border-slate-800/80'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectThread(thread.id);
                    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                      onClose();
                    }
                  }}
                  className="w-full text-left px-3.5 py-2.5 pr-10 cursor-pointer rounded-xl"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-xs font-semibold truncate ${
                        isActive ? 'text-slate-50' : 'text-slate-200'
                      }`}
                    >
                      {thread.title}
                    </span>
                    <span className="text-[10px] text-slate-500 tabular-nums shrink-0">
                      {formatThreadTime(thread.updatedAt)}
                    </span>
                  </div>
                  {thread.lastMessagePreview && (
                    <p className="text-[11px] text-slate-400 truncate mt-1">
                      {thread.lastMessagePreview}
                    </p>
                  )}
                </button>

                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={async (e) => {
                    e.stopPropagation();
                    setDeletingId(thread.id);
                    try {
                      await onDeleteThread(thread.id);
                    } finally {
                      setDeletingId(null);
                    }
                  }}
                  aria-label={`Delete chat ${thread.title}`}
                  className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[30px] min-w-[30px] flex items-center justify-center rounded-lg text-slate-500 hover:text-rose-300 hover:bg-slate-800/80 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-all cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })
        )}

        {!user && (
          <div className="mx-1 mt-4 p-3 rounded-xl bg-[#111727] border border-slate-800/80 space-y-2.5">
            <p className="text-[11px] leading-relaxed text-slate-400">
              Chats here are stored in this browser. Sign in to sync your
              chat history across devices.
            </p>
            <button
              type="button"
              onClick={onSignIn}
              className="w-full min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#A78BFA]/15 hover:bg-[#A78BFA]/25 border border-[#A78BFA]/35 text-[11px] font-semibold text-[#DDD6FE] transition-colors cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign in to sync</span>
            </button>
          </div>
        )}
      </div>

      {/* Footer: Link to Reflections & Memory in Account + Clear Chat History */}
      <div className="p-3.5 border-t border-slate-800/80 bg-[#0B0F19]/60 space-y-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            onOpenReflections();
            if (typeof window !== 'undefined' && window.innerWidth < 1024) {
              onClose();
            }
          }}
          className="w-full min-h-[38px] inline-flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-800 bg-[#121827] hover:border-[#5EEAD4]/50 text-xs font-medium text-slate-300 hover:text-[#99F6E4] transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 truncate">
            <BookOpen className="w-3.5 h-3.5 text-[#5EEAD4] shrink-0" />
            <span className="truncate">Reflections &amp; Memory</span>
          </span>
          <span className="text-[10px] text-slate-500 shrink-0">Account</span>
        </button>

        {threads.length > 0 && (
          <>
            {!confirmClearAll ? (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="w-full min-h-[36px] inline-flex items-center justify-center gap-2 px-3 py-1.5 rounded-xl border border-rose-500/30 text-rose-300/90 hover:bg-rose-500/10 text-[11px] font-medium transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Chat History</span>
              </button>
            ) : (
              <div className="space-y-2 pt-1">
                <p className="text-[11px] text-rose-200 text-center">
                  Delete all {threads.length} saved chat
                  {threads.length === 1 ? '' : 's'}? (Account reflections stay
                  safe)
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    disabled={clearingAll}
                    className="flex-1 min-h-[34px] px-3 py-1 rounded-lg bg-slate-800 text-slate-200 text-xs font-medium cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setClearingAll(true);
                      try {
                        await onClearAllChats();
                        setConfirmClearAll(false);
                      } finally {
                        setClearingAll(false);
                      }
                    }}
                    disabled={clearingAll}
                    className="flex-1 min-h-[34px] px-3 py-1 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold cursor-pointer"
                  >
                    {clearingAll ? 'Clearing...' : 'Clear'}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );

  if (!open) return null;

  return (
    <>
      {/* Desktop persistent collapsible left sidebar */}
      <aside
        aria-label="Chat History sidebar"
        className="hidden lg:block w-80 shrink-0 h-full min-h-0"
      >
        {sidebarBody}
      </aside>

      {/* Mobile / tablet slide-over sidebar */}
      <div
        className="lg:hidden fixed inset-0 z-40 flex bg-[#060911]/75 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-label="Chat History sidebar"
      >
        <aside className="w-80 max-w-[85vw] h-full shadow-2xl">
          {sidebarBody}
        </aside>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Chat History sidebar"
          className="flex-1 cursor-default"
        />
      </div>
    </>
  );
}
