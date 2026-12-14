import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Globe2,
  KeyRound,
  LogIn,
  Phone,
  ShieldCheck,
  Stethoscope,
  Video,
} from 'lucide-react';
import { StillMindLogo } from './StillMindLogo';
import { ThemeToggle } from './ThemeToggle';
import { NeuralNetworkCanvas } from './NeuralNetworkCanvas';
import { UntangleTransitionOverlay } from './MotionVisuals';
import { StableVsStressedShowcase } from './StableVsStressedShowcase';
import {
  PRACTICE_TYPE_LABELS,
  type TherapistProfilePublic,
} from '../shared/therapists';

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
    title: 'Pick one therapist & keep them',
    description:
      'Complete a quick match screening, browse verified profiles, choose one practitioner who fits your goals, and keep them for recurring weekly sessions (e.g. every Tuesday at 5 PM).',
  },
  {
    num: '02.',
    title: 'Start with a 15-min Chemistry Call',
    description:
      'Before committing to a full session, book a free or low-cost 15-minute intro call (via voice, video, phone, or WhatsApp) to feel out their vibe and share high-level goals.',
  },
  {
    num: '03.',
    title: 'Pick up right where you left off',
    description:
      'Your therapist keeps private, ethically protected clinical case notes on your history, triggers, and progress—never shared with anyone else unless there is an immediate safety risk.',
  },
  {
    num: '04.',
    title: 'Switch only if you choose to',
    description:
      'We never randomly rotate practitioners. You stay paired with your kept therapist week after week—and between sessions, your AI companion reinforces their exact guidance.',
  },
];

const FEATURE_CARDS = [
  {
    kicker: 'One Kept Therapist',
    title: 'Choose one practitioner and book recurring sessions exclusively with them',
    description:
      'Stop re-explaining your past to strangers. Whether you want structured CBT, somatic grounding, or relational clarity, you lock in one therapist, set a weekly time, and switch only if you decide to.',
    spanClass: 'lg:col-span-7',
  },
  {
    kicker: 'Chemistry Call First',
    title: 'A 15-minute vibe check before you share deep personal details',
    description:
      'Meet first for a free or low-cost 15-minute Chemistry Call over phone, WhatsApp, voice, or video to align on high-level goals before opening up in full 50-minute sessions.',
    spanClass: 'lg:col-span-5',
  },
  {
    kicker: 'Strict Confidentiality',
    title: 'Private clinical case notes bound by ethics and privacy law',
    description:
      'Your therapist maintains strictly confidential notes tracking your triggers, history, and progress—locked to their clinical desk alone unless an immediate safety risk requires protection.',
    spanClass: 'lg:col-span-5',
    hasGlobe: true,
  },
  {
    kicker: 'Aligned Between Sessions',
    title: 'Therapist-guided AI care, native languages & 10-min call guarantee',
    description:
      'Between appointments, StillMind’s AI follows the tone and exercises set by your therapist, across Hindi, Tamil, Bengali, English, and more—with transparent UPI QR escrow.',
    spanClass: 'lg:col-span-7',
  },
];

const QUICK_SECTIONS = [
  { href: '#top', label: 'Overview' },
  { href: '#mind-state', label: 'Mind State' },
  { href: '#how-it-works', label: 'Care Loop' },
  { href: '#features', label: 'Why It Works' },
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
  const [availableTherapists, setAvailableTherapists] = useState<
    TherapistProfilePublic[]
  >([]);
  const [loadingTherapists, setLoadingTherapists] = useState(true);
  const [transitionActive, setTransitionActive] = useState(false);
  const [transitionCaption, setTransitionCaption] = useState<string | null>(null);

  const heroStageRef = useRef<HTMLElement | null>(null);
  const heroOverlayRef = useRef<HTMLDivElement | null>(null);
  const transitionTimerRef = useRef<number | null>(null);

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

  useEffect(() => {
    return () => {
      if (transitionTimerRef.current !== null) {
        window.clearTimeout(transitionTimerRef.current);
      }
    };
  }, []);

  const triggerUntangle = useCallback(
    (caption: string, action: () => void) => {
      if (transitionTimerRef.current !== null) {
        window.clearTimeout(transitionTimerRef.current);
      }
      const reduced =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      setTransitionCaption(caption);
      setTransitionActive(true);
      transitionTimerRef.current = window.setTimeout(
        () => {
          setTransitionActive(false);
          action();
        },
        reduced ? 140 : 580
      );
    },
    []
  );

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
    <div className="min-h-screen bg-[#F7F9FC] dark:bg-[#050507] text-slate-900 dark:text-slate-100 flex flex-col relative overflow-x-clip transition-colors duration-200">
      {/* Interactive Playable 3D Neural Network Canvas */}
      <NeuralNetworkCanvas
        stageRef={heroStageRef}
        overlayRef={heroOverlayRef}
      />

      {/* Tactile Meditative "Untangling Thoughts" Action Transition */}
      <UntangleTransitionOverlay
        active={transitionActive}
        caption={transitionCaption}
      />

      {/* Sticky Top Navigation Bar (Strict 3-Zone Editorial Contract) */}
      <header className="sticky top-0 z-30 w-full backdrop-blur-xl bg-[#F7F9FC]/80 dark:bg-[#050507]/75 border-b border-slate-200/80 dark:border-white/[0.08]">
        <div className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-3.5 sm:py-4 flex items-center justify-between gap-8">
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
              href="#how-it-works"
              className="hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Care Loop
            </a>
            <a
              href="#mind-state"
              className="hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Mind State
            </a>
            <a
              href="#features"
              className="hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Why It Works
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
                triggerUntangle(
                  'Opening practitioner application',
                  onOpenApplyTherapistPage
                );
              }}
              className="hover:text-teal-700 dark:hover:text-[#5EEAD4] transition-colors whitespace-nowrap shrink-0"
            >
              Apply as Therapist
            </a>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <ThemeToggle />
            <button
              type="button"
              disabled={signingIn}
              onClick={() =>
                triggerUntangle('Opening your quiet space', () =>
                  onOpenEmailAuth('signin')
                )
              }
              className="min-h-[40px] inline-flex items-center gap-2 px-4 sm:px-5 py-2 rounded-xl bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] active:scale-[0.99] disabled:opacity-60 text-white dark:text-[#050507] text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogIn className="w-4 h-4" />
              <span>{signingIn ? 'Signing in...' : 'Login'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Easy Swipeable Quick-Jump Strip for Touch & Narrow Viewports */}
      <div className="relative z-20 w-full max-w-6xl mx-auto px-4 sm:px-8 pt-3 lg:hidden">
        <div
          aria-label="Swipe through page sections"
          className="flex items-center gap-2 overflow-x-auto snap-x no-scrollbar pb-1"
        >
          {QUICK_SECTIONS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="snap-start min-h-[36px] inline-flex items-center px-3.5 py-1.5 rounded-lg bg-white/85 dark:bg-white/[0.04] backdrop-blur-md border border-slate-200/80 dark:border-white/[0.08] text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white whitespace-nowrap shrink-0"
            >
              {item.label}
            </a>
          ))}
          <a
            href="/apply-therapist"
            onClick={(e) => {
              e.preventDefault();
              triggerUntangle(
                'Opening practitioner application',
                onOpenApplyTherapistPage
              );
            }}
            className="snap-start min-h-[36px] inline-flex items-center px-3.5 py-1.5 rounded-lg bg-teal-50/90 dark:bg-[#5EEAD4]/10 backdrop-blur-md border border-teal-200 dark:border-[#5EEAD4]/30 text-xs font-medium text-teal-800 dark:text-[#5EEAD4] whitespace-nowrap shrink-0"
          >
            Apply as Therapist
          </a>
        </div>
      </div>

      <main id="top" className="relative z-10 flex-1">
        {/* Clean Decluttered Scroll-Driven 3D Neural Network Hero */}
        <section ref={heroStageRef} className="relative w-full min-h-[160vh]">
          <div className="sticky top-[65px] min-h-[calc(100svh-65px)] flex flex-col items-center justify-center px-4 sm:px-8 py-12 text-center">
            <div
              ref={heroOverlayRef}
              className="max-w-3xl mx-auto space-y-6 will-change-transform"
            >
              <h1
                className="font-display font-medium text-slate-950 dark:text-white tracking-tight leading-[1.06] text-balance"
                style={{ fontSize: 'clamp(2.35rem, 5vw, 4.35rem)' }}
              >
                Human therapy for real relief—with AI aligned by your therapist.
              </h1>

              <p className="text-base sm:text-lg leading-relaxed text-slate-700 dark:text-slate-300 max-w-2xl mx-auto">
                Take a 60-second screening to match with verified therapists by
                focus, affordability, availability, and rating—then continue
                calmly between appointments with an AI companion shaped around
                your session plan.
              </p>

              <div className="pt-3 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    triggerUntangle(
                      'Starting your therapist match screening',
                      onConnectTherapists
                    )
                  }
                  className="min-h-[48px] inline-flex items-center justify-center gap-2.5 px-6 py-3 rounded-xl bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] active:scale-[0.99] text-white dark:text-[#050507] font-semibold text-sm transition-all cursor-pointer whitespace-nowrap shadow-sm"
                >
                  <Stethoscope className="w-4 h-4" />
                  <span>Start Match Screening</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() =>
                    triggerUntangle(
                      'Opening calm live voice space',
                      onContinueAsGuest
                    )
                  }
                  className="min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-slate-300/90 dark:border-white/[0.1] bg-white/85 dark:bg-white/[0.04] backdrop-blur-xl hover:bg-white dark:hover:bg-white/[0.08] text-slate-900 dark:text-slate-100 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Try AI Reflection First</span>
                </button>
              </div>

              <div className="pt-1 flex flex-wrap items-center justify-center gap-4 text-xs text-slate-600 dark:text-slate-400">
                <button
                  type="button"
                  onClick={() =>
                    triggerUntangle('Settling into your space', () =>
                      onOpenEmailAuth('signin')
                    )
                  }
                  className="inline-flex items-center gap-1.5 hover:text-violet-700 dark:hover:text-[#A78BFA] underline underline-offset-4 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Sign in with Email</span>
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={handleGoogleSignIn}
                  className="inline-flex items-center gap-1.5 hover:text-teal-700 dark:hover:text-[#5EEAD4] underline underline-offset-4 cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>
                    {signingIn ? 'Connecting Google...' : 'Continue with Google'}
                  </span>
                </button>
              </div>

              {authError && (
                <div
                  role="alert"
                  className="max-w-xl mx-auto rounded-xl bg-rose-50/95 dark:bg-rose-950/85 border border-rose-200 dark:border-rose-500/40 px-4 py-3 text-xs text-rose-800 dark:text-rose-200 space-y-1.5 backdrop-blur-md text-left"
                >
                  <p>{authError}</p>
                  <button
                    type="button"
                    onClick={() =>
                      triggerUntangle('Opening sign in', () =>
                        onOpenEmailAuth('signin')
                      )
                    }
                    className="font-semibold text-violet-700 dark:text-[#A78BFA] underline underline-offset-4 cursor-pointer"
                  >
                    Use Password or Create Account (OTP) →
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Stable vs. Stressed Mind — Live Animated Neural + Signal Wave Comparison */}
        <section
          id="mind-state"
          className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-16 sm:py-24 border-t border-slate-200/80 dark:border-white/[0.08]"
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold text-teal-700 dark:text-[#5EEAD4] mb-2">
                Stable vs. Stressed Mind
              </p>
              <h2 className="font-display text-3xl sm:text-4xl font-medium text-slate-900 dark:text-slate-100 tracking-tight text-balance leading-[1.15]">
                Watch crowded neural noise settle into rhythmic calm
              </h2>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-sm leading-relaxed">
              Shift between Stressed and Stable states to see how scattered
              cross-links and jagged signal spikes quiet into synchronized
              pathways.
            </p>
          </div>

          <StableVsStressedShowcase
            onTryVoice={() =>
              triggerUntangle(
                'Opening calm live voice space',
                onContinueAsGuest
              )
            }
            onBrowseTherapists={() =>
              triggerUntangle(
                'Untangling your path to human care',
                onConnectTherapists
              )
            }
          />
        </section>

        {/* Sanctuary Capabilities Bento Grid — Ultra-Thin Glassmorphism */}
        <section
          id="features"
          className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-16 sm:py-24 border-t border-slate-200/80 dark:border-white/[0.08]"
        >
          <div className="max-w-2xl mb-12">
            <p className="text-xs font-semibold text-teal-700 dark:text-[#5EEAD4] mb-2">
              Designed for Stillness
            </p>
            <h2 className="font-display text-3xl sm:text-4xl font-medium text-slate-900 dark:text-slate-100 tracking-tight text-balance leading-[1.15]">
              Gentle enough for 2 a.m., grounded enough for real care
            </h2>
          </div>

          <div className="flex lg:grid lg:grid-cols-12 gap-5 overflow-x-auto lg:overflow-visible snap-x snap-mandatory no-scrollbar pb-2">
            {FEATURE_CARDS.map((card) => (
              <article
                key={card.title}
                className={`snap-start shrink-0 w-[88%] sm:w-[68%] lg:w-auto ${card.spanClass} rounded-2xl border border-slate-200/90 dark:border-white/[0.08] bg-white/88 dark:bg-[#0B0C12]/72 backdrop-blur-xl p-7 sm:p-9 flex flex-col justify-between transition-colors hover:border-slate-300 dark:hover:border-white/[0.15]`}
              >
                <div>
                  <p className="text-xs font-medium text-teal-700 dark:text-[#5EEAD4] mb-3 flex items-center gap-1.5">
                    {card.hasGlobe && <Globe2 className="w-3.5 h-3.5" />}
                    <span>{card.kicker}</span>
                  </p>
                  <h3 className="font-display text-xl sm:text-2xl font-medium text-slate-900 dark:text-slate-100 mb-3 leading-snug text-balance">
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

        {/* The 4-Stage Human + AI Care Loop */}
        <section
          id="how-it-works"
          className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-16 sm:py-24 border-t border-slate-200/80 dark:border-white/[0.08]"
        >
          <div className="max-w-2xl mb-12">
            <p className="text-xs font-semibold text-teal-700 dark:text-[#5EEAD4] mb-2">
              Connected Care Loop
            </p>
            <h2 className="font-display text-3xl sm:text-4xl font-medium text-slate-900 dark:text-slate-100 tracking-tight text-balance leading-[1.15]">
              One continuous path from matching to grounded relief
            </h2>
          </div>

          <div className="flex lg:grid lg:grid-cols-4 gap-5 lg:gap-8 overflow-x-auto lg:overflow-visible snap-x snap-mandatory no-scrollbar pb-2">
            {HOW_IT_WORKS_STEPS.map((step) => (
              <div
                key={step.num}
                className="snap-start shrink-0 w-[82%] sm:w-[48%] lg:w-auto rounded-2xl lg:rounded-none border border-slate-200/90 dark:border-white/[0.08] lg:border-0 lg:border-t bg-white/88 dark:bg-[#0B0C12]/72 backdrop-blur-xl lg:bg-transparent dark:lg:bg-transparent lg:backdrop-blur-none p-6 lg:p-0 lg:pt-6 flex flex-col"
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

        {/* Live Available & Recommended Human Therapists Section */}
        <section
          id="therapists"
          className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-16 sm:py-24 border-t border-slate-200/80 dark:border-white/[0.08]"
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold text-teal-700 dark:text-[#5EEAD4] mb-2">
                Verified Human Guidance
              </p>
              <h2 className="font-display text-3xl sm:text-4xl font-medium text-slate-900 dark:text-slate-100 tracking-tight text-balance leading-[1.15]">
                Choose one therapist, keep them, and pick up where you left off
              </h2>
              <p className="text-sm sm:text-[15px] leading-relaxed text-slate-700 dark:text-slate-300 mt-3">
                Start with a brief 15-minute Chemistry Call before committing to a
                full session. Your therapist keeps strictly confidential clinical
                case notes so you never repeat your story—and switching is always
                optional, never automatic.
              </p>
            </div>

            <button
              type="button"
              onClick={() =>
                triggerUntangle(
                  'Opening pre-match therapist screening',
                  onConnectTherapists
                )
              }
              className="min-h-[46px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] text-white dark:text-[#050507] font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 self-start md:self-auto"
            >
              <Video className="w-4 h-4" />
              <span>Take Match Screening</span>
            </button>
          </div>

          {loadingTherapists ? (
            <div className="rounded-2xl border border-slate-200/90 dark:border-white/[0.08] bg-white/88 dark:bg-[#0B0C12]/72 backdrop-blur-xl p-8 text-center text-sm text-slate-600 dark:text-slate-400">
              Checking live therapist availability...
            </div>
          ) : availableTherapists.length === 0 ? (
            <div className="rounded-2xl border border-slate-200/90 dark:border-white/[0.08] bg-white/88 dark:bg-[#0B0C12]/72 backdrop-blur-xl p-7 sm:p-9 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
              <div className="space-y-2 max-w-xl">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-200">
                  <Stethoscope className="w-4 h-4 text-teal-700 dark:text-[#5EEAD4]" />
                  <span>No certified freelance therapists are online yet</span>
                </div>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  StillMind never lists synthetic or placeholder clinicians.
                  Every practitioner applies with verified RCI or board
                  credentials and sets real-time availability.
                </p>
              </div>
              <a
                href="/apply-therapist"
                onClick={(e) => {
                  e.preventDefault();
                  triggerUntangle(
                    'Opening practitioner application',
                    onOpenApplyTherapistPage
                  );
                }}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border border-teal-600/45 dark:border-[#5EEAD4]/40 bg-teal-50/70 dark:bg-white/[0.04] hover:bg-teal-100/70 dark:hover:bg-white/[0.08] text-xs font-semibold text-teal-800 dark:text-[#5EEAD4] transition-colors whitespace-nowrap shrink-0"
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
                  className="snap-start shrink-0 w-[88%] md:w-auto rounded-2xl border border-slate-200/90 dark:border-white/[0.08] bg-white/88 dark:bg-[#0B0C12]/72 backdrop-blur-xl p-6 flex flex-col justify-between gap-4"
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

                  <div className="pt-3 border-t border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-3">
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
                      onClick={() =>
                        triggerUntangle(
                          `Connecting with ${t.fullName}`,
                          onConnectTherapists
                        )
                      }
                      className="min-h-[38px] px-4 py-1.5 rounded-xl bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] text-white dark:text-[#050507] text-xs font-semibold cursor-pointer whitespace-nowrap"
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
          className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-16 sm:py-24 border-t border-slate-200/80 dark:border-white/[0.08]"
        >
          <div className="rounded-2xl border border-slate-200/90 dark:border-white/[0.08] bg-white/88 dark:bg-[#0B0C12]/72 backdrop-blur-xl p-7 sm:p-11 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
            <div className="max-w-2xl space-y-3">
              <p className="text-xs font-semibold text-teal-700 dark:text-[#5EEAD4]">
                For Practitioners
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-medium text-slate-900 dark:text-slate-100 tracking-tight text-balance">
                Independent practice with warmer, prepared first sessions
              </h2>
              <p className="text-sm sm:text-[15px] leading-relaxed text-slate-700 dark:text-slate-300">
                Licensed clinical psychologists and supervised counselors can
                verify registration credentials, uphold strict confidentiality
                standards, and meet clients over video or voice with structured
                emotional continuity from minute one.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row lg:flex-col gap-3 shrink-0">
              <a
                href="/apply-therapist"
                onClick={(e) => {
                  e.preventDefault();
                  triggerUntangle(
                    'Opening practitioner application',
                    onOpenApplyTherapistPage
                  );
                }}
                className="min-h-[46px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-[#5EEAD4] dark:hover:bg-[#82F0DF] text-white dark:text-[#050507] font-semibold text-sm transition-colors whitespace-nowrap"
              >
                <Stethoscope className="w-4 h-4" />
                <span>Apply as Freelance Therapist</span>
                <ArrowRight className="w-4 h-4" />
              </a>
              <a
                href="/therapist-desk"
                onClick={(e) => {
                  e.preventDefault();
                  triggerUntangle(
                    'Opening practitioner desk',
                    onOpenTherapistDesk
                  );
                }}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border border-slate-300 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.04] hover:bg-slate-100 dark:hover:bg-white/[0.08] text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors whitespace-nowrap"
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
          className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-16 sm:py-24 border-t border-slate-200/80 dark:border-white/[0.08]"
        >
          <div className="rounded-2xl border border-slate-200/90 dark:border-white/[0.08] bg-white/88 dark:bg-[#0B0C12]/72 backdrop-blur-xl p-7 sm:p-11 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
            <div className="max-w-2xl space-y-3">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-teal-700 dark:text-[#5EEAD4]">
                <ShieldCheck className="w-4 h-4" />
                <span>Honest Boundaries</span>
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-medium text-slate-900 dark:text-slate-100 tracking-tight text-balance">
                Reflective stillness here—clinical care when you choose it
              </h2>
              <p className="text-sm sm:text-[15px] leading-relaxed text-slate-700 dark:text-slate-300">
                StillMind is crafted for everyday emotional reflection, not
                medical diagnosis or prescribing treatment. Whenever you choose
                to meet an independent therapist on this platform, your saved
                reflection summary moves with you for continuity. In urgent
                distress, contact an immediate helpline (Vandrevala Foundation
                +91 9999 666 555 · Kiran 1800-599-0019 · Tele-MANAS 14416).
              </p>
            </div>

            <div className="flex flex-col sm:flex-row lg:flex-col gap-3 shrink-0">
              <button
                type="button"
                disabled={signingIn}
                onClick={handleGoogleSignIn}
                className="min-h-[46px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-violet-700 hover:bg-violet-800 dark:bg-[#A78BFA] dark:hover:bg-[#B79CFF] text-white dark:text-[#050507] font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                <LogIn className="w-4 h-4" />
                <span>
                  {signingIn ? 'Signing in...' : 'Sign in with Google'}
                </span>
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerUntangle('Opening your quiet space', () =>
                    onOpenEmailAuth('signin')
                  )
                }
                className="min-h-[46px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl border border-slate-300 dark:border-white/[0.1] hover:bg-slate-100 dark:hover:bg-white/[0.08] text-slate-800 dark:text-slate-200 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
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
      <footer className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-8 py-8 border-t border-slate-200/80 dark:border-white/[0.08] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-400">
        <StillMindLogo size="sm" />
        <div className="flex flex-wrap items-center gap-6">
          <a
            href="#mind-state"
            className="hover:text-slate-900 dark:hover:text-slate-200 transition-colors"
          >
            Mind State
          </a>
          <a
            href="#features"
            className="hover:text-slate-900 dark:hover:text-slate-200 transition-colors"
          >
            Sanctuary
          </a>
          <a
            href="#how-it-works"
            className="hover:text-slate-900 dark:hover:text-slate-200 transition-colors"
          >
            Process
          </a>
          <a
            href="#therapists"
            className="hover:text-slate-900 dark:hover:text-slate-200 transition-colors"
          >
            Therapists
          </a>
          <a
            href="/apply-therapist"
            onClick={(e) => {
              e.preventDefault();
              triggerUntangle(
                'Opening practitioner application',
                onOpenApplyTherapistPage
              );
            }}
            className="hover:text-slate-900 dark:hover:text-slate-200 transition-colors"
          >
            Apply as Therapist
          </a>
        </div>
        <p className="text-slate-500">
          Private emotional reflection &amp; verified freelance therapists
        </p>
      </footer>
    </div>
  );
}
