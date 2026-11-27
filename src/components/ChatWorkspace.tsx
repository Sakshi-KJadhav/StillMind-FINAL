import { useEffect, useRef, useState } from 'react';
import { CheckCheck, Phone, Send, SquarePen } from 'lucide-react';
import type { ConversationMessage } from '../shared/conversation';
import type { PreScreeningProfile } from '../shared/preScreening';

interface ChatWorkspaceProps {
  messages: ConversationMessage[];
  isSending: boolean;
  error: string | null;
  preScreening: PreScreeningProfile | null;
  isCallActive: boolean;
  onSendMessage: (text: string) => Promise<void>;
  onNewChat: () => Promise<void>;
  onSwitchToCall: () => void;
}

function formatMessageTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

const STARTER_PROMPTS = [
  'Yaar, aaj kaafi heavy feel ho raha hai.',
  'I just want to talk things through calmly.',
  'Mera dimaag ruk nahi raha, overthinking ho rahi hai.',
];

export function ChatWorkspace({
  messages,
  isSending,
  error,
  preScreening,
  isCallActive,
  onSendMessage,
  onNewChat,
  onSwitchToCall,
}: ChatWorkspaceProps) {
  const [draft, setDraft] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isSending]);

  const submitMessage = async (textToSend?: string) => {
    const cleaned = (textToSend ?? draft).trim();
    if (!cleaned || isSending) return;
    if (!textToSend) {
      setDraft('');
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
    }
    await onSendMessage(cleaned);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submitMessage();
    }
  };

  const handleDraftChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setDraft(e.target.value);
    const el = e.target;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  };

  const companionName = preScreening?.companionName?.trim() || 'StillMind';
  const voiceLabel =
    preScreening?.companionVoice === 'male' ? 'Male voice' : 'Female voice';
  const avatarInitial = companionName.charAt(0).toUpperCase() || 'S';

  return (
    <section
      aria-label={`${companionName} Chat`}
      className="w-full max-w-3xl mx-auto flex-1 flex flex-col min-h-0 rounded-2xl bg-[#0F1524]/95 border border-slate-800/90 shadow-2xl overflow-hidden"
    >
      {/* StillMind Synced Chat Header */}
      <div className="px-5 py-3.5 border-b border-slate-800/80 bg-[#12192B] flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-10 h-10 rounded-full shrink-0 flex items-center justify-center font-display text-base font-medium text-[#0B0F19]"
            style={{
              background:
                'radial-gradient(circle at 35% 35%, #5EEAD4 0%, #A78BFA 75%)',
            }}
          >
            {avatarInitial}
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-100 truncate">
              {companionName}
            </h2>
            <p className="text-xs text-slate-400 truncate">
              {isSending
                ? 'Typing...'
                : isCallActive
                  ? 'Voice call active · Syncing live'
                  : `${voiceLabel} · Synced with voice calls`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isSending}
            onClick={() => {
              void onNewChat();
              setDraft('');
              if (textareaRef.current) {
                textareaRef.current.style.height = 'auto';
                textareaRef.current.focus();
              }
            }}
            aria-label="Start New Chat"
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-700/80 bg-[#151D31] hover:bg-[#1B253E] hover:border-slate-600 disabled:opacity-50 text-xs font-medium text-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <SquarePen className="w-3.5 h-3.5 text-[#5EEAD4]" />
            <span>New Chat</span>
          </button>

          <button
            type="button"
            onClick={onSwitchToCall}
            aria-label="Switch to Voice Call"
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#A78BFA]/15 hover:bg-[#A78BFA]/25 border border-[#A78BFA]/35 text-xs font-semibold text-[#DDD6FE] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Phone className="w-4 h-4 text-[#5EEAD4]" />
            <span>{isCallActive ? 'Return to Call' : 'Voice Call'}</span>
          </button>
        </div>
      </div>

      {/* Chat Messages Area */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-3">
        {messages.length === 0 ? (
          <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center max-w-md mx-auto py-8">
            <p className="font-display text-xl text-slate-100 mb-2 text-balance">
              {preScreening?.preferredName && preScreening.preferredName !== 'Friend'
                ? `Hey ${preScreening.preferredName}, take your time`
                : 'Take a quiet breath and start whenever you like'}
            </p>
            <p className="text-sm leading-relaxed text-slate-400 mb-6">
              Write in any regional or global language you feel at home in, or tap
              Voice Call anytime. Both stay synced so you never have to repeat yourself.
            </p>
            <div className="w-full space-y-2">
              {STARTER_PROMPTS.map((starter) => (
                <button
                  key={starter}
                  type="button"
                  onClick={() => void submitMessage(starter)}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#151D31] hover:bg-[#1B253E] border border-slate-800 text-xs text-slate-300 hover:text-white text-left transition-colors cursor-pointer"
                >
                  “{starter}”
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((item) => {
            if (item.callDivider) {
              return (
                <div
                  key={item.id}
                  className="flex items-center gap-3 py-2 text-[11px] text-slate-500"
                >
                  <div className="flex-1 h-px bg-slate-800/80" />
                  <span className="whitespace-nowrap">
                    {item.text}
                    {item.timestamp ? ` · ${formatMessageTime(item.timestamp)}` : ''}
                  </span>
                  <div className="flex-1 h-px bg-slate-800/80" />
                </div>
              );
            }

            const isUser = item.role === 'user';
            const timeText = formatMessageTime(item.timestamp);

            return (
              <div
                key={item.id}
                className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] sm:max-w-[75%] px-4 py-2.5 rounded-2xl ${
                    isUser
                      ? 'bg-[#A78BFA]/18 border border-[#A78BFA]/30 text-slate-100 rounded-br-sm'
                      : 'bg-[#151D31] border border-slate-800/90 text-slate-200 rounded-bl-sm'
                  }`}
                >
                  <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                    {item.text}
                  </p>
                  <div
                    className={`mt-1.5 flex items-center gap-1.5 text-[11px] ${
                      isUser ? 'justify-end text-slate-400' : 'justify-start text-slate-500'
                    }`}
                  >
                    {item.channel === 'call' && (
                      <>
                        <span>Voice call</span>
                        <span aria-hidden="true">·</span>
                      </>
                    )}
                    <span className="tabular-nums">{timeText}</span>
                    {isUser && (
                      <CheckCheck
                        className="w-3.5 h-3.5 text-[#5EEAD4]"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}

        {isSending && (
          <div className="flex justify-start">
            <div className="px-4 py-3 rounded-2xl rounded-bl-sm bg-[#151D31] border border-slate-800/90 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce" />
              <span
                className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce"
                style={{ animationDelay: '120ms' }}
              />
              <span
                className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce"
                style={{ animationDelay: '240ms' }}
              />
            </div>
          </div>
        )}

        <div ref={endRef} />
      </div>

      {/* Inline Chat Error */}
      {error && (
        <div
          role="status"
          className="mx-4 mb-2 px-3.5 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200"
        >
          {error}
        </div>
      )}

      {/* StillMind Message Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitMessage();
        }}
        className="px-4 py-3 border-t border-slate-800/80 bg-[#12192B] flex items-end gap-3 shrink-0"
      >
        <textarea
          ref={textareaRef}
          rows={1}
          maxLength={2000}
          value={draft}
          onChange={handleDraftChange}
          onKeyDown={handleKeyDown}
          placeholder={`Message ${companionName} in any language...`}
          aria-label={`Message ${companionName}`}
          className="flex-1 min-h-[44px] max-h-32 px-4 py-2.5 rounded-2xl bg-[#0B0F19] border border-slate-800 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#A78BFA]/70 resize-none leading-relaxed"
        />
        <button
          type="submit"
          disabled={!draft.trim() || isSending}
          aria-label="Send message"
          className="w-11 h-11 rounded-full flex items-center justify-center bg-[#A78BFA] hover:bg-[#B79CFF] disabled:opacity-40 disabled:cursor-not-allowed text-[#0B0F19] transition-colors cursor-pointer shrink-0"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </section>
  );
}
