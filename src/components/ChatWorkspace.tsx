import { useEffect, useRef, useState } from 'react';
import {
  CheckCheck,
  KeyRound,
  Lock,
  LogIn,
  Phone,
  Send,
  Sparkles,
  SquarePen,
} from 'lucide-react';
import type { AppAuthUser } from '../context/AuthContext';
import type { ConversationMessage } from '../shared/conversation';
import type { PreScreeningProfile } from '../shared/preScreening';
import {
  COMMUNICATION_TONE_OPTIONS,
  type ClientAiCarePlan,
} from '../shared/therapists';

interface ChatWorkspaceProps {
  user: AppAuthUser | null;
  messages: ConversationMessage[];
  isSending: boolean;
  error: string | null;
  preScreening: PreScreeningProfile | null;
  activeCarePlans?: ClientAiCarePlan[];
  isCallActive: boolean;
  onSendMessage: (text: string) => Promise<void>;
  onNewChat: () => Promise<void>;
  onSwitchToCall: () => void;
  onSignIn: () => Promise<AppAuthUser | null>;
  onOpenEmailAuth: (tab: 'signin' | 'signup') => void;
  authError?: string | null;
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
  user,
  messages,
  isSending,
  error,
  preScreening,
  activeCarePlans = [],
  isCallActive,
  onSendMessage,
  onNewChat,
  onSwitchToCall,
  onSignIn,
  onOpenEmailAuth,
  authError = null,
}: ChatWorkspaceProps) {
  const [draft, setDraft] = useState('');
  const [showPlanDetails, setShowPlanDetails] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isSending]);

  const submitMessage = async (textToSend?: string) => {
    const cleaned = (textToSend ?? draft).trim();
    if (!cleaned || isSending || !user) return;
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

  if (!user) {
    return (
      <section
        aria-label="Login required to access chats"
        className="w-full max-w-2xl mx-auto flex-1 flex flex-col items-center justify-center rounded-2xl bg-white dark:bg-[#0F1524]/95 border border-slate-200 dark:border-slate-800/90 p-8 sm:p-10 text-center space-y-6 my-auto shadow-sm dark:shadow-none"
      >
        <div className="w-14 h-14 rounded-full bg-violet-100 dark:bg-[#151D31] border border-violet-200 dark:border-slate-800 flex items-center justify-center text-violet-700 dark:text-[#A78BFA]">
          <Lock className="w-6 h-6" />
        </div>

        <div className="max-w-md space-y-2">
          <h2 className="font-display text-2xl font-medium text-slate-900 dark:text-slate-100 tracking-tight text-balance">
            Log in to see your chats
          </h2>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Chats, conversation history, and personal context are strictly
            protected behind your account. To view previous chats or message
            StillMind, please log in first.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => onOpenEmailAuth('signin')}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] text-white dark:text-[#0B0F19] text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <KeyRound className="w-4 h-4" />
            <span>Login with Password</span>
          </button>
          <button
            type="button"
            onClick={onSignIn}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700/80 bg-slate-50 dark:bg-[#141B2D] hover:bg-slate-100 dark:hover:bg-[#192238] text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            <LogIn className="w-4 h-4 text-teal-700 dark:text-[#5EEAD4]" />
            <span>Sign in with Google</span>
          </button>
        </div>

        {authError && (
          <p
            role="alert"
            className="max-w-md rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 leading-relaxed"
          >
            {authError}
          </p>
        )}

        <button
          type="button"
          onClick={() => onOpenEmailAuth('signup')}
          className="text-xs text-teal-700 dark:text-[#5EEAD4] hover:text-teal-900 dark:hover:text-[#99F6E4] font-medium underline underline-offset-4 cursor-pointer"
        >
          New user? Create an account with Password &amp; OTP
        </button>
      </section>
    );
  }

  const companionName = preScreening?.companionName?.trim() || 'StillMind';
  const voiceLabel =
    preScreening?.companionVoice === 'male' ? 'Male voice' : 'Female voice';
  const avatarInitial = companionName.charAt(0).toUpperCase() || 'S';

  return (
    <section
      aria-label={`${companionName} Chat`}
      className="w-full max-w-3xl mx-auto flex-1 flex flex-col min-h-0 rounded-2xl bg-white dark:bg-[#0F1524]/95 border border-slate-200 dark:border-slate-800/90 shadow-lg dark:shadow-2xl overflow-hidden"
    >
      {/* StillMind Synced Chat Header */}
      <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800/80 bg-slate-50 dark:bg-[#12192B] flex items-center justify-between gap-4 shrink-0">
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
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {companionName}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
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
            className="min-h-[40px] sm:min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700/80 bg-white dark:bg-[#151D31] hover:bg-slate-100 dark:hover:bg-[#1B253E] disabled:opacity-50 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <SquarePen className="w-3.5 h-3.5 text-teal-700 dark:text-[#5EEAD4]" />
            <span>New Chat</span>
          </button>

          <button
            type="button"
            onClick={onSwitchToCall}
            aria-label="Switch to Voice Call"
            className="min-h-[40px] sm:min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-violet-100 hover:bg-violet-200 dark:bg-[#A78BFA]/15 dark:hover:bg-[#A78BFA]/25 border border-violet-300 dark:border-[#A78BFA]/35 text-xs font-semibold text-violet-900 dark:text-[#DDD6FE] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Phone className="w-4 h-4 text-teal-700 dark:text-[#5EEAD4]" />
            <span>{isCallActive ? 'Return to Call' : 'Voice Call'}</span>
          </button>
        </div>
      </div>

      {/* Therapist Between-Session Personalization Notice */}
      {activeCarePlans.length > 0 && (() => {
        const primaryPlan = activeCarePlans[0];
        const toneMeta = COMMUNICATION_TONE_OPTIONS.find(
          (t) => t.id === primaryPlan.communicationTone
        );
        return (
          <div className="px-5 py-2.5 border-b border-violet-200/70 dark:border-[#A78BFA]/20 bg-violet-50/60 dark:bg-[#13192B] shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-violet-900 dark:text-[#DDD6FE] min-w-0">
                <Sparkles className="w-3.5 h-3.5 text-violet-700 dark:text-[#A78BFA] shrink-0" />
                <span className="truncate">
                  Personalized by{' '}
                  <strong className="font-semibold">{primaryPlan.therapistName}</strong>
                  {toneMeta ? ` · ${toneMeta.label}` : ''}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowPlanDetails((v) => !v)}
                className="text-[11px] font-medium text-teal-700 dark:text-[#5EEAD4] hover:underline cursor-pointer shrink-0"
              >
                {showPlanDetails ? 'Hide care plan' : 'View focus & coping steps'}
              </button>
            </div>
            {showPlanDetails && (
              <div className="mt-2 pt-2 border-t border-violet-200/70 dark:border-slate-800/80 text-[11px] text-slate-700 dark:text-slate-300 space-y-1">
                {primaryPlan.keyThemesAndSolutions && (
                  <p>
                    <strong className="text-slate-900 dark:text-slate-100">
                      Agreed Solutions:{' '}
                    </strong>
                    {primaryPlan.keyThemesAndSolutions}
                  </p>
                )}
                {primaryPlan.copingExercises.length > 0 && (
                  <p>
                    <strong className="text-slate-900 dark:text-slate-100">
                      Coping Practice:{' '}
                    </strong>
                    {primaryPlan.copingExercises.join(' · ')}
                  </p>
                )}
                {primaryPlan.topicsToAvoid && (
                  <p className="text-slate-600 dark:text-slate-400">
                    Boundaries: Avoiding {primaryPlan.topicsToAvoid}
                  </p>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/* Chat Messages Area */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-3">
        {messages.length === 0 ? (
          <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center max-w-md mx-auto py-8">
            <p className="font-display text-xl text-slate-900 dark:text-slate-100 mb-2 text-balance">
              {preScreening?.preferredName && preScreening.preferredName !== 'Friend'
                ? `Hey ${preScreening.preferredName}, take your time`
                : 'Take a quiet breath and start whenever you like'}
            </p>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400 mb-6">
              Write in any regional or global language you feel at home in, or tap
              Voice Call anytime. Both stay synced so you never have to repeat yourself.
            </p>
            <div className="w-full flex sm:flex-col gap-2 overflow-x-auto sm:overflow-visible snap-x no-scrollbar pb-1">
              {STARTER_PROMPTS.map((starter) => (
                <button
                  key={starter}
                  type="button"
                  onClick={() => void submitMessage(starter)}
                  className="snap-start shrink-0 w-[85%] sm:w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#151D31] hover:bg-slate-100 dark:hover:bg-[#1B253E] border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white text-left transition-colors cursor-pointer"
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
                  <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800/80" />
                  <span className="whitespace-nowrap">
                    {item.text}
                    {item.timestamp ? ` · ${formatMessageTime(item.timestamp)}` : ''}
                  </span>
                  <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800/80" />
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
                      ? 'bg-violet-50 dark:bg-[#A78BFA]/18 border border-violet-200 dark:border-[#A78BFA]/30 text-slate-900 dark:text-slate-100 rounded-br-sm'
                      : 'bg-slate-100 dark:bg-[#151D31] border border-slate-200 dark:border-slate-800/90 text-slate-800 dark:text-slate-200 rounded-bl-sm'
                  }`}
                >
                  <p className="text-sm sm:text-[15px] leading-relaxed whitespace-pre-wrap break-words">
                    {item.text}
                  </p>
                  <div
                    className={`mt-1.5 flex items-center gap-1.5 text-[11px] ${
                      isUser ? 'justify-end text-slate-500 dark:text-slate-400' : 'justify-start text-slate-500'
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
                        className="w-3.5 h-3.5 text-teal-700 dark:text-[#5EEAD4]"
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
            <div className="px-4 py-3 rounded-2xl rounded-bl-sm bg-slate-100 dark:bg-[#151D31] border border-slate-200 dark:border-slate-800/90 flex items-center gap-1.5">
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
          className="mx-4 mb-2 px-3.5 py-2 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-xs text-rose-700 dark:text-rose-200"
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
        className="px-4 py-3 border-t border-slate-200 dark:border-slate-800/80 bg-slate-50 dark:bg-[#12192B] flex items-end gap-3 shrink-0"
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
          className="flex-1 min-h-[44px] max-h-32 px-4 py-2.5 rounded-2xl bg-white dark:bg-[#0B0F19] border border-slate-300 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-violet-600 dark:focus:border-[#A78BFA]/70 resize-none leading-relaxed"
        />
        <button
          type="submit"
          disabled={!draft.trim() || isSending}
          aria-label="Send message"
          className="w-11 h-11 rounded-full flex items-center justify-center bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] disabled:opacity-40 disabled:cursor-not-allowed text-white dark:text-[#0B0F19] transition-colors cursor-pointer shrink-0"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </section>
  );
}
