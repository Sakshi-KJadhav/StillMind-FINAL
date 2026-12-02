import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Globe2,
  KeyRound,
  LogIn,
  Phone,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Video,
} from 'lucide-react';
import { StillMindLogo } from './StillMindLogo';
import { ThemeToggle } from './ThemeToggle';
import { SwipeDeck } from './SwipeDeck';
import {
  PRACTICE_TYPE_LABELS,
  type TherapistProfilePublic,
} from '../shared/therapists';
import calmSanctuaryImg from '../assets/images/stillmind_calm_sanctuary_1795710613092.jpg';
import therapistUntanglingImg from '../assets/images/therapist_untangling_thoughts_1795782890072.jpg';
import voiceSanctuaryImg from '../assets/images/voice_reflection_sanctuary_1795782890364.jpg';
import clarityJournalImg from '../assets/images/clarity_memory_journal_1795782890283.jpg';

interface HomePageProps {
  onSignIn: () => Promise<void>;
  onOpenEmailAuth: (tab: 'signin' | 'signup') => void;
  onContinueAsGuest: () => void;
  authError: string | null;
  hasTherapistProfile?: boolean;
  onConnectTherapists: () => void;
  onOpenApplyTherapistPage: () => void;
  onOpenTherapistDesk: () => void;
}

const HOW_IT_WORKS_STEPS = [
  {
    num: '01.',
    title: 'Quick private check-in',
    description:
      'Review clear boundaries, choose an anonymous pseudonym instead of your real name, share your region, and pick your AI companion’s voice and nickname.',
  },
  {
    num: '02.',
    title: 'Talk or text in any language',
    description:
      'Start a live voice call or send a calm message. Your companion adapts to your regional dialect and natural pauses without rushing you.',
  },
  {
    num: '03.',
    title: 'Switch seamlessly between chat & call',
    description:
      'Move from texting to calling mid-conversation without repeating yourself. Both stay synced inside your private logged-in account.',
  },
  {
    num: '04.',
    title: 'Connect with a therapist with clarity',
    description:
      'Whenever you want human guidance, connect over video or voice with verified therapists who receive your saved reflection summary automatically.',
  },
];

const VISUAL_STORY_SLIDES = [
  {
    id: 'untangle',
    tabLabel: 'Untangling Thoughts',
    kicker: 'Human Care & Clarity',
    title: 'When your thoughts feel tangled, a therapist helps you sort each thread',
    description:
      'Overthinking often turns clear feelings into a knot. Connect directly over private video or voice with verified freelance therapists who see your saved StillMind reflection summary automatically—so you spend your session untangling what matters instead of starting from scratch.',
    image: therapistUntanglingImg,
    alt: 'Editorial illustration of a compassionate therapist sitting across from a user, gently untangling a swirling knot of thoughts into calm violet and teal ribbons',
  },
  {
    id: 'voice-call',
    tabLabel: 'Calm Voice Space',
    kicker: 'Natural Conversation',
    title: 'Speak aloud in your own tone—like calling a calm listener',
    description:
      'Talk freely in Hindi, Hinglish, English, or any regional language worldwide. StillMind listens patiently through pauses, mirrors your pace, and asks gentle questions that help you discover what you really feel.',
    image: voiceSanctuaryImg,
    alt: 'Editorial illustration of a person seated calmly by a dusk window on a peaceful voice call with gentle lavender and teal soundwave ribbons',
  },
  {
    id: 'clarity-memory',
    tabLabel: 'Clear Reflections',
    kicker: 'Structured Memory',
    title: 'Turn heavy late-night thoughts into clear, searchable takeaways',
    description:
      'Every logged-in call ends with a quiet mood snapshot and 3 readable takeaways saved to your private Reflections & Memory tab—exportable as PDF or shareable seamlessly when you talk to a therapist.',
    image: clarityJournalImg,
    alt: 'Editorial illustration of loose swirling paper ribbons weaving into an open, calm structured reflection journal on a wooden desk',
  },
];

const FEATURE_CARDS = [
  {
    kicker: 'Continuous Context',
    title: 'Real-Time Messaging Synced with Live Voice Calls',
    description:
      'Write quietly in StillMind’s built-in chat whenever people are around, or switch to a live voice call when speaking feels easier. Both share one living thread inside your logged-in account.',
    spanClass: 'lg:col-span-7',
  },
  {
    kicker: 'Personalized Comfort',
    title: 'Choose Female or Male Voice & AI Nickname',
    description:
      'Pick the voice that feels safest for you, give your companion a familiar nickname, and keep your own display alias completely pseudonymous.',
    spanClass: 'lg:col-span-5',
  },
  {
    kicker: 'Global & Regional Fluency',
    title: 'All Regional Languages Worldwide, Matched to Your Tone',
    description:
      'Express yourself naturally—from Hindi, Tamil, Bengali, and Marathi to Spanish, Arabic, or English. StillMind waits patiently through pauses.',
    spanClass: 'lg:col-span-5',
    hasGlobe: true,
  },
  {
    kicker: 'Memory & Ownership',
    title: 'Private Chat Sidebar & Separate Reflections Memory',
    description:
      'Your chats and saved reflections stay strictly behind your login. Revisit conversations in the sidebar or search and export reflection cards inside Account.',
    spanClass: 'lg:col-span-7',
  },
];

const QUICK_SECTIONS = [
  { href: '#top', label: 'Overview' },
  { href: '#untangling-thoughts', label: 'Untangling Thoughts' },
  { href: '#how-it-works', label: 'How It Works' },
  { href: '#features', label: 'Features' },
  { href: '#therapists', label: 'Therapists' },
  { href: '#boundaries', label: 'Boundaries' },
];

export function HomePage({
  onSignIn,
  onOpenEmailAuth,
  onContinueAsGuest,
  authError,
  hasTherapistProfile = false,
  onConnectTherapists,
  onOpenApplyTherapistPage,
  onOpenTherapistDesk,
}: HomePageProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [failedStorySlides, setFailedStorySlides] = useState<Record<string, boolean>>({});
  const [availableTherapists, setAvailableTherapists] = useState<
    TherapistProfilePublic[]
  >([]);
  const [loadingTherapists, setLoadingTherapists] = useState(true);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/therapists/recommended?availableOnly=true');
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && Array.isArray(data.therapists)) {
          setAvailableTherapists(data.therapists.slice(0, 4));
        }
      } catch {
        // Ignore network failure on public preview
      } finally {
        if (!cancelled) setLoadingTherapists(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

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
      className="min-h-screen bg-[#F7F9FC] dark:bg-[#0B0F19] text-slate-900 dark:text-slate-100 flex flex-col relative overflow-x-hidden transition-colors duration-200"
    >
      {/* Subtle twilight ambient glow (softened for readability in both themes) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-60 dark:opacity-70"
        style={{
          background:
            'radial-gradient(circle at 22% 14%, rgba(124,58,237,0.07) 0%, rgba(13,148,136,0.045) 38%, transparent 70%)',
        }}
      />

      {/* Top Navigation Bar (Clean 3-Zone Contract) */}
      <header className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-8 py-4 sm:py-5 flex items-center justify-between gap-6 border-b border-slate-200/90 dark:border-slate-800/70">
        <a
          href="#top"
          aria-label="StillMind Home"
          className="whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-600 dark:focus-visible:outline-[#5EEAD4] rounded-lg"
        >
          <StillMindLogo size="md" />
        </a>

        <nav
          aria-label="Homepage sections"
          className="hidden lg:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300"
        >
          <a
            href="#untangling-thoughts"
            className="hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Clarity &amp; Care
          </a>
          <a
            href="#how-it-works"
            className="hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            How It Works
          </a>
          <a
            href="#features"
            className="hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Features
          </a>
          <a
            href="#therapists"
            className="hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Therapists
          </a>
          <a
            href="/apply-therapist"
            onClick={(e) => {
              e.preventDefault();
              onOpenApplyTherapistPage();
            }}
            className="hover:text-teal-700 dark:hover:text-[#5EEAD4] transition-colors whitespace-nowrap shrink-0"
          >
            Apply as Therapist
          </a>
        </nav>

        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          <ThemeToggle />
          <button
            type="button"
            disabled={signingIn}
            onClick={() => onOpenEmailAuth('signin')}
            className="min-h-[38px] sm:min-h-[42px] inline-flex items-center gap-2 px-4 sm:px-5 py-2 rounded-xl bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] active:scale-[0.99] disabled:opacity-60 text-white dark:text-[#0B0F19] text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0"
          >
            <LogIn className="w-4 h-4" />
            <span>{signingIn ? 'Signing in...' : 'Login'}</span>
          </button>
        </div>
      </header>

      {/* Easy Swipeable Quick-Jump Strip for Touch & Narrow Viewports */}
      <div className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-8 pt-3 lg:hidden">
        <div
          aria-label="Swipe through page sections"
          className="flex items-center gap-2 overflow-x-auto snap-x no-scrollbar pb-1"
        >
          {QUICK_SECTIONS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="snap-start min-h-[36px] inline-flex items-center px-3.5 py-1.5 rounded-lg bg-white dark:bg-[#111726] border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white whitespace-nowrap shrink-0"
            >
              {item.label}
            </a>
          ))}
          <a
            href="/apply-therapist"
            onClick={(e) => {
              e.preventDefault();
              onOpenApplyTherapistPage();
            }}
            className="snap-start min-h-[36px] inline-flex items-center px-3.5 py-1.5 rounded-lg bg-teal-50 dark:bg-[#5EEAD4]/10 border border-teal-200 dark:border-[#5EEAD4]/35 text-xs font-medium text-teal-800 dark:text-[#5EEAD4] whitespace-nowrap shrink-0"
          >
            Apply as Therapist
          </a>
        </div>
      </div>

      <main id="top" className="relative z-10 flex-1">
        {/* Hero Section: Calm, Highly Readable 2-Column Split */}
        <section className="w-full max-w-6xl mx-auto px-4 sm:px-8 pt-10 pb-14 sm:pt-16 sm:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <div className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-4 flex flex-wrap items-center gap-2">
                <span>Private emotional support</span>
                <span aria-hidden="true">·</span>
                <span>Voice &amp; Chat</span>
                <span aria-hidden="true">·</span>
                <span>All regional languages</span>
              </div>

              <h1
                className="font-display font-medium text-slate-900 dark:text-slate-100 tracking-tight leading-[1.12] text-balance mb-5"
                style={{ fontSize: 'clamp(2.15rem, 4vw, 3.35rem)' }}
              >
                A quiet space to untangle your thoughts—anytime your mind feels full.
              </h1>

              <p className="text-base leading-relaxed text-slate-700 dark:text-slate-300 max-w-xl mb-8">
                Speak out loud on a live voice call, reflect privately in chat,
                or connect directly with verified therapists when you want human
                guidance. Clear, calm, and easy to explore at your own pace.
              </p>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onOpenEmailAuth('signin')}
                  className="min-h-[48px] inline-flex items-center justify-center gap-2.5 px-6 py-3 rounded-xl bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] active:scale-[0.99] text-white dark:text-[#0B0F19] font-semibold text-sm transition-all cursor-pointer whitespace-nowrap shadow-sm"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>Login with Password</span>
                </button>

                <button
                  type="button"
                  disabled={signingIn}
                  onClick={handleGoogleSignIn}
                  className="min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-teal-600/40 dark:border-[#5EEAD4]/45 bg-white dark:bg-[#121827] hover:bg-teal-50/70 dark:hover:bg-[#172033] text-slate-800 dark:text-slate-100 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shadow-xs dark:shadow-none"
                >
                  <LogIn className="w-4 h-4 text-teal-700 dark:text-[#5EEAD4]" />
                  <span>
                    {signingIn ? 'Connecting Google...' : 'Sign in with Google'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onContinueAsGuest}
                  className="min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-slate-300 dark:border-slate-700/80 bg-white dark:bg-[#121827]/70 hover:bg-slate-100 dark:hover:bg-[#172033] text-slate-700 dark:text-slate-200 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Try Live Voice Call</span>
                  <ArrowRight className="w-4 h-4 text-teal-700 dark:text-[#5EEAD4]" />
                </button>
              </div>

              {authError && (
                <div
                  role="alert"
                  className="mt-4 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 space-y-1.5"
                >
                  <p>{authError}</p>
                  <button
                    type="button"
                    onClick={() => onOpenEmailAuth('signin')}
                    className="font-semibold text-violet-700 dark:text-[#A78BFA] underline underline-offset-4 cursor-pointer"
                  >
                    Use Password or Create Account (OTP) →
                  </button>
                </div>
              )}

              <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600 dark:text-slate-400">
                <button
                  type="button"
                  onClick={() => onOpenEmailAuth('signup')}
                  className="text-teal-700 dark:text-[#5EEAD4] hover:text-teal-900 dark:hover:text-[#99F6E4] font-medium underline underline-offset-4 cursor-pointer"
                >
                  New user? Create account with Password &amp; OTP
                </button>
                <span aria-hidden="true">·</span>
                <span>Login required to view saved chats &amp; memory.</span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="group h-full min-h-[280px] sm:min-h-[380px] rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111726] relative shadow-sm dark:shadow-none">
                {!heroImgFailed ? (
                  <img
                    src={calmSanctuaryImg}
                    alt="Calm twilight lakeside sanctuary under soft moonlight with gentle water ripples"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.02]"
                  />
                ) : (
                  <div
                    className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-slate-100 dark:bg-[#111726]"
                  >
                    <StillMindLogo size="lg" showWordmark={false} />
                    <p className="mt-4 text-sm text-slate-700 dark:text-slate-300">
                      Quiet sanctuary for voice, chat &amp; human care
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Visual Graphic Showcase: User & Therapist Untangling Thoughts + Swipeable Stories */}
        <section
          id="untangling-thoughts"
          className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-14 sm:py-18 border-t border-slate-200 dark:border-slate-800/70"
        >
          <div className="max-w-2xl mb-8">
            <p className="text-xs font-semibold text-teal-700 dark:text-[#5EEAD4] mb-2">
              Visual Guide · Swipe Through Options
            </p>
            <h2 className="font-display text-2xl sm:text-4xl font-medium text-slate-900 dark:text-slate-100 tracking-tight text-balance">
              See how StillMind helps untangle heavy thoughts into calm clarity
            </h2>
          </div>

          <SwipeDeck
            itemsCount={VISUAL_STORY_SLIDES.length}
            labels={VISUAL_STORY_SLIDES.map((s) => s.tabLabel)}
            ariaLabel="Visual story showcase"
          >
            {VISUAL_STORY_SLIDES.map((slide) => {
              const failed = Boolean(failedStorySlides[slide.id]);
              return (
                <article
                  key={slide.id}
                  className="snap-start shrink-0 w-[92%] sm:w-[88%] lg:w-full rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#101626]/90 overflow-hidden shadow-sm dark:shadow-none grid grid-cols-1 lg:grid-cols-12 items-stretch"
                >
                  <div className="lg:col-span-6 bg-slate-100 dark:bg-[#0D1322] min-h-[240px] sm:min-h-[300px]">
                    {!failed ? (
                      <img
                        src={slide.image}
                        alt={slide.alt}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedStorySlides((prev) => ({
                            ...prev,
                            [slide.id]: true,
                          }))
                        }
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center">
                        <Sparkles className="w-8 h-8 text-violet-700 dark:text-[#A78BFA] mb-3" />
                        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                          {slide.tabLabel}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="lg:col-span-6 p-6 sm:p-9 flex flex-col justify-center space-y-4">
                    <span className="text-xs font-semibold text-teal-700 dark:text-[#5EEAD4]">
                      {slide.kicker}
                    </span>
                    <h3 className="font-display text-xl sm:text-2xl font-medium text-slate-900 dark:text-slate-100 leading-snug text-balance">
                      {slide.title}
                    </h3>
                    <p className="text-sm sm:text-[15px] leading-relaxed text-slate-700 dark:text-slate-300">
                      {slide.description}
                    </p>
                    <div className="pt-2 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={
                          slide.id === 'untangle'
                            ? onConnectTherapists
                            : () => onOpenEmailAuth('signin')
                        }
                        className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] text-white dark:text-[#0B0F19] text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <span>
                          {slide.id === 'untangle'
                            ? 'Browse Available Therapists'
                            : 'Open Private Workspace'}
                        </span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </SwipeDeck>
        </section>

        {/* How It Works Section — Swipeable on Mobile/Tablet, Clean Grid on Desktop */}
        <section
          id="how-it-works"
          className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-14 sm:py-18 border-t border-slate-200 dark:border-slate-800/70"
        >
          <div className="max-w-2xl mb-10">
            <p className="text-xs font-semibold text-teal-700 dark:text-[#5EEAD4] mb-2">
              How It Works
            </p>
            <h2 className="font-display text-2xl sm:text-4xl font-medium text-slate-900 dark:text-slate-100 tracking-tight text-balance">
              Thoughtful support in four unhurried steps
            </h2>
          </div>

          <div className="flex lg:grid lg:grid-cols-4 gap-5 lg:gap-8 overflow-x-auto lg:overflow-visible snap-x snap-mandatory no-scrollbar pb-2">
            {HOW_IT_WORKS_STEPS.map((step) => (
              <div
                key={step.num}
                className="snap-start shrink-0 w-[82%] sm:w-[48%] lg:w-auto rounded-2xl lg:rounded-none border border-slate-200 dark:border-slate-800/90 lg:border-0 lg:border-t bg-white dark:bg-[#101626] lg:bg-transparent dark:lg:bg-transparent p-5 lg:p-0 lg:pt-5 shadow-xs lg:shadow-none flex flex-col"
              >
                <span className="font-mono tabular-nums text-xs font-semibold text-violet-700 dark:text-[#A78BFA] mb-3">
                  {step.num}
                </span>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-2.5 leading-snug">
                  {step.title}
                </h3>
                <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  {step.description}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Features Asymmetric Bento Section — Swipeable on Narrow Screens */}
        <section
          id="features"
          className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-14 sm:py-18 border-t border-slate-200 dark:border-slate-800/70"
        >
          <div className="max-w-2xl mb-10">
            <p className="text-xs font-semibold text-teal-700 dark:text-[#5EEAD4] mb-2">
              Features
            </p>
            <h2 className="font-display text-2xl sm:text-4xl font-medium text-slate-900 dark:text-slate-100 tracking-tight text-balance">
              Built to feel human, calm, and completely under your control
            </h2>
          </div>

          <div className="flex lg:grid lg:grid-cols-12 gap-5 overflow-x-auto lg:overflow-visible snap-x snap-mandatory no-scrollbar pb-2">
            {FEATURE_CARDS.map((card) => (
              <article
                key={card.title}
                className={`snap-start shrink-0 w-[88%] sm:w-[68%] lg:w-auto ${card.spanClass} rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#101626]/85 p-6 sm:p-8 flex flex-col justify-between shadow-xs dark:shadow-none transition-colors`}
              >
                <div>
                  <p className="text-xs font-medium text-teal-700 dark:text-[#5EEAD4] mb-2 flex items-center gap-1.5">
                    {card.hasGlobe && <Globe2 className="w-3.5 h-3.5" />}
                    <span>{card.kicker}</span>
                  </p>
                  <h3 className="font-display text-xl sm:text-2xl font-medium text-slate-900 dark:text-slate-100 mb-3 leading-snug">
                    {card.title}
                  </h3>
                  <p className="text-sm sm:text-[15px] leading-relaxed text-slate-700 dark:text-slate-300 max-w-xl">
                    {card.description}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* Live Available & Recommended Human Therapists Section */}
        <section
          id="therapists"
          className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-14 sm:py-18 border-t border-slate-200 dark:border-slate-800/70"
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold text-teal-700 dark:text-[#5EEAD4] mb-2">
                Licensed Human Care
              </p>
              <h2 className="font-display text-2xl sm:text-4xl font-medium text-slate-900 dark:text-slate-100 tracking-tight text-balance">
                Connect with recommended &amp; available therapists over video or
                voice
              </h2>
              <p className="text-sm sm:text-[15px] leading-relaxed text-slate-700 dark:text-slate-300 mt-3">
                Connect directly on a private video or voice call with verified
                practitioners who are online right now. Under StillMind Terms &amp;
                Conditions, your saved AI reflection memory is shared
                automatically so you never have to repeat yourself.
              </p>
            </div>

            <button
              type="button"
              onClick={onConnectTherapists}
              className="min-h-[46px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] text-white dark:text-[#0B0F19] font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 self-start md:self-auto"
            >
              <Video className="w-4 h-4" />
              <span>Find Available Therapists</span>
            </button>
          </div>

          {loadingTherapists ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#101626]/75 p-8 text-center text-sm text-slate-600 dark:text-slate-400">
              Checking live therapist availability...
            </div>
          ) : availableTherapists.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#101626]/75 p-7 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-6 shadow-xs dark:shadow-none">
              <div className="space-y-2 max-w-xl">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-200">
                  <Stethoscope className="w-4 h-4 text-teal-700 dark:text-[#5EEAD4]" />
                  <span>No certified freelance therapists are online yet</span>
                </div>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  StillMind never shows synthetic or placeholder doctors. Every
                  listed therapist applies with verified RCI/board licensing or
                  supervised clinical credentials and toggles live availability.
                </p>
              </div>
              <a
                href="/apply-therapist"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenApplyTherapistPage();
                }}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border border-teal-600/45 dark:border-[#5EEAD4]/50 bg-teal-50/70 dark:bg-[#121827] hover:bg-teal-100/70 dark:hover:bg-[#172033] text-xs font-semibold text-teal-800 dark:text-[#5EEAD4] transition-colors whitespace-nowrap shrink-0"
              >
                <span>Apply as First Therapist</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>
          ) : (
            <div className="flex md:grid md:grid-cols-2 gap-5 overflow-x-auto md:overflow-visible snap-x snap-mandatory no-scrollbar pb-2">
              {availableTherapists.map((t) => (
                <article
                  key={t.id}
                  className="snap-start shrink-0 w-[88%] md:w-auto rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#101626]/80 p-6 flex flex-col justify-between gap-4 shadow-xs dark:shadow-none"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                          {t.fullName}
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                          {PRACTICE_TYPE_LABELS[t.practiceType]} ·{' '}
                          {t.qualification}
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-teal-700 dark:text-[#5EEAD4] shrink-0">
                        Available now
                      </span>
                    </div>

                    <div className="text-xs text-slate-700 dark:text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-mono text-[11px] text-teal-700 dark:text-[#5EEAD4]">
                        {t.licenseNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {t.yearsExperience} yrs exp
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{t.languages.slice(0, 3).join(', ')}</span>
                    </div>

                    <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed line-clamp-2">
                      {t.bio}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800/80 flex items-center justify-between gap-3">
                    <div className="text-[11px] text-slate-600 dark:text-slate-400 flex items-center gap-3">
                      {t.supportsVideo && (
                        <span className="inline-flex items-center gap-1">
                          <Video className="w-3.5 h-3.5 text-violet-700 dark:text-[#A78BFA]" />
                          <span>Video</span>
                        </span>
                      )}
                      {t.supportsVoice && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="w-3.5 h-3.5 text-teal-700 dark:text-[#5EEAD4]" />
                          <span>Voice</span>
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={onConnectTherapists}
                      className="min-h-[38px] px-4 py-1.5 rounded-xl bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] text-white dark:text-[#0B0F19] text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Connect Now
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* Dedicated Callout Linking to Separate Freelance Therapist Portal Page */}
        <section
          id="for-therapists"
          className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-14 sm:py-18 border-t border-slate-200 dark:border-slate-800/70"
        >
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#101626]/80 p-7 sm:p-10 flex flex-col lg:flex-row lg:items-center justify-between gap-8 shadow-xs dark:shadow-none">
            <div className="max-w-2xl space-y-3">
              <p className="text-xs font-semibold text-teal-700 dark:text-[#5EEAD4]">
                For Therapists &amp; Counselors
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-medium text-slate-900 dark:text-slate-100 tracking-tight text-balance">
                Independent practice with verified licensing &amp; client care continuity
              </h2>
              <p className="text-sm sm:text-[15px] leading-relaxed text-slate-700 dark:text-slate-300">
                Licensed clinical psychologists and supervised counselors can
                apply on our dedicated practitioner page, verify registration
                credentials, accept ethical &amp; confidentiality terms, and
                connect with clients over live video or voice calls.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row lg:flex-col gap-3 shrink-0">
              <a
                href="/apply-therapist"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenApplyTherapistPage();
                }}
                className="min-h-[46px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-[#5EEAD4] dark:hover:bg-[#82F0DF] text-white dark:text-[#0B0F19] font-semibold text-sm transition-colors whitespace-nowrap"
              >
                <Stethoscope className="w-4 h-4" />
                <span>Apply as Freelance Therapist</span>
                <ArrowRight className="w-4 h-4" />
              </a>
              <a
                href="/therapist-desk"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenTherapistDesk();
                }}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700/80 bg-slate-50 dark:bg-[#121827] hover:bg-slate-100 dark:hover:bg-[#172033] text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors whitespace-nowrap"
              >
                <span>
                  {hasTherapistProfile
                    ? 'Open Your Therapist Desk'
                    : 'Practitioner Desk Login'}
                </span>
              </a>
            </div>
          </div>
        </section>

        {/* Honest Boundaries & Crisis Care Section */}
        <section
          id="boundaries"
          className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-14 sm:py-18 border-t border-slate-200 dark:border-slate-800/70"
        >
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#101626]/75 p-7 sm:p-10 flex flex-col lg:flex-row lg:items-center justify-between gap-8 shadow-xs dark:shadow-none">
            <div className="max-w-2xl space-y-3">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-teal-700 dark:text-[#5EEAD4]">
                <ShieldCheck className="w-4 h-4" />
                <span>Clear Boundaries &amp; Safety</span>
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-medium text-slate-900 dark:text-slate-100 tracking-tight text-balance">
                AI reflection beside you — human therapists when you want them
              </h2>
              <p className="text-sm sm:text-[15px] leading-relaxed text-slate-700 dark:text-slate-300">
                StillMind’s AI companion is built for everyday reflective
                listening and cannot diagnose or prescribe medication. Whenever
                you choose to connect with a certified freelance therapist on
                this platform, your saved reflection memory is shared
                automatically for continuity. In urgent distress, contact a
                crisis helpline immediately (Vandrevala Foundation +91 9999 666
                555 · Kiran 1800-599-0019 · Tele-MANAS 14416).
              </p>
            </div>

            <div className="flex flex-col sm:flex-row lg:flex-col gap-3 shrink-0">
              <button
                type="button"
                disabled={signingIn}
                onClick={handleGoogleSignIn}
                className="min-h-[46px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] text-white dark:text-[#0B0F19] font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                <LogIn className="w-4 h-4" />
                <span>{signingIn ? 'Signing in...' : 'Sign in with Google'}</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenEmailAuth('signin')}
                className="min-h-[46px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl border border-slate-300 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800/70 text-slate-800 dark:text-slate-200 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>Login with Password</span>
              </button>
            </div>
          </div>
          {authError && (
            <p
              role="alert"
              className="mt-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300"
            >
              {authError}
            </p>
          )}
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-8 py-8 border-t border-slate-200 dark:border-slate-800/70 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-400">
        <StillMindLogo size="sm" />
        <div className="flex flex-wrap items-center gap-6">
          <a href="#untangling-thoughts" className="hover:text-slate-900 dark:hover:text-slate-200 transition-colors">
            Clarity &amp; Care
          </a>
          <a href="#how-it-works" className="hover:text-slate-900 dark:hover:text-slate-200 transition-colors">
            How It Works
          </a>
          <a href="#features" className="hover:text-slate-900 dark:hover:text-slate-200 transition-colors">
            Features
          </a>
          <a href="#therapists" className="hover:text-slate-900 dark:hover:text-slate-200 transition-colors">
            Therapists
          </a>
          <a
            href="/apply-therapist"
            onClick={(e) => {
              e.preventDefault();
              onOpenApplyTherapistPage();
            }}
            className="hover:text-slate-900 dark:hover:text-slate-200 transition-colors"
          >
            Apply as Therapist
          </a>
        </div>
        <p className="text-slate-500">
          Pseudonymous AI companion &amp; verified freelance therapists
        </p>
      </footer>
    </div>
  );
}
