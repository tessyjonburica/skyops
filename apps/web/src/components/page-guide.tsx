'use client';

import { useSyncExternalStore } from 'react';
import { ChevronDown } from 'lucide-react';
import { demoRoleByTone } from '@/lib/demo-roles';
import { GUIDES, type Guide, type GuideName } from '@/lib/guides';
import { useTour } from '@/lib/tour';

const key = (name: GuideName) => `skyops.guide.${name}`;
const listeners = new Set<() => void>();

/** Open on a first visit where there is room for it; after that, as the visitor left it. */
function readOpen(name: GuideName): boolean {
  const saved = window.localStorage.getItem(key(name));
  return saved ? saved === 'open' : window.matchMedia('(min-width: 64rem)').matches;
}

function saveOpen(name: GuideName, open: boolean) {
  window.localStorage.setItem(key(name), open ? 'open' : 'closed');
  for (const l of listeners) l();
}

function useGuideOpen(name: GuideName): boolean {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    () => readOpen(name),
    () => false,
  );
}

/**
 * What this page is, in plain words: one sentence that always shows, then what to do here and the
 * airline terms on the page. In the colour of the role whose page it is, on light or dark.
 */
export function PageGuide({ name, className = '' }: { name: GuideName; className?: string }) {
  const guide: Guide = GUIDES[name];
  const wanted = useGuideOpen(name);
  // The guided tour explains the page itself; two voices at once would be noise.
  const touring = useTour() !== null;
  const open = wanted && !touring;
  const { icon: Icon } = demoRoleByTone(guide.tone);

  return (
    <section
      aria-label="About this page"
      data-tone={guide.tone}
      className={`rounded-2xl bg-white text-light-text ring-1 ring-role/40 in-[.on-dark]:bg-ops-surface in-[.on-dark]:text-ops-text ${className}`}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
        <span
          aria-hidden
          className="grid size-10 shrink-0 place-items-center rounded-xl bg-role text-role-ink"
        >
          <Icon className="size-5" />
        </span>
        <p className="min-w-0 flex-1 basis-52 font-medium text-pretty">{guide.summary}</p>
        {!touring && (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => saveOpen(name, !open)}
            className="btn btn-quiet px-3 py-2"
          >
            {open ? 'Hide guide' : 'How this page works'}
            <ChevronDown
              aria-hidden
              className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`}
            />
          </button>
        )}
      </div>

      {open && (
        <div className="space-y-5 px-4 pb-5">
          <ol className="grid gap-x-6 gap-y-4 sm:auto-cols-fr sm:grid-flow-col">
            {guide.steps.map((s, i) => (
              <li key={s.title} className="flex gap-3 text-sm">
                <span
                  aria-hidden
                  className="figure grid size-6 shrink-0 place-items-center rounded-full bg-role/15 text-xs in-[.on-dark]:text-role"
                >
                  {i + 1}
                </span>
                <span>
                  <span className="block font-semibold">{s.title}</span>
                  <span className="opacity-80">{s.text}</span>
                </span>
              </li>
            ))}
          </ol>
          {guide.words.length > 0 && (
            <div className="border-t border-current/10 pt-4 text-sm">
              <h2 className="font-semibold">Words on this page</h2>
              <dl className="mt-2 grid gap-x-6 gap-y-3 sm:grid-cols-[repeat(auto-fit,minmax(13rem,1fr))]">
                {guide.words.map((w) => (
                  <div key={w.term}>
                    <dt className="font-medium in-[.on-dark]:text-role">{w.term}</dt>
                    <dd className="opacity-80">{w.meaning}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
