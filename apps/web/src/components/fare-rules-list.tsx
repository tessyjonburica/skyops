import { Briefcase, CircleCheck, CircleX } from 'lucide-react';
import { formatMoney } from '@/lib/format';

export interface FareRulesShape {
  refundable: boolean;
  changeFeeMinor: number;
  baggageKg: number;
}

/** A fare's refund, change and bag rules, each with an icon and words. */
export function FareRulesList({
  rules,
  currency = 'NGN',
  layout = 'row',
}: {
  rules: FareRulesShape;
  currency?: string;
  layout?: 'row' | 'stack';
}) {
  return (
    <ul
      className={`text-xs text-light-text/70 ${
        layout === 'row' ? 'flex flex-wrap gap-x-4 gap-y-1' : 'space-y-1'
      }`}
    >
      <li className="flex items-center gap-1">
        {rules.refundable ? (
          <CircleCheck aria-hidden className="size-3.5 text-status-ontime" />
        ) : (
          <CircleX aria-hidden className="size-3.5 text-light-text/70" />
        )}
        {rules.refundable ? 'Refundable' : 'Non-refundable'}
      </li>
      <li className="flex items-center gap-1">
        <Briefcase aria-hidden className="size-3.5" /> {rules.baggageKg} kg bag
      </li>
      <li>
        {rules.changeFeeMinor === 0
          ? 'Free changes'
          : `Change fee ${formatMoney(rules.changeFeeMinor, currency)}`}
      </li>
    </ul>
  );
}
