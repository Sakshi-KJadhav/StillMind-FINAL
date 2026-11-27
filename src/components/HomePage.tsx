import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Globe2, KeyRound, LogIn, ShieldCheck } from 'lucide-react';
import { StillMindLogo } from './StillMindLogo';
import calmSanctuaryImg from '../assets/images/stillmind_calm_sanctuary_1795710613092.jpg';

interface HomePageProps {
  onSignIn: () => Promise<void>;
  onOpenEmailAuth: (tab: 'signin' | 'signup') => void;
  onContinueAsGuest: () => void;
  authError: string | null;
}

const HOW_IT_WORKS_STEPS = [
  {
    num: '01.',
    title: 'Quick private check-in',
    description:
      'Review clear safety boundaries, choose an anonymous pseudonym instead of your real name, share your gender & region, and set your AI companion’s voice and nickname.',
  },
  {
    num: '02.',
    title: 'Talk or text in any regional language',
    description:
      'Start a real-time voice call or send a calm private message. Your companion mirrors your language and dialect—anywhere in the world—and respects natural thinking pauses.',
  },
  {
    num: '03.',
    title: 'Switch seamlessly between chat & call',
    description:
      'Move from texting to calling mid-conversation without repeating yourself. Both share one continuous synced thread and emotional context.',
  },
  {
    num: '04.',
    title: 'Reflect & revisit in your Memory sidebar',
    description:
      'End a call with a gentle mood reflection card and takeaways. When signed in, revisit, search, export as PDF, or erase past memories anytime.',
  },
];

const AMBIENT_MOTES = [
  { top: '14%', left: '12%', size: 3, delay: '0s', duration: '9s' },
  { top: '26%', left: '78%', size: 2, delay: '1.5s', duration: '11s' },
  { top: '42%', left: '34%', size: 2.5, delay: '3s', duration: '10s' },
  { top: '58%', left: '86%', size: 3, delay: '0.8s', duration: '12s' },
  { top: '71%', left: '19%', size: 2, delay: '2.2s', duration: '9.5s' },
  { top: '83%', left: '62%', size: 3, delay: '4s', duration: '11.5s' },
];

export function HomePage({
  onSignIn,
  onOpenEmailAuth,
  onContinueAsGuest,
  authError,
}: HomePageProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [cursorActive, setCursorActive] = useState(false);
  const [ripples, setRipples] = useState<
    Array<{ id: number; x: number; y: number }>
  >([]);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const heroVisualRef = useRef<HTMLDivElement | null>(null);
  const rippleIdRef = useRef(0);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    el.style.setProperty('--glow-x', '50%');
    el.style.setProperty('--glow-y', '22%');
  }, []);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = rootRef.current;
    if (!el) return;
    el.style.setProperty('--glow-x', `${e.clientX}px`);
    el.style.setProperty('--glow-y', `${e.clientY}px`);
    if (!cursorActive) setCursorActive(true);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const id = ++rippleIdRef.current;
    const x = e.clientX;
    const y = e.clientY;
    setRipples((prev) => [...prev.slice(-3), { id, x, y }]);
    window.setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== id));
    }, 1200);
  };

  const handleCardPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const card = e.currentTarget;
    const rect = card.getBoundingClientRect();
    card.style.setProperty('--card-x', `${e.clientX - rect.left}px`);
    card.style.setProperty('--card-y', `${e.clientY - rect.top}px`);
  };

  const handleGoogleSignIn = async () => {
    if (signingIn) return;
    setSigningIn(true);
    try {
      await onSignIn();
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div
      ref={rootRef}
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerDown}
      onPointerLeave={() => setCursorActive(false)}
      className="min-h-screen bg-[#0B0F19] text-slate-100 flex flex-col relative overflow-x-hidden"
    >
      {/* Static base twilight ambient glow */}
      <div
        className="pointer-events-none fixed inset-0 opacity-65"
        style={{
          background:
            'radial-gradient(circle at 22% 18%, rgba(167,139,250,0.08) 0%, rgba(94,234,212,0.035) 38%, rgba(11,15,25,0) 70%)',
        }}
      />

      {/* Interactive hover light that blooms smoothly wherever you move */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 transition-opacity duration-500"
        style={{
          opacity: cursorActive ? 1 : 0.35,
          background:
            'radial-gradient(620px circle at var(--glow-x, 50%) var(--glow-y, 22%), rgba(167,139,250,0.16) 0%, rgba(94,234,212,0.08) 34%, rgba(11,15,25,0) 72%)',
        }}
      />

      {/* Secondary soft ripple lantern that trails slightly tighter */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 transition-opacity duration-300"
        style={{
          opacity: cursorActive ? 0.9 : 0,
          background:
            'radial-gradient(220px circle at var(--glow-x, 50%) var(--glow-y, 22%), rgba(94,234,212,0.12) 0%, rgba(167,139,250,0.05) 48%, rgba(11,15,25,0) 75%)',
        }}
      />

      {/* Gentle drifting starlight motes */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        {AMBIENT_MOTES.map((mote, idx) => (
          <span
            key={idx}
            className="absolute rounded-full bg-[#DDD6FE]/35 animate-orb-breathe"
            style={{
              top: mote.top,
              left: mote.left,
              width: `${mote.size}px`,
              height: `${mote.size}px`,
              animationDelay: mote.delay,
              animationDuration: mote.duration,
              boxShadow: '0 0 12px rgba(94, 234, 212, 0.35)',
            }}
          />
        ))}
        {ripples.map((ripple) => (
          <span
            key={ripple.id}
            className="absolute -translate-x-1/2 -translate-y-1/2 w-28 h-28 rounded-full border border-[#5EEAD4]/30 bg-[#A78BFA]/10 animate-orb-ripple motion-reduce:hidden"
            style={{ left: `${ripple.x}px`, top: `${ripple.y}px` }}
          />
        ))}
      </div>

      {/* Top Navigation Bar (3-zone contract) */}
      <header className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-8 py-5 flex items-center justify-between gap-6 border-b border-slate-800/60">
        <a
          href="#top"
          aria-label="StillMind Home"
          className="whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#5EEAD4] rounded-lg"
        >
          <StillMindLogo size="md" />
        </a>

        <nav
          aria-label="Homepage sections"
          className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-300"
        >
          <a
            href="#how-it-works"
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            How It Works
          </a>
          <a
            href="#features"
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Features
          </a>
          <a
            href="#boundaries"
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Boundaries
          </a>
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onOpenEmailAuth('signup')}
            className="hidden sm:inline-flex min-h-[42px] items-center gap-2 px-4 py-2 rounded-xl border border-slate-700/80 bg-[#121827]/80 hover:bg-[#172033] text-slate-200 hover:text-white text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <KeyRound className="w-3.5 h-3.5 text-[#5EEAD4]" />
            <span>Create Account</span>
          </button>
          <button
            type="button"
            disabled={signingIn}
            onClick={() => onOpenEmailAuth('signin')}
            className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#A78BFA] hover:bg-[#B79CFF] active:scale-[0.99] disabled:opacity-60 text-[#0B0F19] text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0"
          >
            <LogIn className="w-4 h-4" />
            <span>{signingIn ? 'Signing in...' : 'Login'}</span>
          </button>
        </div>
      </header>

      <main id="top" className="relative z-10 flex-1">
        {/* Hero Section: Calm 2-Column Split */}
        <section className="w-full max-w-6xl mx-auto px-4 sm:px-8 pt-12 pb-16 sm:pt-16 sm:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <div className="text-xs font-medium text-slate-400 mb-4 flex flex-wrap items-center gap-2">
                <span>Private emotional support</span>
                <span aria-hidden="true">·</span>
                <span>Voice &amp; Chat</span>
                <span aria-hidden="true">·</span>
                <span>All regional languages worldwide</span>
              </div>

              <h1
                className="font-display font-medium text-slate-100 tracking-tight leading-[1.12] text-balance mb-5"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.35rem)' }}
              >
                A quiet space to talk things out—anytime your mind feels full.
              </h1>

              <p className="text-base leading-relaxed text-slate-300 max-w-xl mb-8">
                Speak out loud on a live voice call or write calmly in private
                chat whenever you need someone to listen. StillMind adapts
                naturally to your tone in every regional and global language
                around the world—without rushing your pauses or asking for your
                real name.
              </p>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onOpenEmailAuth('signin')}
                  className="min-h-[48px] inline-flex items-center justify-center gap-2.5 px-6 py-3 rounded-xl bg-[#A78BFA] hover:bg-[#B79CFF] active:scale-[0.99] text-[#0B0F19] font-semibold text-sm transition-all cursor-pointer whitespace-nowrap shadow-lg shadow-[#A78BFA]/15 hover:shadow-[#A78BFA]/30"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>Login with Password</span>
                </button>

                <button
                  type="button"
                  disabled={signingIn}
                  onClick={handleGoogleSignIn}
                  className="min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-[#5EEAD4]/45 bg-[#121827]/80 hover:bg-[#172033] hover:border-[#5EEAD4] text-slate-100 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
                >
                  <LogIn className="w-4 h-4 text-[#5EEAD4]" />
                  <span>
                    {signingIn ? 'Connecting Google...' : 'Sign in with Google'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onContinueAsGuest}
                  className="min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-slate-700/80 bg-[#121827]/70 hover:bg-[#172033] hover:border-slate-500 text-slate-200 hover:text-white text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Continue Privately as Guest</span>
                  <ArrowRight className="w-4 h-4 text-[#5EEAD4]" />
                </button>
              </div>

              {authError && (
                <p role="alert" className="mt-4 text-xs text-rose-300">
                  {authError}
                </p>
              )}

              <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-400">
                <button
                  type="button"
                  onClick={() => onOpenEmailAuth('signup')}
                  className="text-[#5EEAD4] hover:text-[#99F6E4] font-medium underline underline-offset-4 cursor-pointer"
                >
                  New user? Set password &amp; verify email via OTP
                </button>
                <span aria-hidden="true">·</span>
                <span>Or start privately as a guest anytime.</span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div
                ref={heroVisualRef}
                onPointerMove={handleCardPointerMove}
                className="group h-full min-h-[280px] sm:min-h-[360px] rounded-2xl overflow-hidden border border-slate-800/90 hover:border-[#A78BFA]/45 bg-[#111726] relative transition-colors duration-300"
              >
                {!imgFailed ? (
                  <img
                    src={calmSanctuaryImg}
                    alt="Calm twilight lakeside sanctuary under soft moonlight with gentle water ripples"
                    referrerPolicy="no-referrer"
                    onError={() => setImgFailed(true)}
                    className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                  />
                ) : (
                  <div
                    className="w-full h-full flex flex-col items-center justify-center p-8 text-center"
                    style={{
                      background:
                        'radial-gradient(circle at 50% 45%, rgba(167,139,250,0.18) 0%, rgba(94,234,212,0.08) 45%, rgba(11,15,25,1) 100%)',
                    }}
                  >
                    <StillMindLogo size="lg" showWordmark={false} />
                    <p className="mt-4 text-sm text-slate-300">
                      Quiet sanctuary for voice &amp; chat reflection
                    </p>
                  </div>
                )}
                {/* Creative interactive twilight gleam across hero artwork on hover */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500"
                  style={{
                    background:
                      'radial-gradient(320px circle at var(--card-x, 50%) var(--card-y, 50%), rgba(94,234,212,0.16) 0%, rgba(167,139,250,0.09) 45%, transparent 75%)',
                  }}
                />
                <div
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background:
                      'linear-gradient(to top, rgba(11,15,25,0.45) 0%, rgba(11,15,25,0) 40%)',
                  }}
                />
              </div>
            </div>
          </div>
        </section>

        {/* How It Works Section */}
        <section
          id="how-it-works"
          className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-16 sm:py-20 border-t border-slate-800/70"
        >
          <div className="max-w-2xl mb-12">
            <p className="text-xs font-medium text-[#5EEAD4] mb-2">
              How It Works
            </p>
            <h2 className="font-display text-2xl sm:text-4xl font-medium text-slate-100 tracking-tight text-balance">
              Thoughtful support in four unhurried steps
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
            {HOW_IT_WORKS_STEPS.map((step) => (
              <div
                key={step.num}
                className="group pt-5 border-t border-slate-800/90 hover:border-[#5EEAD4]/60 transition-colors duration-200 flex flex-col"
              >
                <span className="font-mono tabular-nums text-xs text-[#A78BFA] group-hover:text-[#5EEAD4] transition-colors mb-3">
                  {step.num}
                </span>
                <h3 className="text-base font-semibold text-slate-100 mb-2.5 leading-snug">
                  {step.title}
                </h3>
                <p className="text-sm leading-relaxed text-slate-400 group-hover:text-slate-300 transition-colors">
                  {step.description}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Features Asymmetric Bento Section */}
        <section
          id="features"
          className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-16 sm:py-20 border-t border-slate-800/70"
        >
          <div className="max-w-2xl mb-12">
            <p className="text-xs font-medium text-[#5EEAD4] mb-2">Features</p>
            <h2 className="font-display text-2xl sm:text-4xl font-medium text-slate-100 tracking-tight text-balance">
              Built to feel human, calm, and completely under your control
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <article
              onPointerMove={handleCardPointerMove}
              className="group relative overflow-hidden lg:col-span-7 rounded-2xl border border-slate-800/90 hover:border-[#A78BFA]/50 bg-[#101626]/80 p-7 sm:p-8 flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                style={{
                  background:
                    'radial-gradient(360px circle at var(--card-x, 50%) var(--card-y, 50%), rgba(167,139,250,0.14) 0%, rgba(94,234,212,0.06) 45%, transparent 75%)',
                }}
              />
              <div className="relative z-10">
                <p className="text-xs text-slate-400 mb-2">
                  Continuous Context
                </p>
                <h3 className="font-display text-xl sm:text-2xl font-medium text-slate-100 mb-3">
                  Real-Time Messaging Synced with Live Voice Calls
                </h3>
                <p className="text-sm leading-relaxed text-slate-300 max-w-xl">
                  Write quietly in StillMind’s built-in chat whenever people are
                  around, or switch to a live voice call when speaking feels
                  easier. Both share one living conversation thread—your
                  companion remembers what you texted the moment you call, and
                  what you spoke the moment you return to chat.
                </p>
              </div>
            </article>

            <article
              onPointerMove={handleCardPointerMove}
              className="group relative overflow-hidden lg:col-span-5 rounded-2xl border border-slate-800/90 hover:border-[#5EEAD4]/50 bg-[#101626]/80 p-7 sm:p-8 flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                style={{
                  background:
                    'radial-gradient(320px circle at var(--card-x, 50%) var(--card-y, 50%), rgba(94,234,212,0.14) 0%, rgba(167,139,250,0.06) 45%, transparent 75%)',
                }}
              />
              <div className="relative z-10">
                <p className="text-xs text-slate-400 mb-2">
                  Personalized Comfort
                </p>
                <h3 className="font-display text-xl sm:text-2xl font-medium text-slate-100 mb-3">
                  Choose Female or Male Voice &amp; AI Nickname
                </h3>
                <p className="text-sm leading-relaxed text-slate-300">
                  Pick the voice that feels safest for you, give your companion
                  a familiar nickname, and keep your own name pseudonymous so
                  your emotional space stays private.
                </p>
              </div>
            </article>

            <article
              onPointerMove={handleCardPointerMove}
              className="group relative overflow-hidden lg:col-span-5 rounded-2xl border border-slate-800/90 hover:border-[#5EEAD4]/50 bg-[#101626]/80 p-7 sm:p-8 flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                style={{
                  background:
                    'radial-gradient(320px circle at var(--card-x, 50%) var(--card-y, 50%), rgba(94,234,212,0.14) 0%, rgba(167,139,250,0.06) 45%, transparent 75%)',
                }}
              />
              <div className="relative z-10">
                <p className="text-xs text-slate-400 mb-2 flex items-center gap-1.5">
                  <Globe2 className="w-3.5 h-3.5 text-[#5EEAD4]" />
                  <span>Global &amp; Regional Fluency</span>
                </p>
                <h3 className="font-display text-xl sm:text-2xl font-medium text-slate-100 mb-3">
                  All Regional Languages Worldwide, Matched to Your Tone
                </h3>
                <p className="text-sm leading-relaxed text-slate-300">
                  Express yourself in any regional language or dialect across the
                  world—from Hindi, Tamil, Bengali, and Marathi to Spanish,
                  Arabic, or English. StillMind waits patiently through pauses
                  and mirrors your formality and emotional pace.
                </p>
              </div>
            </article>

            <article
              onPointerMove={handleCardPointerMove}
              className="group relative overflow-hidden lg:col-span-7 rounded-2xl border border-slate-800/90 hover:border-[#A78BFA]/50 bg-[#101626]/80 p-7 sm:p-8 flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                style={{
                  background:
                    'radial-gradient(360px circle at var(--card-x, 50%) var(--card-y, 50%), rgba(167,139,250,0.14) 0%, rgba(94,234,212,0.06) 45%, transparent 75%)',
                }}
              />
              <div className="relative z-10">
                <p className="text-xs text-slate-400 mb-2">
                  Memory &amp; Ownership
                </p>
                <h3 className="font-display text-xl sm:text-2xl font-medium text-slate-100 mb-3">
                  Dedicated Memory Sidebar &amp; Separate Account Profile
                </h3>
                <p className="text-sm leading-relaxed text-slate-300 max-w-xl">
                  Review post-call mood reflections, search past moments by
                  feeling, or download clean PDF summaries in your collapsible
                  Memory sidebar—while keeping your pseudonym, gender, region,
                  and voice preferences organized inside Account.
                </p>
              </div>
            </article>
          </div>
        </section>

        {/* Honest Boundaries & Crisis Care Section */}
        <section
          id="boundaries"
          className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-16 sm:py-20 border-t border-slate-800/70"
        >
          <div
            onPointerMove={handleCardPointerMove}
            className="group relative overflow-hidden rounded-2xl border border-slate-800/90 hover:border-[#5EEAD4]/40 bg-[#101626]/75 p-7 sm:p-10 flex flex-col lg:flex-row lg:items-center justify-between gap-8 transition-colors duration-300"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500"
              style={{
                background:
                  'radial-gradient(420px circle at var(--card-x, 50%) var(--card-y, 50%), rgba(94,234,212,0.1) 0%, rgba(167,139,250,0.05) 45%, transparent 75%)',
              }}
            />
            <div className="relative z-10 max-w-2xl space-y-3">
              <div className="inline-flex items-center gap-2 text-xs font-medium text-[#5EEAD4]">
                <ShieldCheck className="w-4 h-4" />
                <span>Clear Boundaries &amp; Safety</span>
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-medium text-slate-100 tracking-tight text-balance">
                We are not replacing a human therapist
              </h2>
              <p className="text-sm leading-relaxed text-slate-300">
                StillMind is an AI emotional support companion designed for
                reflective listening—not a licensed therapist, psychologist, or
                medical provider. It cannot diagnose conditions or prescribe
                medication. If you are in urgent distress, please connect with a
                human crisis helpline right away (Vandrevala Foundation +91 9999
                666 555 · Kiran 1800-599-0019 · Tele-MANAS 14416).
              </p>
            </div>

            <div className="relative z-10 flex flex-col sm:flex-row lg:flex-col gap-3 shrink-0">
              <button
                type="button"
                disabled={signingIn}
                onClick={handleGoogleSignIn}
                className="min-h-[46px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#A78BFA] hover:bg-[#B79CFF] text-[#0B0F19] font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                <LogIn className="w-4 h-4" />
                <span>{signingIn ? 'Signing in...' : 'Sign in with Google'}</span>
              </button>
              <button
                type="button"
                onClick={onContinueAsGuest}
                className="min-h-[46px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl border border-slate-700/80 hover:bg-slate-800/70 text-slate-200 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>Start as Guest</span>
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-8 py-8 border-t border-slate-800/70 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-400">
        <StillMindLogo size="sm" />
        <div className="flex flex-wrap items-center gap-6">
          <a href="#how-it-works" className="hover:text-slate-200 transition-colors">
            How It Works
          </a>
          <a href="#features" className="hover:text-slate-200 transition-colors">
            Features
          </a>
          <a href="#boundaries" className="hover:text-slate-200 transition-colors">
            Boundaries
          </a>
        </div>
        <p className="text-slate-500">
          Pseudonymous AI emotional support · All regional languages
        </p>
      </footer>
    </div>
  );
}
