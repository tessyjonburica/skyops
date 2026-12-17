import type { Metadata } from 'next';
import { ComingSoon } from '@/components/coming-soon';

export const metadata: Metadata = { title: 'Search flights' };

export default function SearchPage() {
  return (
    <ComingSoon title="Search flights" phase={1}>
      <p>
        One-way and return search from Lagos, with direct and one-stop options and a fare calendar.
      </p>
      <p>Then a live seat map, checkout, your booking reference and a boarding pass.</p>
    </ComingSoon>
  );
}
