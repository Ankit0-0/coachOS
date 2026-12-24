import { StarGlyph } from '@coachos/theme';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Pill } from '@/components/ui/pill';
import { Spacing } from '@/constants/theme';
import type { CoachRating } from '@/lib/api';
import { ratingAccessibilityLabel, ratingSummaryLabel, starFills } from '@/lib/explore';

/** Five stars, rounded down to the half. */
export function Stars({ average, size = 14 }: { average: number; size?: number }) {
  return (
    <View style={styles.stars}>
      {starFills(average).map((fill, index) => (
        <StarGlyph key={index} fill={fill} size={size} />
      ))}
    </View>
  );
}

/** Stars with "4.6 (12)", or "New coach" until there are enough ratings to show. */
export function RatingSummary({ rating, size = 14 }: { rating: CoachRating | null; size?: number }) {
  if (!rating) return <Pill label="New coach" tone="neutral" />;
  return (
    // An image to assistive tech: web ignores aria-label on a plain div.
    <View accessible role="img" aria-label={ratingAccessibilityLabel(rating)} style={styles.row}>
      <Stars average={rating.average} size={size} />
      <ThemedText type="smallBold" themeColor="textSecondary">
        {ratingSummaryLabel(rating)}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  stars: {
    flexDirection: 'row',
    gap: Spacing.half,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
});
