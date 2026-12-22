'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Baby, Plane, Printer } from 'lucide-react';
import QRCode from 'qrcode';
import { colors } from '@skyops/ui/tokens';
import { Mark } from '@/components/brand/mark';
import { RingPattern } from '@/components/brand/network-rings';
import { API_URL } from '@/lib/api';
import type { BoardingPass } from '@/lib/api/types';
import { problemMessage, recallBooking } from '@/lib/booking-access';
import { formatDay } from '@/lib/format';
import { Problem } from '../checkout/checkout';

type State =
  | { kind: 'loading' }
  | { kind: 'locked' }
  | { kind: 'error'; message: string }
  | { kind: 'done'; passes: BoardingPass[] };

/** Every boarding pass on a booking, loaded with the last name kept from lookup. */
export function BoardingPasses() {
  const { locator: raw } = useParams<{ locator: string }>();
  const locator = raw.toUpperCase();
  const [state, setState] = useState<State>(() =>
    recallBooking(locator) ? { kind: 'loading' } : { kind: 'locked' },
  );

  useEffect(() => {
    const lastName = recallBooking(locator);
    if (!lastName) return;
    const controller = new AbortController();
    fetch(
      `${API_URL}/api/v1/bookings/${encodeURIComponent(locator)}/boarding-passes?lastName=${encodeURIComponent(lastName)}`,
      { cache: 'no-store', signal: controller.signal },
    )
      .then(async (res) => {
        if (!res.ok) throw new Error(await problemMessage(res, 'Could not load boarding passes'));
        setState({ kind: 'done', passes: (await res.json()) as BoardingPass[] });
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          kind: 'error',
          message: e instanceof Error ? e.message : 'Something went wrong.',
        });
      });
    return () => controller.abort();
  }, [locator]);

  const back = (
    <Link
      href={`/booking/${locator}`}
      className="inline-flex items-center gap-1 text-sm text-brand-sky hover:underline print:hidden"
    >
      <ArrowLeft aria-hidden className="size-4" /> Back to booking {locator}
    </Link>
  );

  if (state.kind === 'loading') {
    return <div className="h-72 animate-pulse rounded-2xl bg-white shadow-lg" />;
  }
  if (state.kind === 'locked' || state.kind === 'error') {
    return (
      <div className="panel p-6">
        {back}
        <Problem title="Boarding passes">
          {state.kind === 'error'
            ? state.message
            : 'Open your booking first to confirm the last name on it.'}
        </Problem>
      </div>
    );
  }
  if (state.passes.length === 0) {
    return (
      <div className="panel p-6">
        {back}
        <p className="mt-4">Nobody on this booking is checked in yet.</p>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between rounded-xl bg-white/95 px-4 py-3 shadow-sm print:hidden">
        {back}
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium ring-1 ring-brand-navy/20"
        >
          <Printer aria-hidden className="size-4" /> Print
        </button>
      </div>
      {state.passes.map((p) => (
        <BoardingPassCard key={p.segmentId} pass={p} />
      ))}
    </div>
  );
}

function BoardingPassCard({ pass }: { pass: BoardingPass }) {
  return (
    <article
      aria-label={`Boarding pass for ${pass.passengerName}, flight ${pass.flightNo}`}
      className="overflow-hidden panel print:break-inside-avoid print:shadow-none"
    >
      <header className="relative flex items-center justify-between overflow-hidden bg-brand-indigo px-6 py-4 text-white print:[print-color-adjust:exact]">
        <RingPattern className="absolute -top-40 right-0 size-96" />
        <span className="relative inline-flex items-center gap-2">
          <Mark /> <span className="display text-lg">SkyOps Air</span>
        </span>
        <span className="relative text-sm font-semibold">Boarding pass</span>
      </header>
      <div className="grid gap-0 md:grid-cols-[1fr_auto]">
        <div className="p-6">
          <p className="text-sm text-light-text/75">Passenger</p>
          <p className="mt-1 flex items-center gap-2 display text-2xl">
            {pass.passengerType === 'INF' && <Baby aria-label="Infant" className="size-5" />}
            {pass.passengerName}
          </p>

          <div className="mt-5 flex items-center gap-4">
            <Airport code={pass.origin} city={pass.originCity} />
            <Plane aria-hidden className="size-6 rotate-45 text-brand-sky" />
            <Airport code={pass.destination} city={pass.destinationCity} />
          </div>

          <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
            <Field label="Flight" value={pass.flightNo} />
            <Field
              label="Date"
              value={formatDay(pass.serviceDate, { weekday: undefined })}
              mono={false}
            />
            <Field label="Boarding" value={`${pass.boardingLocal} LT`} />
            <Field label="Departs" value={`${pass.departureLocal} LT`} />
            <Field label="Gate" value={pass.gate ?? 'TBA'} big />
            <Field label="Seat" value={pass.seatNo ?? 'INF'} big />
            <Field label="Group" value={String(pass.group)} big />
            <Field label="Seq" value={String(pass.sequence).padStart(3, '0')} />
          </dl>
          <p className="mt-5 text-xs text-light-text/75">
            Gate closes 15 minutes before departure. Local times at {pass.originCity}.
          </p>
        </div>

        <div className="flex flex-col items-center justify-center gap-3 border-t border-dashed border-brand-navy/20 bg-light-bg p-6 md:border-t-0 md:border-l">
          <QrCode text={pass.qrPayload} label={`Boarding pass code for ${pass.passengerName}`} />
          <div className="text-center">
            <p className="text-xs text-light-text/75">Booking</p>
            <p className="tabular text-lg font-semibold tracking-[0.2em]">{pass.locator}</p>
            {pass.ticketNumber && (
              <p className="tabular mt-1 text-xs text-light-text/75">ETKT {pass.ticketNumber}</p>
            )}
            <p className="tabular text-xs text-light-text/75">Class {pass.fareClass}</p>
          </div>
        </div>
      </div>
    </article>
  );
}

function Airport({ code, city }: { code: string; city: string }) {
  return (
    <div>
      <p className="display text-4xl sm:text-5xl">{code}</p>
      <p className="text-sm text-light-text/70">{city}</p>
    </div>
  );
}

function Field({
  label,
  value,
  big = false,
  mono = true,
}: {
  label: string;
  value: string;
  big?: boolean;
  mono?: boolean;
}) {
  return (
    <div>
      <dt className="text-sm text-light-text/75">{label}</dt>
      <dd
        className={`${mono ? 'tabular' : ''} ${big ? 'text-2xl font-semibold text-brand-navy' : 'text-base font-medium'}`}
      >
        {value}
      </dd>
    </div>
  );
}

/** Renders the pass's barcode text as an SVG QR code. */
function QrCode({ text, label }: { text: string; label: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void QRCode.toString(text, {
      type: 'svg',
      errorCorrectionLevel: 'M',
      margin: 1,
      color: { dark: colors.brand.navy },
    }).then((s) => live && setSvg(s));
    return () => {
      live = false;
    };
  }, [text]);
  return (
    <div
      role="img"
      aria-label={label}
      className="size-40 rounded-lg bg-white p-2 ring-1 ring-brand-navy/10 [&>svg]:size-full"
      // The SVG comes from the qrcode library for our own payload, not from user HTML.
      dangerouslySetInnerHTML={svg ? { __html: svg } : undefined}
    />
  );
}
