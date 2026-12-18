import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, View } from 'react-native';

import { DayDetailModal, type DayDetailLoader } from '@/components/history/DayDetailModal';
import { MonthNavigator } from '@/components/history/MonthNavigator';
import { MonthlyActivityCalendar, type DailyActivity } from '@/components/history/MonthlyActivityCalendar';
import { WeightChart } from '@/components/history/WeightChart';
import { WeightRangeSelector } from '@/components/history/WeightRangeSelector';
import { LockedState } from '@/components/locked-state';
import { PlanStateCard } from '@/components/plan-state-card';
import { ScreenScaffold } from '@/components/screen-scaffold';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Radii, Spacing } from '@/constants/theme';
import { useOnboardingStatus } from '@/hooks/use-onboarding-status';
import { useScheduleRange } from '@/hooks/use-schedule';
import { useTheme } from '@/hooks/use-theme';
import { useTrackingAssignments } from '@/hooks/use-assignments';
import { useRefresh } from '@/hooks/use-refresh';
import { scheduleApi, trackingApi, type CheckIn, type WeightEntry } from '@/lib/api';
import { withPending } from '@/lib/async-task';
import { dayOfMonth, longDateLabel, monthRange, shiftMonth, todayKey, type CalendarMonth } from '@/lib/dates';
import { confirmDestructive } from '@/lib/confirm';
import { pickAndUploadImage } from '@/lib/image-upload';
import { useOpenPhotoViewer } from '@/lib/photo-viewer';
import { summariseDay } from '@/lib/macros';
import { dietDayOf, type DietPlanMeal } from '@/lib/plan-content';
import { parseWeightInput } from '@/lib/weight';
import { DEFAULT_WEIGHT_RANGE, weightRangeDates, type WeightRangeKey } from '@/lib/weight-range';
import { TextField } from '@coachos/theme';

export function HistoryScreen() {
  const theme = useTheme();
  const openViewer = useOpenPhotoViewer();
  const onboarding = useOnboardingStatus();
  const { hasCoach, isLoading: isCheckingOnboarding } = onboarding;
  const tracking = useTrackingAssignments();
  const { workout: workoutAssignment, diet: dietAssignment } = tracking;

  const [workoutCheckIns, setWorkoutCheckIns] = useState<CheckIn[]>([]);
  const [dietCheckIns, setDietCheckIns] = useState<CheckIn[]>([]);
  /** Every weigh-in in the chart's selected range. */
  const [weights, setWeights] = useState<WeightEntry[]>([]);
  /** Today's saved weigh-in, if any. Kept apart: a past month under "By month" leaves it out of `weights`. */
  const [todayEntry, setTodayEntry] = useState<WeightEntry | undefined>(undefined);
  const [weightRange, setWeightRange] = useState<WeightRangeKey>(DEFAULT_WEIGHT_RANGE);
  const [isLoadingWeights, setIsLoadingWeights] = useState(true);
  const now = new Date();
  const [viewedMonth, setViewedMonth] = useState({ year: now.getFullYear(), month: now.getMonth() });
  const month = monthRange(viewedMonth.year, viewedMonth.month);
  const isAtCurrentMonth =
    viewedMonth.year === now.getFullYear() && viewedMonth.month === now.getMonth();
  /** The chart's month under "By month", paged apart from the activity calendar. */
  const [chartMonth, setChartMonth] = useState<CalendarMonth>({ year: now.getFullYear(), month: now.getMonth() });
  const chartMonthLabel = monthRange(chartMonth.year, chartMonth.month).monthYearLabel;
  const isChartAtCurrentMonth = chartMonth.year === now.getFullYear() && chartMonth.month === now.getMonth();

  const stepMonth = (delta: number) => setViewedMonth((current) => shiftMonth(current, delta));
  const stepChartMonth = (delta: number) => setChartMonth((current) => shiftMonth(current, delta));

  const [weightInput, setWeightInput] = useState('');
  const [isLoggingWeight, setIsLoggingWeight] = useState(false);
  const [weightMessage, setWeightMessage] = useState<string | null>(null);
  /** An optional progress photo for today's weigh-in. */
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [photoKey, setPhotoKey] = useState<string | null>(null);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);

  const [loadError, setLoadError] = useState<string | null>(null);
  const workoutAssignmentId = workoutAssignment?.id;
  const dietAssignmentId = dietAssignment?.id;
  // Month and range changes can overlap: only the latest request of each kind may land.
  const latestActivityRequest = useRef(0);
  const latestWeightRequest = useRef(0);
  /** The calendar day open in the detail modal. */
  const [openDate, setOpenDate] = useState<string | null>(null);

  // Just the one date: its schedule, then each of that day's plans' check-in.
  const loadDay = useCallback<DayDetailLoader>(async (date) => {
    const schedule = await scheduleApi.list({ from: date, to: date });
    const assignmentIds = [...new Set(schedule.map((entry) => entry.assignmentId))];
    const checkIns = await Promise.all(
      assignmentIds.map((assignmentId) => trackingApi.listCheckIns({ assignmentId, from: date, to: date })),
    );
    return { schedule, checkIns: checkIns.flat() };
  }, []);

  const loadActivity = useCallback(async () => {
    const request = ++latestActivityRequest.current;
    const listMonth = (assignmentId: typeof workoutAssignmentId) =>
      assignmentId
        ? trackingApi.listCheckIns({ assignmentId, from: month.from, to: month.to })
        : Promise.resolve<CheckIn[]>([]);
    try {
      const [workoutRows, dietRows] = await Promise.all([listMonth(workoutAssignmentId), listMonth(dietAssignmentId)]);
      if (request !== latestActivityRequest.current) return;
      setWorkoutCheckIns(workoutRows);
      setDietCheckIns(dietRows);
      setLoadError(null);
    } catch (error) {
      if (request !== latestActivityRequest.current) return;
      // Keep what is on screen and say so, on first load and on refresh alike.
      setLoadError(error instanceof Error ? error.message : 'Could not load your history.');
    }
  }, [workoutAssignmentId, dietAssignmentId, month.from, month.to]);

  // The dates are worked out per request, so a screen left open past midnight
  // still ends its range on the new today.
  const loadWeights = useCallback(async () => {
    const request = ++latestWeightRequest.current;
    const range = weightRangeDates(weightRange, chartMonth);
    const today = todayKey();
    const rangeHasToday = range.from <= today && today <= range.to;
    // Outside the try: React Compiler can't compile a conditional inside one.
    const listToday = () => (rangeHasToday ? null : trackingApi.listWeights({ from: today, to: today }));
    const entryForToday = (rows: WeightEntry[], todayRows: WeightEntry[] | null) =>
      (todayRows ?? rows).find((entry) => entry.date === today);
    try {
      const [rows, todayRows] = await Promise.all([trackingApi.listWeights(range), listToday()]);
      if (request === latestWeightRequest.current) {
        setWeights(rows);
        setTodayEntry(entryForToday(rows, todayRows));
        setLoadError(null);
      }
    } catch (error) {
      if (request === latestWeightRequest.current) {
        setLoadError(error instanceof Error ? error.message : 'Could not load your weight history.');
      }
    }
    if (request === latestWeightRequest.current) setIsLoadingWeights(false);
  }, [weightRange, chartMonth]);

  // Reloads on focus, and whenever the viewed month or the chart's range changes.
  useFocusEffect(
    useCallback(() => {
      void loadActivity();
    }, [loadActivity]),
  );
  useFocusEffect(
    useCallback(() => {
      void loadWeights();
    }, [loadWeights]),
  );

  // What was scheduled on each date of the month, resolved by the backend — a
  // rotating plan has a different item count (and rest days) per date.
  const schedule = useScheduleRange(month.from, month.to);

  const { isRefreshing, refresh } = useRefresh(
    onboarding.reload,
    tracking.reload,
    schedule.reload,
    loadActivity,
    loadWeights,
  );
  const chartRange = weightRangeDates(weightRange, chartMonth);
  /** A saved weigh-in joins the chart only when its date is in the chart's range. */
  const showOnChart = (entry: WeightEntry) =>
    setWeights((current) =>
      entry.date >= chartRange.from && entry.date <= chartRange.to
        ? [...current.filter((row) => row.date !== entry.date), entry]
        : current,
    );

  const scheduleByDate = new Map<
    string,
    { workoutTotal: number; dietTotal: number; isRestDay: boolean; workoutIds: string[]; dietIds: string[]; dietMeals: DietPlanMeal[] }
  >();
  for (const entry of schedule.entries) {
    const row = scheduleByDate.get(entry.date) ?? {
      workoutTotal: 0,
      dietTotal: 0,
      isRestDay: false,
      workoutIds: [] as string[],
      dietIds: [] as string[],
      dietMeals: [] as DietPlanMeal[],
    };
    if (entry.type === 'WORKOUT') {
      row.workoutTotal = entry.itemCount;
      row.isRestDay = entry.isRestDay;
      row.workoutIds = entry.itemIds;
    } else {
      row.dietTotal = entry.itemCount;
      row.dietIds = entry.itemIds;
      row.dietMeals = dietDayOf(entry)?.meals ?? [];
    }
    scheduleByDate.set(entry.date, row);
  }

  /**
   * Only ids that were scheduled that day count. A plan edited since may no
   * longer contain an id an old check-in holds; those are ignored rather than
   * counted against a total they do not belong to.
   */
  function countScheduled(checkIn: CheckIn | undefined, ids: string[]): number {
    if (!checkIn) return 0;
    const scheduled = new Set(ids);
    return checkIn.completedItemIds.filter((id) => scheduled.has(id)).length;
  }

  const dailyActivity: DailyActivity[] = Array.from(
    { length: month.daysInMonth },
    (_, index) => index + 1,
  ).map((day) => {
    const dateKey = `${month.from.slice(0, 8)}${String(day).padStart(2, '0')}`;
    const scheduled = scheduleByDate.get(dateKey);
    const workoutCheckIn = workoutCheckIns.find((checkIn) => dayOfMonth(checkIn.date) === day);
    const dietCheckIn = dietCheckIns.find((checkIn) => dayOfMonth(checkIn.date) === day);
    const macros = summariseDay(scheduled?.dietMeals ?? [], dietCheckIn?.completedItemIds ?? [], dietCheckIn?.mealMacros);
    return {
      date: day,
      workoutCompleted: countScheduled(workoutCheckIn, scheduled?.workoutIds ?? []),
      workoutTotal: scheduled?.workoutTotal ?? 0,
      dietCompleted: countScheduled(dietCheckIn, scheduled?.dietIds ?? []),
      dietTotal: scheduled?.dietTotal ?? 0,
      isRestDay: scheduled?.isRestDay ?? false,
      ...(macros ? { macroCompleted: macros.eaten.kcal, macroTotal: macros.planned.kcal } : {}),
    };
  });
  const showsMacros = dailyActivity.some((entry) => (entry.macroTotal ?? 0) > 0);

  const today = todayKey();
  // Past days and today open; the future has nothing to show.
  const lastPressableDay = month.to <= today ? month.daysInMonth : month.from > today ? 0 : dayOfMonth(today);

  // Rest days are not misses, so they are out of both sides of the ratio.
  const trainingDays = dailyActivity.filter((entry) => !entry.isRestDay);
  const completedDays = trainingDays.filter(
    (entry) => entry.workoutCompleted > 0 || entry.dietCompleted > 0,
  ).length;
  const restDays = dailyActivity.length - trainingDays.length;

  const average =
    weights.length > 0 ? weights.reduce((sum, entry) => sum + entry.weightKg, 0) / weights.length : null;

  /**
   * The local file while one is pending, otherwise whatever today's saved entry
   * already has — so a photo logged earlier in the day is still visible.
   */
  const photoDisplayUri = photoUri ?? todayEntry?.photoUrl ?? null;

  const handlePickPhoto = async () => {
    if (isUploadingPhoto) return;

    setWeightMessage(null);
    const result = await withPending(setIsUploadingPhoto, () => pickAndUploadImage('weight'));

    // Cancelling keeps whatever photo was already attached.
    if (result.status === 'cancelled') return;
    if (result.status === 'error') {
      setWeightMessage(result.message);
      return;
    }

    setPhotoUri(result.uri);
    setPhotoKey(result.key);
  };

  const handleRemovePhoto = async () => {
    // Picked but never saved: nothing to delete on the server.
    if (photoUri) {
      setPhotoUri(null);
      setPhotoKey(null);
      return;
    }
    if (!todayEntry?.photoUrl) return;

    const confirmed = await confirmDestructive({
      title: 'Remove progress photo?',
      message: "This deletes today's photo for good. Your weight stays logged.",
      confirmLabel: 'Remove',
    });
    if (!confirmed) return;

    const previous = todayEntry;
    setWeightMessage(null);
    setTodayEntry({ ...previous, photoUrl: null });
    try {
      const entry = await trackingApi.saveWeight({ date: previous.date, weightKg: previous.weightKg, photoKey: null });
      setTodayEntry(entry);
      showOnChart(entry);
    } catch (error) {
      setTodayEntry(previous);
      setWeightMessage(error instanceof Error ? error.message : 'Could not remove the photo. Please try again.');
    }
  };

  const handleLogWeight = async () => {
    // Checked here so an out-of-range weight gets a reason, not the API's bare 400.
    const weight = parseWeightInput(weightInput);
    if (weight.status === 'invalid') {
      setWeightMessage(weight.message);
      return;
    }
    // Built before the try: React Compiler can't compile a conditional inside one.
    const update = {
      date: todayKey(),
      weightKg: weight.kg,
      // Only sent when a photo was picked this session, so logging a weight
      // on its own never clears a photo added earlier.
      ...(photoKey ? { photoKey } : {}),
    };
    try {
      setIsLoggingWeight(true);
      setWeightMessage(null);
      const entry = await trackingApi.saveWeight(update);
      setWeightInput('');
      // Today's entry carries the saved photo as a signed URL now, so the local file can go.
      setPhotoUri(null);
      setPhotoKey(null);
      // On screen straight from the response; the reload after confirms it against the range.
      setTodayEntry(entry);
      showOnChart(entry);
      void loadWeights();
      setWeightMessage('Saved today\u2019s weight.');
    } catch (error) {
      setWeightMessage(
        error instanceof Error ? error.message : 'Could not save the weight. Please try again.',
      );
    }
    setIsLoggingWeight(false);
  };

  if (isCheckingOnboarding) {
    return (
      <ScreenScaffold includeBottomTabInset>
        <ActivityIndicator color={theme.textSecondary} />
      </ScreenScaffold>
    );
  }

  if (!hasCoach) {
    return <LockedState title="History" refreshing={isRefreshing} onRefresh={refresh} />;
  }

  return (
    <ScreenScaffold includeBottomTabInset refreshing={isRefreshing} onRefresh={refresh}>
      <View style={styles.header}>
        <ThemedText type="display">History</ThemedText>
        <ThemedText themeColor="textSecondary">Your weight trend and check-ins.</ThemedText>
      </View>

      {loadError ? (
        <PlanStateCard
          tone="danger"
          title="Couldn't load your history"
          message={`${loadError} Pull down to try again.`}
        />
      ) : null}

      <Card style={styles.chartCard}>
        <View style={styles.chartHeader}>
          <ThemedText type="heading">Weight</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {isLoadingWeights ? 'Loading…' : average !== null ? `${average.toFixed(1)} kg avg` : 'No data yet'}
          </ThemedText>
        </View>

        <WeightRangeSelector value={weightRange} onChange={setWeightRange} />
        {weightRange === 'month-by-month' ? (
          <MonthNavigator
            label={chartMonthLabel}
            onPrevious={() => stepChartMonth(-1)}
            onNext={() => stepChartMonth(1)}
            isAtCurrentMonth={isChartAtCurrentMonth}
          />
        ) : null}

        <WeightChart entries={weights} from={chartRange.from} to={chartRange.to} />

        <View style={styles.weightForm}>
          <TextField
            style={styles.weightInput}
            value={weightInput}
            onChangeText={setWeightInput}
            keyboardType="decimal-pad"
            placeholder={todayEntry ? `Today: ${todayEntry.weightKg} kg` : "Today's weight (kg)"}
            accessibilityLabel="Today's weight in kilograms"
            editable={!isLoggingWeight}
          />
          <Button
            label={isLoggingWeight ? 'Saving…' : 'Save'}
            loading={isLoggingWeight}
            onPress={handleLogWeight}
          />
        </View>
        <Button
          label={photoDisplayUri ? 'Change progress photo' : 'Add a progress photo'}
          variant="secondary"
          icon={{ ios: 'camera', android: 'photo_camera', web: 'photo_camera' }}
          accessibilityLabel={photoDisplayUri ? 'Change progress photo' : 'Add progress photo'}
          loading={isUploadingPhoto}
          disabled={isUploadingPhoto || isLoggingWeight}
          onPress={() => void handlePickPhoto()}
        />

        {photoDisplayUri ? (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Progress photo for today"
              accessibilityHint="Opens the photo full size"
              onPress={() =>
                openViewer(
                  [
                    {
                      id: 'today-progress',
                      url: photoDisplayUri,
                      title: todayEntry ? `${todayEntry.weightKg} kg` : 'Progress photo',
                      subtitle: longDateLabel(todayKey()),
                      accessibilityLabel: 'Progress photo for today',
                    },
                  ],
                  0,
                )
              }>
              <Image
                source={{ uri: photoDisplayUri }}
                style={[styles.photoPreview, { backgroundColor: theme.surfaceInset }]}
              />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Remove progress photo"
              onPress={() => void handleRemovePhoto()}
              hitSlop={12}
              style={styles.removePhoto}>
              <ThemedText type="small" themeColor="danger">
                Remove photo
              </ThemedText>
            </Pressable>
          </>
        ) : null}

        {weightMessage ? (
          <ThemedText
            type="small"
            themeColor={weightMessage.startsWith('Saved') ? 'success' : 'warning'}
            style={styles.weightMessage}>
            {weightMessage}
          </ThemedText>
        ) : null}
      </Card>

      <Card style={styles.activityCard}>
        <View style={styles.activityHeader}>
          <MonthNavigator
            label={month.monthYearLabel}
            onPrevious={() => stepMonth(-1)}
            onNext={() => stepMonth(1)}
            isAtCurrentMonth={isAtCurrentMonth}
          />
        </View>

        {!tracking.isLoading && !workoutAssignment && !dietAssignment ? (
          // Weigh-ins above don't depend on a plan; plan activity does.
          <PlanStateCard
            title="No plans assigned yet"
            message="Your coach hasn't assigned a workout or diet plan, so there's no plan activity to show."
          />
        ) : (
          <>
            <ThemedText type="small" themeColor="textSecondary" style={styles.summaryText}>
              Target achieved {completedDays}/{trainingDays.length} training days
              {restDays > 0 ? ` · ${restDays} rest ${restDays === 1 ? 'day' : 'days'}` : ''}
            </ThemedText>

            {/* Only the plan types this client actually has. */}
            <View style={styles.legendRow}>
              {workoutAssignment ? (
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: theme.chartWorkout }]} />
                  <ThemedText type="small" themeColor="textSecondary">Workout</ThemedText>
                </View>
              ) : null}
              {dietAssignment ? (
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: theme.chartDiet }]} />
                  <ThemedText type="small" themeColor="textSecondary">Diet</ThemedText>
                </View>
              ) : null}
              {showsMacros ? (
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, styles.macroDot, { backgroundColor: theme.chartDiet }]} />
                  <ThemedText type="small" themeColor="textSecondary">Calories eaten</ThemedText>
                </View>
              ) : null}
            </View>

            <MonthlyActivityCalendar
              entries={dailyActivity}
              daysInMonth={month.daysInMonth}
              firstWeekday={month.firstWeekday}
              onDayPress={(day) => setOpenDate(`${month.from.slice(0, 8)}${String(day).padStart(2, '0')}`)}
              lastPressableDay={lastPressableDay}
            />
          </>
        )}
      </Card>
      <DayDetailModal date={openDate} onClose={() => setOpenDate(null)} load={loadDay} />
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  removePhoto: {
    alignSelf: 'flex-start',
    paddingVertical: Spacing.one,
  },
  header: { gap: Spacing.two, paddingTop: Spacing.two },
  chartCard: {
    gap: Spacing.three,
  },
  chartHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  weightForm: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  photoPreview: {
    width: '100%',
    height: 140,
    borderRadius: Radii.md,
  },
  weightInput: {
    flex: 1,
  },
  weightMessage: {
    textAlign: 'center',
  },
  activityCard: {
    gap: Spacing.two,
  },
  activityHeader: { alignItems: 'center' },
  summaryText: { marginBottom: Spacing.one },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: Spacing.two,
    marginBottom: Spacing.one,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one + Spacing.half },
  legendDot: { width: 10, height: 10, borderRadius: Radii.pill },
  /** Matches the calendar's inner macro ring. */
  macroDot: { opacity: 0.7 },
});
