import { StarGlyph, TextField } from '@coachos/theme';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Section } from '@/components/ui/section';
import { HitTarget, Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { reviewApi, type OwnReview } from '@/lib/api';
import { describeError } from '@/lib/api-errors';
import { firstName } from '@/lib/call-requests';

const STARS = [1, 2, 3, 4, 5];
const COMMENT_MAX = 500;
const STAR_SIZE = 32;

type ReviewState = { review: OwnReview | null; canReview: boolean };

async function loadReview(coachId: string): Promise<ReviewState | null> {
  try {
    return await reviewApi.get(coachId);
  } catch {
    // A secondary detail: My coach works without it.
    return null;
  }
}

async function saveReview(coachId: string, rating: number, comment: string): Promise<{ review: OwnReview } | { error: string }> {
  try {
    return { review: await reviewApi.save(coachId, { rating, comment }) };
  } catch (caught) {
    return { error: describeError(caught) };
  }
}

/** "Rate Asha" once they've coached you a week; "You rated Asha ★4" after. */
export function RateCoachCard({ coach }: { coach: { id: string; name: string } }) {
  const theme = useTheme();
  const first = firstName(coach.name);
  const [state, setState] = useState<ReviewState | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void loadReview(coach.id).then((result) => {
      if (active) setState(result);
    });
    return () => {
      active = false;
    };
  }, [coach.id]);

  if (!state || (!state.canReview && !state.review)) return null;

  const startEditing = () => {
    setRating(state.review ? state.review.rating : 0);
    setComment(state.review?.comment ?? '');
    setError(null);
    setIsEditing(true);
  };

  const save = async () => {
    setIsSaving(true);
    setError(null);
    const result = await saveReview(coach.id, rating, comment.trim());
    setIsSaving(false);
    if ('error' in result) {
      setError(result.error);
      return;
    }
    setState({ review: result.review, canReview: true });
    setIsEditing(false);
  };

  const showForm = isEditing || !state.review;

  return (
    <Section title="Your rating">
      <Card style={styles.card}>
        {!showForm && state.review ? (
          <View style={styles.rated}>
            <View style={styles.ratedCopy}>
              <ThemedText type="smallBold">You rated {first}</ThemedText>
              <View accessible role="img" aria-label={`${state.review.rating} out of 5 stars`} style={styles.ratedStars}>
                <StarGlyph fill="full" size={16} />
                <ThemedText type="smallBold">{state.review.rating}</ThemedText>
              </View>
            </View>
            {state.canReview ? <Button label="Edit" variant="ghost" size="sm" onPress={startEditing} /> : null}
          </View>
        ) : (
          <>
            <ThemedText type="heading">Rate {first}</ThemedText>
            <View accessibilityRole="radiogroup" accessibilityLabel={`Rate ${first}`} style={styles.stars}>
              {STARS.map((value) => (
                <Pressable
                  key={value}
                  accessibilityRole="radio"
                  accessibilityLabel={value === 1 ? '1 star' : `${value} stars`}
                  aria-checked={rating === value}
                  aria-disabled={isSaving}
                  disabled={isSaving}
                  onPress={() => setRating(value)}
                  style={({ pressed }) => [styles.star, pressed && { backgroundColor: theme.surfaceInset }]}>
                  <StarGlyph fill={value <= rating ? 'full' : 'empty'} size={STAR_SIZE} />
                </Pressable>
              ))}
            </View>
            <TextField
              value={comment}
              onChangeText={setComment}
              placeholder="A comment for them (optional)"
              accessibilityLabel={`Comment for ${first}`}
              multiline
              maxLength={COMMENT_MAX}
              editable={!isSaving}
            />
            <ThemedText type="meta" themeColor="textMuted">
              Your comment goes only to {first}. Your star rating counts toward their public rating.
            </ThemedText>
            {error ? (
              <View style={[styles.error, { backgroundColor: theme.dangerSoft }]}>
                <ThemedText type="small" themeColor="danger">
                  {error}
                </ThemedText>
              </View>
            ) : null}
            <View style={styles.actions}>
              {state.review ? (
                <View style={styles.action}>
                  <Button label="Cancel" variant="secondary" onPress={() => setIsEditing(false)} disabled={isSaving} fullWidth />
                </View>
              ) : null}
              <View style={styles.action}>
                <Button label="Save" onPress={() => void save()} disabled={rating === 0} loading={isSaving} fullWidth />
              </View>
            </View>
          </>
        )}
      </Card>
    </Section>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.three,
  },
  rated: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  ratedCopy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    flexShrink: 1,
  },
  ratedStars: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  stars: {
    flexDirection: 'row',
    gap: Spacing.one,
  },
  star: {
    minWidth: HitTarget,
    minHeight: HitTarget,
    borderRadius: Radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  error: {
    borderRadius: Radii.sm,
    padding: Spacing.three,
  },
  actions: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  action: {
    flex: 1,
  },
});
