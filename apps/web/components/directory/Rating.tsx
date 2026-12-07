import { RATING_MIN_COUNT, type ShopRatingSummary } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { toFaDigits } from '@stylist/ui';

/** A shop's rating (ADR 0025): an average only from RATING_MIN_COUNT votes, always with the count. */
export function Rating({ rating }: { rating: ShopRatingSummary }) {
  const count = toFaDigits(rating.count);
  const text =
    rating.average !== null && rating.count >= RATING_MIN_COUNT
      ? t('directory.ratingAvg', { avg: toFaDigits(rating.average.toFixed(1)), count })
      : rating.count > 0
        ? t('directory.ratingFew', { count })
        : t('directory.ratingNone');
  return (
    <span className="text-xs text-gray-700" data-testid="shop-rating">
      {text}
    </span>
  );
}
