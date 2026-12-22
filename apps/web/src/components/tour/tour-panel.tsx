'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ArrowRight, Compass, Minus, RotateCcw, Undo2, Users, X } from 'lucide-react';
import { signInAsDemo, useSession } from '@/lib/session';
import { endTour, startTour, updateTour, useTour, type TourState } from '@/lib/tour';
import { Spotlight } from './spotlight';
import { disruptedBooking, TOUR_STEPS } from './steps';

const PLAN_PAGE = /^\/ops\/recovery\/([^/]+)$/;
const STAFF_PAGE = /^\/(ops|crew|admin)/;
const RUN_STEP = 2;
const APPROVE_STEP = 3;

/** Signs in as the step's role and opens its first page. Also starts the tour (step 0). */
export function useTourStep() {
  const router = useRouter();
  const session = useSession();
  return async (state: TourState) => {
    const step = TOUR_STEPS[state.step];
    if (!step) return;
    if (session?.user.role !== step.role) await signInAsDemo(step.role);
    const href = typeof step.href === 'string' ? step.href : await step.href(state);
    router.push(href);
  };
}

/**
 * The guided tour: a small card that stays with the visitor across pages and roles. It explains
 * the page they are on, rings what to press, and switches demo login between steps.
 */
export function TourPanel() {
  const tour = useTour();
  const pathname = usePathname();
  const router = useRouter();
  const openStep = useTourStep();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ step: number; text: string } | null>(null);

  // The bad day (or "Build a fresh plan") opens a plan page: remember it and move to its step.
  const planId = PLAN_PAGE.exec(pathname)?.[1];
  const step = tour?.step;
  const knownPlan = tour?.planId;
  useEffect(() => {
    if (!planId || (step !== RUN_STEP && step !== APPROVE_STEP)) return;
    if (step !== APPROVE_STEP || knownPlan !== planId) updateTour({ step: APPROVE_STEP, planId });
  }, [planId, step, knownPlan]);

  const current = tour ? TOUR_STEPS[tour.step] : undefined;
  if (!tour || !current) return null;

  const hint = current.hints.find((h) => h.page.test(pathname));
  const last = tour.step === TOUR_STEPS.length - 1;

  const act = async (run: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await run();
    } catch (e) {
      setError({
        step: tour.step,
        text:
          e instanceof TypeError
            ? 'We could not reach SkyOps. It may still be waking up; try again in a moment.'
            : e instanceof Error
              ? e.message
              : 'That did not work. Try again.',
      });
    } finally {
      setBusy(false);
    }
  };

  const next = () =>
    act(async () => {
      const locator =
        tour.step === APPROVE_STEP ? await disruptedBooking(tour.planId) : tour.locator;
      const state = { ...tour, step: tour.step + 1, locator };
      await openStep(state);
      updateTour(state);
    });

  if (tour.folded) {
    return (
      <button
        type="button"
        onClick={() => updateTour({ folded: false })}
        className="on-dark fixed bottom-20 left-4 z-50 inline-flex items-center gap-2 rounded-full bg-brand-indigo px-4 py-2 text-sm font-semibold text-white shadow-xl ring-1 ring-white/25"
      >
        <Compass aria-hidden className="size-4 text-brand-sunrise" /> Tour, step {tour.step + 1} of{' '}
        {TOUR_STEPS.length}
      </button>
    );
  }

  return (
    <>
      {/* Room to scroll the end of a passenger page clear of the card. */}
      {!STAFF_PAGE.test(pathname) && <div aria-hidden className="h-72 shrink-0" />}
      {hint?.target && <Spotlight key={`${pathname}:${hint.target}`} target={hint.target} />}
      <aside
        aria-label="Guided tour"
        className={`on-dark fixed bottom-20 z-50 ${hint?.side === 'right' ? 'right-4' : 'left-4'} w-[min(22rem,calc(100vw-2rem))] rounded-2xl bg-brand-indigo p-4 text-sm text-white shadow-2xl ring-1 ring-white/25`}
      >
        <div className="flex items-center justify-between gap-2">
          <p className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-sunrise">
            <Compass aria-hidden className="size-4" /> Step {tour.step + 1} of {TOUR_STEPS.length}
          </p>
          <div className="flex gap-1">
            <button
              type="button"
              aria-label="Fold the tour"
              onClick={() => updateTour({ folded: true })}
              className="rounded p-1 text-white/70 hover:bg-white/10 hover:text-white"
            >
              <Minus aria-hidden className="size-4" />
            </button>
            <button
              type="button"
              aria-label="End the tour"
              onClick={endTour}
              className="rounded p-1 text-white/70 hover:bg-white/10 hover:text-white"
            >
              <X aria-hidden className="size-4" />
            </button>
          </div>
        </div>

        <div aria-live="polite">
          <h2 className="mt-1 text-base font-semibold">{current.title}</h2>
          <p className="mt-1 leading-relaxed text-white/80">
            {hint?.text ??
              'You have wandered off this step. Look around, then pick the tour up again.'}
          </p>
        </div>

        {error?.step === tour.step && (
          <p role="alert" className="mt-2 rounded-lg bg-white/10 px-3 py-2">
            {error.text}
          </p>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {!hint && (
            <TourButton disabled={busy} onClick={() => void act(() => openStep(tour))}>
              <Undo2 aria-hidden className="size-4" /> Back to this step
            </TourButton>
          )}
          {current.next && (
            <TourButton primary={!hint?.todo} disabled={busy} onClick={() => void next()}>
              {busy ? 'One moment…' : current.next} <ArrowRight aria-hidden className="size-4" />
            </TourButton>
          )}
          {last && (
            <>
              <TourButton
                primary
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await signInAsDemo('CREW_SCHEDULER');
                    endTour();
                    router.push('/crew');
                  })
                }
              >
                <Users aria-hidden className="size-4" /> Finish at the crew roster
              </TourButton>
              <TourButton
                disabled={busy}
                onClick={() => {
                  endTour();
                  router.push('/');
                }}
              >
                Finish
              </TourButton>
              <TourButton
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await openStep(startTour());
                  })
                }
              >
                <RotateCcw aria-hidden className="size-4" /> Start again
              </TourButton>
            </>
          )}
        </div>
      </aside>
    </>
  );
}

function TourButton({
  primary = false,
  disabled,
  onClick,
  children,
}: {
  primary?: boolean;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold disabled:opacity-60 ${
        primary ? 'bg-brand-sky text-white' : 'ring-1 ring-white/30 hover:bg-white/10'
      }`}
    >
      {children}
    </button>
  );
}
