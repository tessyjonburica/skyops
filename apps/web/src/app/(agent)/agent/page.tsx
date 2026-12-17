import type { Metadata } from 'next';
import { ComingSoon } from '@/components/coming-soon';

export const metadata: Metadata = { title: 'Reservations agent' };

export default function AgentPage() {
  return (
    <ComingSoon title="Reservations agent" phase={1}>
      <p>
        Look up any booking by reference and last name, change or cancel it, and issue refunds or
        vouchers.
      </p>
    </ComingSoon>
  );
}
