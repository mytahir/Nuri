import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Camera, Search, Sparkles, UserCheck, X } from 'lucide-react';

const TUTORIAL_DONE_KEY = 'noor_smart_tutorial_done';

interface TutorialStep {
  id: string;
  targetSelector: string;
  title: string;
  description: string;
  scrollBehavior?: 'top' | 'target';
  spotShape?: 'pill' | 'circle' | 'card';
  actionLabel?: string;
  onAction?: () => void;
}

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export const FirstVisitTutorial: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);
  const [spotRect, setSpotRect] = useState<SpotlightRect | null>(null);
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({
    w: typeof window !== 'undefined' ? window.innerWidth : 1024,
    h: typeof window !== 'undefined' ? window.innerHeight : 768,
  });

  const completeTutorial = useCallback(() => {
    setIsOpen(false);
    try {
      localStorage.setItem(TUTORIAL_DONE_KEY, '1');
    } catch {
      // ignore storage restrictions
    }
    window.dispatchEvent(new CustomEvent('noor:tutorial-closed'));
  }, []);

  const steps: TutorialStep[] = useMemo(
    () => [
      {
        id: 'account',
        targetSelector: '#account-portal-btn',
        title: 'Sign in to get started',
        description:
          'Tap here to sign in as a Customer or register your Store. Logging in unlocks space scanning and store quotes.',
        scrollBehavior: 'top',
        spotShape: 'pill',
        actionLabel: 'Open Sign In',
        onAction: () => {
          completeTutorial();
          window.dispatchEvent(new CustomEvent('nuur:open-auth'));
        },
      },
      {
        id: 'camera',
        targetSelector: '#smart-cam-fab',
        title: 'Scan & measure your space',
        description:
          'Tap the Smart Camera button to capture your kitchen, living room, or office and add quick wall measurements.',
        scrollBehavior: 'top',
        spotShape: 'pill',
      },
      {
        id: 'search',
        targetSelector: '#search',
        title: 'Search stores & collections',
        description:
          'Find registered businesses, cookware sets, or modular living items in one quick search.',
        scrollBehavior: 'top',
        spotShape: 'circle',
      },
      {
        id: 'living',
        targetSelector: '#f-card',
        title: 'Preview finishes & AI picks',
        description:
          'Tap cushions or color swatches to compare finishes, or submit a room scan to receive AI placements and Naira quotes.',
        scrollBehavior: 'target',
        spotShape: 'card',
        actionLabel: 'Drop Cushions',
        onAction: () => {
          const stage = document.getElementById('cushion-stage');
          if (stage) stage.click();
        },
      },
    ],
    [completeTutorial]
  );

  // Auto-open on first visit once splash loader finishes
  useEffect(() => {
    let alreadyDone = false;
    try {
      alreadyDone = localStorage.getItem(TUTORIAL_DONE_KEY) === '1';
    } catch {
      alreadyDone = false;
    }

    const onReplay = (ev?: Event) => {
      if (ev && ev.type === 'click') ev.preventDefault();
      setStepIdx(0);
      setIsOpen(true);
    };
    const replayBtn = document.getElementById('footer-replay-tutorial');
    if (replayBtn) replayBtn.addEventListener('click', onReplay);
    window.addEventListener('noor:start-tutorial', onReplay);

    if (alreadyDone) {
      return () => {
        if (replayBtn) replayBtn.removeEventListener('click', onReplay);
        window.removeEventListener('noor:start-tutorial', onReplay);
      };
    }

    let cancelled = false;
    let pollTimer: number | undefined;
    let openDelay: number | undefined;

    const tryStartAfterLoader = () => {
      if (cancelled) return;
      const loader = document.getElementById('noor-loader');
      const loaderVisible =
        loader !== null && !loader.classList.contains('is-hidden');
      if (loaderVisible) {
        pollTimer = window.setTimeout(tryStartAfterLoader, 250);
        return;
      }
      openDelay = window.setTimeout(() => {
        if (!cancelled && !document.body.classList.contains('cam-open')) {
          setStepIdx(0);
          setIsOpen(true);
        }
      }, 350);
    };

    if (document.readyState === 'complete') {
      tryStartAfterLoader();
    } else {
      window.addEventListener('load', tryStartAfterLoader, { once: true });
    }

    return () => {
      cancelled = true;
      if (pollTimer) window.clearTimeout(pollTimer);
      if (openDelay) window.clearTimeout(openDelay);
      if (replayBtn) replayBtn.removeEventListener('click', onReplay);
      window.removeEventListener('load', tryStartAfterLoader);
      window.removeEventListener('noor:start-tutorial', onReplay);
    };
  }, []);

  // Measure target element rect and scroll cleanly when step changes
  const updateSpotlight = useCallback(() => {
    const step = steps[stepIdx];
    if (!step) return;
    setViewportSize({ w: window.innerWidth, h: window.innerHeight });

    const el = document.querySelector(step.targetSelector) as HTMLElement | null;
    if (!el) {
      setSpotRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) {
      setSpotRect(null);
      return;
    }
    const pad = step.spotShape === 'card' ? 6 : 8;
    setSpotRect({
      top: Math.max(4, r.top - pad),
      left: Math.max(4, r.left - pad),
      width: Math.min(window.innerWidth - 8, r.width + pad * 2),
      height: Math.min(window.innerHeight - 8, r.height + pad * 2),
    });
  }, [stepIdx, steps]);

  useEffect(() => {
    if (!isOpen) return;
    const step = steps[stepIdx];
    if (!step) return;

    if (step.scrollBehavior === 'top') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (step.scrollBehavior === 'target') {
      const el = document.querySelector(step.targetSelector) as HTMLElement | null;
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }

    const t1 = window.setTimeout(updateSpotlight, 60);
    const t2 = window.setTimeout(updateSpotlight, 420);

    window.addEventListener('resize', updateSpotlight);
    window.addEventListener('scroll', updateSpotlight, { passive: true });
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener('resize', updateSpotlight);
      window.removeEventListener('scroll', updateSpotlight);
    };
  }, [isOpen, stepIdx, steps, updateSpotlight]);

  // Keyboard navigation (Escape to skip, Left/Right arrows)
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        completeTutorial();
      } else if (e.key === 'ArrowRight') {
        if (stepIdx < steps.length - 1) {
          setStepIdx((s) => s + 1);
        } else {
          completeTutorial();
        }
      } else if (e.key === 'ArrowLeft' && stepIdx > 0) {
        setStepIdx((s) => s - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, stepIdx, steps.length, completeTutorial]);

  if (!isOpen) return null;

  const currentStep = steps[stepIdx];
  const isLast = stepIdx === steps.length - 1;
  const isMobile = viewportSize.w < 640;

  // Position tutorial card cleanly away from the spotlighted element
  const targetInBottomHalf = spotRect
    ? spotRect.top + spotRect.height / 2 > viewportSize.h * 0.52
    : false;

  const cardStyle: React.CSSProperties = isMobile
    ? targetInBottomHalf
      ? { top: 82, left: 16, right: 16 }
      : { bottom: 20, left: 16, right: 16 }
    : spotRect
      ? targetInBottomHalf
        ? {
            bottom: Math.min(viewportSize.h - 280, viewportSize.h - spotRect.top + 18),
            left: Math.max(20, Math.min(viewportSize.w - 380, spotRect.left)),
          }
        : {
            top: Math.min(viewportSize.h - 260, spotRect.top + spotRect.height + 18),
            left: Math.max(20, Math.min(viewportSize.w - 380, spotRect.left)),
          }
      : {
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
        };

  const StepIcon =
    currentStep.id === 'account'
      ? UserCheck
      : currentStep.id === 'camera'
        ? Camera
        : currentStep.id === 'search'
          ? Search
          : Sparkles;

  return (
    <div
      className="fixed inset-0 z-[135]"
      role="dialog"
      aria-modal="true"
      aria-label="noor-smart quick tutorial"
    >
      {/* Interactive scrim (clicking outside advances or stays focused; spotlight cutout highlights target) */}
      {spotRect ? (
        <>
          <div
            onClick={completeTutorial}
            className="fixed inset-0 bg-transparent"
            aria-hidden="true"
          />
          <div
            aria-hidden="true"
            style={{
              top: spotRect.top,
              left: spotRect.left,
              width: spotRect.width,
              height: spotRect.height,
              boxShadow: '0 0 0 9999px rgba(13, 17, 48, 0.64)',
              borderRadius:
                currentStep.spotShape === 'circle'
                  ? '9999px'
                  : currentStep.spotShape === 'pill'
                    ? '9999px'
                    : '16px',
            }}
            className="pointer-events-none fixed border-2 border-[#f7d23a] transition-all duration-300"
          />
        </>
      ) : (
        <div
          onClick={completeTutorial}
          className="fixed inset-0 bg-[#0d1130]/65 backdrop-blur-[1px]"
          aria-hidden="true"
        />
      )}

      {/* Clean Editorial Tutorial Card */}
      <div
        style={cardStyle}
        onClick={(e) => e.stopPropagation()}
        className="fixed z-10 w-auto max-w-[360px] rounded-2xl border border-[#e3dfd3] bg-white p-5 text-[#141a4a] shadow-2xl sm:w-[360px]"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-medium text-[#555977] tabular-nums">
            <StepIcon className="h-4 w-4 text-[#141a4a]" />
            <span>
              Step {stepIdx + 1} of {steps.length}
            </span>
          </div>
          <button
            type="button"
            onClick={completeTutorial}
            aria-label="Close tutorial"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#555977] transition hover:bg-[#f4f2eb] hover:text-[#141a4a]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Simple Progress Bar */}
        <div className="mt-3 flex gap-1.5" aria-hidden="true">
          {steps.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStepIdx(idx)}
              aria-label={`Go to step ${idx + 1}`}
              className={`h-1.5 flex-1 rounded-full transition-colors ${
                idx <= stepIdx ? 'bg-[#141a4a]' : 'bg-[#e5e1d5]'
              }`}
            />
          ))}
        </div>

        <h3 className="mt-4 text-lg font-semibold leading-snug text-[#141a4a] [text-wrap:balance]">
          {currentStep.title}
        </h3>
        <p className="mt-1.5 text-[13px] leading-relaxed text-[#555977]">
          {currentStep.description}
        </p>

        {currentStep.actionLabel && currentStep.onAction && (
          <button
            type="button"
            onClick={currentStep.onAction}
            className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#141a4a] underline decoration-[#f7d23a] decoration-2 underline-offset-4 hover:opacity-80"
          >
            {currentStep.actionLabel}
          </button>
        )}

        <div className="mt-5 flex items-center justify-between gap-2 border-t border-[#eeece5] pt-3.5">
          <button
            type="button"
            onClick={completeTutorial}
            className="min-h-[40px] rounded-xl px-3 py-2 text-xs font-semibold text-[#555977] transition hover:bg-[#f4f2eb] hover:text-[#141a4a]"
          >
            Skip
          </button>

          <div className="flex items-center gap-2">
            {stepIdx > 0 && (
              <button
                type="button"
                onClick={() => setStepIdx((s) => Math.max(0, s - 1))}
                className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[#dcd8cc] px-3 py-2 text-xs font-semibold text-[#141a4a] transition hover:bg-[#faf8f2]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (isLast) {
                  completeTutorial();
                } else {
                  setStepIdx((s) => s + 1);
                }
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#141a4a] px-4 py-2 text-xs font-semibold text-[#f7d23a] transition hover:bg-[#232c75]"
            >
              {isLast ? 'Done' : 'Next'}
              {!isLast && <ArrowRight className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
