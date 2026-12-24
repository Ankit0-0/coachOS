import { StarGlyph } from '@coachos/theme';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { InsetPanel, Row } from '@/components/ui/card';
import { Modal } from '@/components/ui/modal';
import { Spacing } from '@/constants/theme';
import type { CoachReviews } from '@/lib/api';
import { ratingRowLabel } from '@/lib/call-request-rows';
import { longDateLabel } from '@/lib/dates';

const STARS = [1, 2, 3, 4, 5];

/** Every rating your clients gave you, with the comments only you see. */
export function ReviewsSheet({ reviews, onClose }: { reviews: CoachReviews; onClose: () => void }) {
  return (
    <Modal visible onClose={onClose} title="Your ratings">
      <View style={styles.body}>
        <ThemedText type="small" themeColor="textSecondary">
          {ratingRowLabel(reviews.average, reviews.count)}. Clients see your average stars once 3 have rated you.
          Comments are only for you.
        </ThemedText>
        {reviews.reviews.length === 0 ? (
          <ThemedText type="small" themeColor="textSecondary">
            Clients can rate you after a week of coaching with you.
          </ThemedText>
        ) : (
          <InsetPanel>
            {reviews.reviews.map((review) => (
              <Row key={review.id}>
                <View style={styles.review}>
                  <View style={styles.reviewHead}>
                    <ThemedText type="smallBold" style={styles.name}>
                      {review.clientFirstName}
                    </ThemedText>
                    <ThemedText type="meta" themeColor="textMuted">
                      {longDateLabel(review.updatedAt)}
                    </ThemedText>
                  </View>
                  <View accessible role="img" aria-label={`${review.rating} out of 5 stars`} style={styles.stars}>
                    {STARS.map((value) => (
                      <StarGlyph key={value} fill={value <= review.rating ? 'full' : 'empty'} size={14} />
                    ))}
                  </View>
                  {review.comment ? (
                    <ThemedText type="small" themeColor="textSecondary">
                      {review.comment}
                    </ThemedText>
                  ) : null}
                </View>
              </Row>
            ))}
          </InsetPanel>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: Spacing.three,
  },
  review: {
    flex: 1,
    gap: Spacing.one,
  },
  reviewHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  name: {
    flex: 1,
  },
  stars: {
    flexDirection: 'row',
    gap: Spacing.half,
  },
});
