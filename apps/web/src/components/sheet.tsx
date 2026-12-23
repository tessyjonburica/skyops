'use client';

/**
 * Details of a selected thing. Beside the list on a wide screen; on anything smaller, a sheet that
 * rises over it, so a tap always shows its result.
 */
export function Sheet({
  onClose,
  className = '',
  children,
}: {
  onClose: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <>
      <div aria-hidden onClick={onClose} className="fixed inset-0 z-30 bg-ops-bg/70 xl:hidden" />
      <div
        className={`overflow-y-auto rounded-xl border border-ops-border bg-ops-surface max-xl:fixed max-xl:inset-x-0 max-xl:bottom-0 max-xl:z-30 max-xl:mx-auto max-xl:max-h-[80dvh] max-xl:max-w-2xl max-xl:rounded-b-none max-xl:shadow-2xl ${className}`}
      >
        {children}
      </div>
    </>
  );
}
