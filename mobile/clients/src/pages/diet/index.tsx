import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, View } from 'react-native';

import { AiConsentSheet } from '@/components/ai-consent-sheet';
import { DetailHeader } from '@/components/detail-header';
import { MacroSummary } from '@/components/diet/macro-summary';
import { LockedState } from '@/components/locked-state';
import { PlanStateCard } from '@/components/plan-state-card';
import { RestDayCard } from '@/components/rest-day-card';
import { ScreenScaffold } from '@/components/screen-scaffold';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card, InsetPanel } from '@/components/ui/card';
import { Modal } from '@/components/ui/modal';
import { Chip } from '@/components/ui/pill';
import { Radii, Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { useTrackingAssignments } from '@/hooks/use-assignments';
import { useOnboardingStatus } from '@/hooks/use-onboarding-status';
import { useTodaySchedule } from '@/hooks/use-schedule';
import { useRefresh } from '@/hooks/use-refresh';
import { useTheme } from '@/hooks/use-theme';
import { hasDeclinedAi, setDeclinedAi } from '@/lib/ai-consent-storage';
import { ApiError, nutritionApi, trackingApi, type CheckIn, type EstimatedMeal } from '@/lib/api';
import { withPending } from '@/lib/async-task';
import { longDateLabel, todayKey } from '@/lib/dates';
import { confirmDestructive } from '@/lib/confirm';
import { pickAndUploadImage } from '@/lib/image-upload';
import {
  formatAmount,
  summariseDay,
  type MacroBreakdownRow,
  type MealMacrosRow,
  type NutritionDay,
} from '@/lib/macros';
import { useOpenPhotoViewer } from '@/lib/photo-viewer';
import { cycleDayLabel, dietDayOf } from '@/lib/plan-content';
import { formatCalories } from '@/lib/plan-units';
import { Checkbox, ProgressBar, TextField } from '@coachos/theme';

/** What today's saved check-in puts back on screen; none yet means an empty day. */
function restoredDay(checkIn: CheckIn | undefined) {
  return {
    checkedIds: new Set(checkIn?.completedItemIds ?? []),
    // Reads carry signed URLs only, never keys — which is fine, because
    // adding a photo sends just that meal's key and the server merges.
    photoUris: checkIn?.photoUrls ?? {},
    comment: checkIn?.notes ?? '',
    mealRows: checkIn?.mealMacros ?? [],
  };
}

/** Each meal's "how was this worked out" rows, by meal id. */
function breakdownsOf(day: NutritionDay): Record<string, MacroBreakdownRow[]> {
  const loaded: Record<string, MacroBreakdownRow[]> = {};
  for (const meal of day.meals) if (meal.breakdown) loaded[meal.mealItemId] = meal.breakdown;
  return loaded;
}

function photoUrlsOf(checkIn: CheckIn): Record<string, string> {
  return checkIn.photoUrls ?? {};
}

type EstimateOutcome = { status: 'ok'; row: EstimatedMeal } | { status: 'consent' } | { status: 'failed' };

/** One estimate request; a 403 there means AI is off for this person. */
async function requestEstimate(input: { assignmentId: string; date: string; mealItemId: string }): Promise<EstimateOutcome> {
  try {
    return { status: 'ok', row: await nutritionApi.estimate(input) };
  } catch (error) {
    return error instanceof ApiError && error.status === 403 ? { status: 'consent' } : { status: 'failed' };
  }
}

export function DietDetailsScreen() {
  const theme = useTheme();
  const { user, refreshUser } = useAuth();
  const openViewer = useOpenPhotoViewer();
  const onboarding = useOnboardingStatus();
  const tracking = useTrackingAssignments();
  // Today's day of the cycle, resolved by the backend.
  const schedule = useTodaySchedule();
  const today = schedule.diet;
  const dietAssignment = tracking.diet;
  const assignmentId = dietAssignment?.id;
  const day = useMemo(() => dietDayOf(today), [today]);
  const meals = day?.meals ?? [];

  // Per-meal state, keyed by the plan's meal ids (which are also the check-in item ids).
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  /** Signed URLs from the API, or a local file while an upload is saving. */
  const [photoUris, setPhotoUris] = useState<Record<string, string>>({});
  // Component state only: nothing about one client's day is kept at module
  // level, where it would survive a sign-out and show to the next user.
  const [comment, setComment] = useState('');
  const [isSavingLog, setIsSavingLog] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  /** Which meal is mid-upload, so only that row shows a spinner. */
  const [uploadingMealId, setUploadingMealId] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  /** Meals a photo estimate or the coach has set, from today's check-in. */
  const [mealRows, setMealRows] = useState<MealMacrosRow[]>([]);
  /** Which meal's photo is being worked out, so its row shows a spinner. */
  const [estimatingMealId, setEstimatingMealId] = useState<string | null>(null);
  const [breakdowns, setBreakdowns] = useState<Record<string, MacroBreakdownRow[]>>({});
  /** The meal whose "how was this worked out" sheet is open. */
  const [breakdownMealId, setBreakdownMealId] = useState<string | null>(null);
  const [breakdownFailed, setBreakdownFailed] = useState(false);
  /** The meal waiting on the AI consent sheet. */
  const [consentMealId, setConsentMealId] = useState<string | null>(null);

  /**
   * Today's saved check-in: ticks, photos and the comment, so progress survives restarts.
   * The compiler memoises it on assignmentId; a manual useCallback made it skip this screen.
   */
  const loadToday = async () => {
    if (!assignmentId) return;
    try {
      const rows = await trackingApi.listCheckIns({ assignmentId, from: todayKey(), to: todayKey() });
      const restored = restoredDay(rows[0]);
      setCheckedIds(restored.checkedIds);
      setPhotoUris(restored.photoUris);
      setComment(restored.comment);
      setMealRows(restored.mealRows);
    } catch {
      // Could not restore — keep whatever is on screen.
    }
  };

  // Restored on focus (and again if the assignment changes); pull-to-refresh
  // calls it directly.
  useFocusEffect(() => {
    void loadToday();
  });

  const { isRefreshing, refresh } = useRefresh(onboarding.reload, tracking.reload, schedule.reload, loadToday);

  /** Only ids that belong to the current plan — a stale tick from an old plan never gets saved. */
  function completedItemIds(ids: Set<string>): string[] {
    return meals.filter((meal) => ids.has(meal.id)).map((meal) => meal.id);
  }

  const handleToggleMeal = (id: string) => {
    const next = new Set(checkedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);

    setCheckedIds(next);
    setSaveMessage(null);

    if (assignmentId) {
      trackingApi
        .saveCheckIn({ assignmentId, date: todayKey(), completedItemIds: completedItemIds(next) })
        .catch(() => {
          // Optimistic UI — keep the local toggle even if the sync fails.
        });
    }
  };

  /** Today's meal photos, swiping from the one tapped. */
  const openMealPhoto = (mealId: string) => {
    const withPhotos = meals.filter((meal) => photoUris[meal.id]);
    openViewer(
      withPhotos.map((meal) => ({
        id: meal.id,
        url: photoUris[meal.id],
        title: meal.label,
        subtitle: longDateLabel(todayKey()),
        accessibilityLabel: `Photo of ${meal.label}`,
      })),
      Math.max(0, withPhotos.findIndex((meal) => meal.id === mealId)),
    );
  };

  /** Shows the consent sheet, unless they said "Not now" on this device before. */
  const askForConsent = async (mealId: string) => {
    if (await hasDeclinedAi()) return;
    setConsentMealId(mealId);
  };

  /**
   * Works the meal out from its photo. An enhancement: when it fails, the
   * planned numbers stay and nothing is shown.
   */
  const runEstimate = async (mealId: string) => {
    if (!assignmentId) return;
    setEstimatingMealId(mealId);
    const outcome = await requestEstimate({ assignmentId, date: todayKey(), mealItemId: mealId });
    setEstimatingMealId(null);
    if (outcome.status === 'ok') {
      const row = outcome.row;
      setMealRows((current) => [...current.filter((item) => item.mealItemId !== mealId), row]);
      const breakdown = row.breakdown;
      if (breakdown) setBreakdowns((current) => ({ ...current, [mealId]: breakdown }));
    } else if (outcome.status === 'consent') {
      // The server has AI off for them: read it again, then ask as usual.
      const fresh = await refreshUser();
      if (!fresh || !fresh.aiConsent) await askForConsent(mealId);
    }
  };

  /** The photo goes to the AI provider only once they have allowed it. */
  const estimateMeal = async (mealId: string) => {
    if (user && !user.aiConsent) {
      await askForConsent(mealId);
      return;
    }
    await runEstimate(mealId);
  };

  const allowConsent = () => {
    const mealId = consentMealId;
    setConsentMealId(null);
    if (mealId) void runEstimate(mealId);
  };

  const declineConsent = () => {
    setConsentMealId(null);
    void setDeclinedAi(true);
  };

  const handlePhotoPick = async (id: string) => {
    if (uploadingMealId || !assignmentId) return;

    setPhotoError(null);
    setSaveMessage(null);

    const result = await withPending(
      (pending) => setUploadingMealId(pending ? id : null),
      () => pickAndUploadImage('diet'),
    );

    // Backing out of the picker is not a failure — leave the row untouched.
    if (result.status === 'cancelled') return;
    if (result.status === 'error') {
      setPhotoError(result.message);
      return;
    }

    // Show the local file straight away, then swap in the signed URL the API
    // returns once the key is saved against today's check-in.
    setPhotoUris((current) => ({ ...current, [id]: result.uri }));

    try {
      const checkIn = await trackingApi.saveCheckIn({
        assignmentId,
        date: todayKey(),
        completedItemIds: completedItemIds(checkedIds),
        // Only this meal's key: the server merges it into the stored map, so
        // photos on the other meals are left exactly as they were.
        photoKeys: { [id]: result.key },
      });
      const signedUrl = photoUrlsOf(checkIn)[id];
      if (signedUrl) setPhotoUris((current) => ({ ...current, [id]: signedUrl }));
      if (meals.some((meal) => meal.id === id && meal.macros)) void estimateMeal(id);
    } catch (error) {
      setPhotoError(
        error instanceof Error
          ? `Photo uploaded, but saving it to today's log failed: ${error.message}`
          : "Photo uploaded, but saving it to today's log failed.",
      );
    }
  };

  const openBreakdown = async (mealId: string) => {
    setBreakdownMealId(mealId);
    setBreakdownFailed(false);
    if (breakdowns[mealId] || !assignmentId) return;
    try {
      const day = await nutritionApi.day({ assignmentId, date: todayKey() });
      const loaded = breakdownsOf(day);
      setBreakdowns((current) => ({ ...current, ...loaded }));
      if (!loaded[mealId]) setBreakdownFailed(true);
    } catch {
      setBreakdownFailed(true);
    }
  };

  const handleRemovePhoto = async (id: string, label: string) => {
    if (!assignmentId || !photoUris[id]) return;
    const confirmed = await confirmDestructive({
      title: 'Remove meal photo?',
      message: `This deletes the photo for ${label} for good. The meal stays ticked.`,
      confirmLabel: 'Remove',
    });
    if (!confirmed) return;

    const previous = photoUris[id];
    setPhotoError(null);
    setPhotoUris((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    try {
      const checkIn = await trackingApi.saveCheckIn({
        assignmentId,
        date: todayKey(),
        completedItemIds: completedItemIds(checkedIds),
        // A null value removes just this meal's photo.
        photoKeys: { [id]: null },
      });
      setPhotoUris(photoUrlsOf(checkIn));
    } catch (error) {
      setPhotoUris((current) => ({ ...current, [id]: previous }));
      setPhotoError(error instanceof Error ? error.message : 'Could not remove the photo. Please try again.');
    }
  };

  const handleSaveDietLog = async () => {
    if (!assignmentId) return;
    try {
      setIsSavingLog(true);
      await trackingApi.saveCheckIn({
        assignmentId,
        date: todayKey(),
        completedItemIds: completedItemIds(checkedIds),
        // The day's comment goes to the coach with the log.
        notes: comment.trim(),
      });
      setSaveMessage('Diet log saved to your history.');
    } catch (error) {
      setSaveMessage(
        error instanceof Error ? error.message : 'Could not save the diet log. Please try again.',
      );
    }
    setIsSavingLog(false);
  };

  if (onboarding.isLoading) {
    return (
      <ScreenScaffold includeBottomTabInset>
        <ActivityIndicator color={theme.textSecondary} />
      </ScreenScaffold>
    );
  }

  if (!onboarding.hasCoach) {
    return <LockedState title="Diet" refreshing={isRefreshing} onRefresh={refresh} />;
  }

  if (tracking.isLoading || schedule.isLoading) {
    return (
      <ScreenScaffold includeBottomTabInset>
        <DetailHeader title="Diet" subtitle="Loading your plan…" />
        <ActivityIndicator color={theme.textSecondary} />
      </ScreenScaffold>
    );
  }

  // Diet cycles have no rest days, but a day can still be empty if the coach
  // left it so; treat that the same way.
  if (today?.isRestDay) {
    return (
      <ScreenScaffold includeBottomTabInset refreshing={isRefreshing} onRefresh={refresh}>
        <DetailHeader title="Diet" subtitle={today.title} />
        <RestDayCard cycleLabel={cycleDayLabel(today)} />
      </ScreenScaffold>
    );
  }

  // Only fall through to the plan when there is a real, readable one.
  if (!dietAssignment || !today || meals.length === 0) {
    const failed = !dietAssignment && tracking.error;
    return (
      <ScreenScaffold includeBottomTabInset refreshing={isRefreshing} onRefresh={refresh}>
        <DetailHeader title="Diet" subtitle={failed ? 'Something went wrong' : 'No plan yet'} />
        {failed ? (
          <PlanStateCard
            tone="danger"
            title="Couldn't load your diet plan"
            message={`${tracking.error?.message ?? 'Check your connection.'} Pull down to try again.`}
          />
        ) : (
          <PlanStateCard
            title="Your coach hasn't assigned a diet plan yet"
            message="When they do, your meals will appear here. Pull down to check again."
          />
        )}
      </ScreenScaffold>
    );
  }

  const mealsDone = meals.filter((meal) => checkedIds.has(meal.id)).length;
  const macros = summariseDay(meals, completedItemIds(checkedIds), mealRows);
  const openMeal = meals.find((meal) => meal.id === breakdownMealId);
  const openBreakdownRows = breakdownMealId ? breakdowns[breakdownMealId] : undefined;

  return (
    <ScreenScaffold includeBottomTabInset refreshing={isRefreshing} onRefresh={refresh}>
      <DetailHeader title="Diet" subtitle={dietAssignment.title} />

      {tracking.error ? (
        <PlanStateCard
          tone="danger"
          title="Couldn't refresh your plan"
          message={`${tracking.error.message} Showing the last version loaded.`}
        />
      ) : null}

      <Card style={styles.summary}>
        <View style={styles.summaryChips}>
          <Chip label={`Diet · ${cycleDayLabel(today)}`} tone="terracotta" />
          {day?.calories ? <Chip label={formatCalories(day.calories)} tone="neutral" /> : null}
        </View>
        {day?.label ? <ThemedText type="heading">{day.label}</ThemedText> : null}
        <ProgressBar
          value={meals.length > 0 ? mealsDone / meals.length : 0}
          color="chartDiet"
          label={`${mealsDone} of ${meals.length} meals done`}
        />
        {macros ? (
          <MacroSummary
            eaten={macros.eaten}
            planned={macros.planned}
            note="Eaten of what your coach planned. Meals count when you tick them."
          />
        ) : null}
      </Card>

      <Card style={styles.mealsCard}>
        <ThemedText type="heading">Meals</ThemedText>
        <InsetPanel>
          {meals.map((meal) => {
            const checked = checkedIds.has(meal.id);
            const imageUri = photoUris[meal.id];
            const row = mealRows.find((item) => item.mealItemId === meal.id);
            const isEstimating = estimatingMealId === meal.id;
            const macroLineText = row
              ? `${formatAmount(row.kcal)} kcal${row.source === 'COACH' ? ', set by your coach' : ''}`
              : meal.macros
                ? `${formatAmount(meal.macros.kcal)} kcal planned`
                : null;
            return (
              <View key={meal.id} style={[styles.row, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <View style={styles.rowTop}>
                  <Checkbox checked={checked} accessibilityLabel={meal.label} onPress={() => handleToggleMeal(meal.id)} />
                  <ThemedText
                    type="smallBold"
                    themeColor={checked ? 'textMuted' : 'textPrimary'}
                    style={[styles.rowText, checked && styles.done]}>
                    {meal.label}
                  </ThemedText>
                  <Button
                    label={imageUri ? 'Change' : 'Photo'}
                    variant="secondary"
                    size="sm"
                    icon={{ ios: 'camera', android: 'photo_camera', web: 'photo_camera' }}
                    loading={uploadingMealId === meal.id}
                    disabled={uploadingMealId !== null}
                    accessibilityLabel={`${imageUri ? 'Change' : 'Add'} photo for ${meal.label}`}
                    onPress={() => void handlePhotoPick(meal.id)}
                  />
                </View>

                {isEstimating ? (
                  <View style={styles.macroLine}>
                    <ActivityIndicator size="small" color={theme.textMuted} />
                    <ThemedText type="meta" themeColor="textMuted">
                      Working out this meal from your photo…
                    </ThemedText>
                  </View>
                ) : macroLineText ? (
                  <View style={styles.macroLine}>
                    <ThemedText type="meta" themeColor="textMuted">
                      {macroLineText}
                    </ThemedText>
                    {row?.source === 'ESTIMATED' ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Estimate for ${meal.label}. Show how it was worked out`}
                        hitSlop={Spacing.twoHalf}
                        onPress={() => void openBreakdown(meal.id)}>
                        <Chip label="Estimate" tone="neutral" />
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}

                {imageUri ? (
                  <View style={styles.thumbnailWrap}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Photo of ${meal.label}`}
                      accessibilityHint="Opens the photo full size"
                      onPress={() => openMealPhoto(meal.id)}>
                      <Image source={{ uri: imageUri }} style={[styles.thumbnail, { backgroundColor: theme.surfaceInset }]} />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove photo for ${meal.label}`}
                      onPress={() => void handleRemovePhoto(meal.id, meal.label)}
                      hitSlop={10}
                      style={[styles.removeBadge, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                      <SymbolView
                        name={{ ios: 'xmark', android: 'close', web: 'close' }}
                        size={12}
                        tintColor={theme.textPrimary}
                      />
                    </Pressable>
                  </View>
                ) : null}
              </View>
            );
          })}
        </InsetPanel>
        {photoError ? (
          <ThemedText type="small" themeColor="warning">
            {photoError}
          </ThemedText>
        ) : null}
      </Card>

      <Card style={styles.commentCard}>
        <ThemedText type="heading">Comment</ThemedText>
        <TextField
          value={comment}
          onChangeText={setComment}
          placeholder="How was today's diet?"
          multiline
          numberOfLines={4}
          maxLength={2000}
          accessibilityLabel="Comment on today's diet"
        />
        <ThemedText type="meta">Your coach sees this when you save the diet log.</ThemedText>
      </Card>

      <AiConsentSheet visible={consentMealId !== null} onAllowed={allowConsent} onNotNow={declineConsent} />

      <Modal
        visible={breakdownMealId !== null}
        onClose={() => setBreakdownMealId(null)}
        title={openMeal ? openMeal.label : 'Estimate'}>
        <ThemedText type="small" themeColor="textSecondary">
          Estimated from your photo and your coach&apos;s plan. Not exact.
        </ThemedText>
        {openBreakdownRows ? (
          <InsetPanel>
            {openBreakdownRows.map((item, index) => (
              <View
                key={`${item.food}-${index}`}
                style={[styles.breakdownRow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <ThemedText type="smallBold">{item.food}</ThemedText>
                <ThemedText type="meta" themeColor="textSecondary">
                  {breakdownDetail(item)}
                </ThemedText>
                {item.matchedName ? (
                  <ThemedText type="meta" themeColor="textMuted">
                    {`Looked up as ${item.matchedName}`}
                  </ThemedText>
                ) : null}
              </View>
            ))}
          </InsetPanel>
        ) : breakdownFailed ? (
          <ThemedText type="small" themeColor="textSecondary">
            The details didn&apos;t load. Pull down on the diet page and try again.
          </ThemedText>
        ) : (
          <ActivityIndicator color={theme.textSecondary} />
        )}
      </Modal>

      <View style={styles.footer}>
        {saveMessage ? (
          <ThemedText
            type="small"
            themeColor={saveMessage.startsWith('Diet log saved') ? 'success' : 'warning'}
            style={styles.footerMessage}>
            {saveMessage}
          </ThemedText>
        ) : null}
        <Button label={isSavingLog ? 'Saving…' : 'Save diet log'} loading={isSavingLog} onPress={handleSaveDietLog} />
      </View>
    </ScreenScaffold>
  );
}

/** "100 g planned · about 50% eaten · 129 kcal". */
function breakdownDetail(item: MacroBreakdownRow): string {
  return [
    item.grams !== null ? `${formatAmount(item.grams)} g planned` : null,
    `about ${Math.round(item.portionEaten * 100)}% eaten`,
    `${formatAmount(item.kcal)} kcal`,
  ]
    .filter(Boolean)
    .join(' · ');
}

const styles = StyleSheet.create({
  macroLine: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  breakdownRow: {
    borderRadius: Radii.md,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.twoHalf,
    gap: Spacing.half,
  },
  summary: {
    gap: Spacing.twoHalf,
  },
  summaryChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  mealsCard: {
    gap: Spacing.three,
  },
  row: {
    borderRadius: Radii.md,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.twoHalf,
    gap: Spacing.twoHalf,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.twoHalf,
    minHeight: 36,
  },
  rowText: {
    flex: 1,
  },
  done: {
    textDecorationLine: 'line-through',
  },
  thumbnailWrap: {
    alignSelf: 'stretch',
  },
  thumbnail: {
    width: '100%',
    height: 120,
    borderRadius: Radii.sm,
  },
  removeBadge: {
    position: 'absolute',
    top: Spacing.two,
    right: Spacing.two,
    width: 28,
    height: 28,
    borderRadius: Radii.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  commentCard: {
    gap: Spacing.twoHalf,
  },
  footer: {
    gap: Spacing.two,
  },
  footerMessage: {
    textAlign: 'center',
  },
});
