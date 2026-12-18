import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { PlanPickerModal } from '@/components/client-detail/PlanPickerModal';
import { MonthNavigator } from '@/components/client-detail/MonthNavigator';
import { SubscriptionSection } from '@/components/client-detail/SubscriptionSection';
import { DayDetailModal, type DayDetailLoader } from '@/components/client-detail/DayDetailModal';
import { MonthlyActivityCalendar, type DailyActivity } from '@/components/client-detail/MonthlyActivityCalendar';
import { WeightChart } from '@/components/client-detail/WeightChart';
import { WeightRangeSelector } from '@/components/client-detail/WeightRangeSelector';
import { DetailHeader } from '@/components/detail-header';
import { ScreenScaffold } from '@/components/screen-scaffold';
import { ThemedText } from '@/components/themed-text';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card, InsetPanel, Row } from '@/components/ui/card';
import { CALL_ICON, GALLERY_ICON, IconButton, MESSAGE_ICON } from '@/components/ui/icon-button';
import { InlineNotice } from '@/components/ui/inline-notice';
import { Chip } from '@/components/ui/pill';
import { Section } from '@/components/ui/section';
import { Radii, Spacing } from '@/constants/theme';
import { useRefresh } from '@/hooks/use-refresh';
import { useDesktopLayout, useTheme } from '@/hooks/use-theme';
import {
  assignmentApi,
  coachClientApi,
  subscriptionApi,
  type CheckIn,
  type ClientProfile,
  type PlanAssignment,
  type PlanType,
  type ScheduleEntry,
  type Subscription,
  type WeightEntry,
} from '@/lib/api';
import { buildTelUrl, startCall } from '@/lib/call';
import { confirmDestructive } from '@/lib/confirm';
import { dayOfMonth, formatDateKey, longDateLabel, monthRange, shiftMonth, type CalendarMonth } from '@/lib/dates';
import { attentionLabels } from '@/lib/roster';
import { planStats, planSummary } from '@/lib/plan-format';
import { DEFAULT_WEIGHT_RANGE, weightRangeDates, type WeightRangeKey } from '@/lib/weight-range';
import { buildWhatsAppUrl, openWhatsApp } from '@/lib/whatsapp';

type ClientDetailScreenProps = {
  clientId: string;
  name: string;
  email: string;
};

/** One month of the activity calendar. */
type MonthData = { checkIns: CheckIn[]; schedule: ScheduleEntry[] };
type ChartSelection = { range: WeightRangeKey; month: CalendarMonth };

/** "2026-09": the cache key of a calendar month. */
function monthKey(month: CalendarMonth): string {
  return `${month.year}-${String(month.month + 1).padStart(2, '0')}`;
}

/** "quarter|2026-09": the chart's cache key. */
function chartKey(selection: ChartSelection): string {
  return `${selection.range}|${monthKey(selection.month)}`;
}

/**
 * Only ids the backend says were scheduled that day count. A plan edited since
 * may no longer hold an id an old check-in has; those are ignored rather than
 * counted against a total they are not part of.
 */
function countScheduled(checkIn: CheckIn | undefined, ids: string[]): number {
  if (!checkIn) return 0;
  const scheduled = new Set(ids);
  return checkIn.completedItemIds.filter((id) => scheduled.has(id)).length;
}

export function ClientDetailScreen({ clientId, name, email }: ClientDetailScreenProps) {
  const theme = useTheme();
  const isDesktop = useDesktopLayout();
  const [assignments, setAssignments] = useState<PlanAssignment[]>([]);
  const [profile, setProfile] = useState<ClientProfile | null>(null);
  /** Null until the first load. */
  const [subscriptions, setSubscriptions] = useState<Subscription[] | null>(null);
  /** The month on screen, once it has loaded. */
  const [monthData, setMonthData] = useState<({ key: string } & MonthData) | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  /** Which plan type the assign sheet is open for; null when it's closed. */
  const [pickerType, setPickerType] = useState<PlanType | null>(null);
  /** A small notice under the header, since Alert is a no-op on React Native Web. */
  const [contactError, setContactError] = useState<string | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  /** The assignment being copied for this client, so its button can show progress. */
  const [customizingId, setCustomizingId] = useState<string | null>(null);
  const [isRemoving, setIsRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const dismissContactError = useCallback(() => setContactError(null), []);
  const [chartRange, setChartRange] = useState<WeightRangeKey>(DEFAULT_WEIGHT_RANGE);
  /** Weigh-ins in the chart's selected range. */
  const [chartWeights, setChartWeights] = useState<WeightEntry[]>([]);

  const now = new Date();
  const [viewedMonth, setViewedMonth] = useState<CalendarMonth>({ year: now.getFullYear(), month: now.getMonth() });
  /** The chart's month under "By month", paged apart from the activity calendar. */
  const [chartMonth, setChartMonth] = useState<CalendarMonth>({ year: now.getFullYear(), month: now.getMonth() });

  // Months and chart ranges already fetched, so paging back to one makes no request.
  const monthCache = useRef(new Map<string, MonthData>());
  const chartCache = useRef(new Map<string, WeightEntry[]>());
  // Paging can outrun the network: only the latest request may land.
  const latestMonthRequest = useRef(0);
  const latestChartRequest = useRef(0);
  // What the focus refresh reloads, kept out of its closure so paging doesn't re-run it.
  const visibleMonth = useRef(viewedMonth);
  const chartSelection = useRef<ChartSelection>({ range: chartRange, month: chartMonth });

  const month = monthRange(viewedMonth.year, viewedMonth.month);
  const chartMonthLabel = monthRange(chartMonth.year, chartMonth.month).monthYearLabel;
  const isChartAtCurrentMonth = chartMonth.year === now.getFullYear() && chartMonth.month === now.getMonth();
  const today = formatDateKey(now);
  // Past days and today open; the future has nothing to show.
  const lastPressableDay = month.to <= today ? month.daysInMonth : month.from > today ? 0 : dayOfMonth(today);
  /** The calendar day open in the detail modal. */
  const [openDate, setOpenDate] = useState<string | null>(null);
  // Just the one date, not the month again.
  const loadDay = useCallback<DayDetailLoader>(
    async (date) => {
      const [schedule, checkIns] = await Promise.all([
        coachClientApi.listSchedule(clientId, { from: date, to: date }),
        coachClientApi.listCheckIns(clientId, { from: date, to: date }),
      ]);
      return { schedule, checkIns };
    },
    [clientId],
  );
  const isAtCurrentMonth = viewedMonth.year === now.getFullYear() && viewedMonth.month === now.getMonth();

  // Each keeps what's on screen if it fails; the screen renders its empty states.
  const loadProfile = async () => {
    try {
      setProfile(await coachClientApi.getProfile(clientId));
    } catch {
      // Keep the profile that's on screen.
    }
  };
  const loadAssignments = async () => {
    try {
      setAssignments(await assignmentApi.listForClient(clientId));
    } catch {
      // Keep the plans that are on screen.
    }
  };
  const loadSubscriptions = async () => {
    try {
      setSubscriptions(await subscriptionApi.list(clientId));
    } catch {
      // Keep the periods that are on screen.
    }
  };

  /** Profile (with the attention line), plans and subscription. */
  const loadOverview = async () => {
    await Promise.all([loadProfile(), loadAssignments(), loadSubscriptions()]);
    setIsLoading(false);
  };

  /** A month's check-ins and schedule, from the cache unless `force`. */
  const loadMonth = async (target: CalendarMonth, force: boolean) => {
    const key = monthKey(target);
    const request = ++latestMonthRequest.current;
    const cached = force ? undefined : monthCache.current.get(key);
    if (cached) {
      setMonthData({ key, ...cached });
      return;
    }
    const range = monthRange(target.year, target.month);
    try {
      // Every check-in in the month, across all assignments — not just the
      // active ones, so switching a client's plan doesn't erase their history.
      const [checkIns, schedule] = await Promise.all([
        coachClientApi.listCheckIns(clientId, { from: range.from, to: range.to }),
        coachClientApi.listSchedule(clientId, { from: range.from, to: range.to }),
      ]);
      monthCache.current.set(key, { checkIns, schedule });
      if (request === latestMonthRequest.current) setMonthData({ key, checkIns, schedule });
    } catch {
      // Keep the month that's on screen.
    }
  };

  /** The chart's weigh-ins, from the cache unless `force`. */
  const loadChart = async (selection: ChartSelection, force: boolean) => {
    const key = chartKey(selection);
    const request = ++latestChartRequest.current;
    const cached = force ? undefined : chartCache.current.get(key);
    if (cached) {
      setChartWeights(cached);
      return;
    }
    const range = weightRangeDates(selection.range, selection.month);
    try {
      const rows = await coachClientApi.listWeights(clientId, range);
      chartCache.current.set(key, rows);
      if (request === latestChartRequest.current) setChartWeights(rows);
    } catch {
      // Keep the chart that's on screen.
    }
  };

  // First open loads everything; coming back refreshes the overview and the
  // visible month in the background, and the chart from its cache.
  useFocusEffect(() => {
    void loadOverview();
    void loadMonth(visibleMonth.current, true);
    void loadChart(chartSelection.current, false);
  });

  // Pull to refresh starts over.
  const refreshAll = () => {
    monthCache.current.clear();
    chartCache.current.clear();
    return Promise.all([
      loadOverview(),
      loadMonth(visibleMonth.current, true),
      loadChart(chartSelection.current, true),
    ]);
  };
  const { isRefreshing, refresh } = useRefresh(refreshAll);

  /** A plan change moves the schedule of every month, and maybe the attention line. */
  const reloadAfterPlanChange = async () => {
    monthCache.current.clear();
    await Promise.all([loadAssignments(), loadProfile(), loadMonth(visibleMonth.current, true)]);
  };

  const stepMonth = (delta: number) => {
    const next = shiftMonth(viewedMonth, delta);
    setViewedMonth(next);
    visibleMonth.current = next;
    void loadMonth(next, false);
  };
  const selectChart = (selection: ChartSelection) => {
    setChartRange(selection.range);
    setChartMonth(selection.month);
    chartSelection.current = selection;
    void loadChart(selection, false);
  };
  const stepChartMonth = (delta: number) => selectChart({ range: chartRange, month: shiftMonth(chartMonth, delta) });

  const chartDates = weightRangeDates(chartRange, chartMonth);
  const latestChartEntry = chartWeights.length > 0 ? chartWeights[chartWeights.length - 1] : undefined;

  const activeWorkout = assignments.find((a) => a.status === 'ACTIVE' && a.plan.type === 'WORKOUT');
  const activeDiet = assignments.find((a) => a.status === 'ACTIVE' && a.plan.type === 'DIET');
  // Fall back to the most recent past assignment so the card can still show
  // what they were last on (with its COMPLETED/PAUSED status).
  // A plan the coach removed leaves the card empty rather than showing it again.
  const latestOf = (type: PlanType) => {
    const mostRecent = assignments.find((a) => a.plan.type === type);
    return mostRecent?.status === 'CANCELLED' ? undefined : mostRecent;
  };
  const latestWorkout = activeWorkout ?? latestOf('WORKOUT');
  const latestDiet = activeDiet ?? latestOf('DIET');

  /** What the roster's red dot stood for; empty when all is well. */
  const attention = profile ? attentionLabels(profile.attention ?? [], profile.subscriptionStatus ?? null) : [];

  const shownMonth = monthData?.key === monthKey(viewedMonth) ? monthData : null;
  const checkIns = shownMonth?.checkIns ?? [];
  const schedule = shownMonth?.schedule ?? [];

  // A check-in belongs to the plan that was assigned at the time, which may no
  // longer be the active one — so score each against its own plan.
  const planByAssignmentId = new Map(assignments.map((assignment) => [assignment.id, assignment.plan]));
  const checkInsOfType = (type: PlanType) =>
    checkIns.filter((checkIn) => planByAssignmentId.get(checkIn.assignmentId)?.type === type);
  const workoutCheckIns = checkInsOfType('WORKOUT');
  const dietCheckIns = checkInsOfType('DIET');

  // A rotating plan has a different item count — and rest days — per date, so
  // each day's denominator comes from the schedule rather than from the plan.
  const scheduleByDate = new Map<
    string,
    { workoutTotal: number; dietTotal: number; isRestDay: boolean; workoutIds: string[]; dietIds: string[] }
  >();
  for (const entry of schedule) {
    const row = scheduleByDate.get(entry.date) ?? {
      workoutTotal: 0,
      dietTotal: 0,
      isRestDay: false,
      workoutIds: [] as string[],
      dietIds: [] as string[],
    };
    if (entry.type === 'WORKOUT') {
      row.workoutTotal = entry.itemCount;
      row.isRestDay = entry.isRestDay;
      row.workoutIds = entry.itemIds;
    } else {
      row.dietTotal = entry.itemCount;
      row.dietIds = entry.itemIds;
    }
    scheduleByDate.set(entry.date, row);
  }

  const dailyActivity: DailyActivity[] = Array.from({ length: month.daysInMonth }, (_, index) => index + 1).map(
    (day) => {
      const dateKey = `${month.from.slice(0, 8)}${String(day).padStart(2, '0')}`;
      const scheduled = scheduleByDate.get(dateKey);
      const workoutCheckIn = workoutCheckIns.find((checkIn) => dayOfMonth(checkIn.date) === day);
      const dietCheckIn = dietCheckIns.find((checkIn) => dayOfMonth(checkIn.date) === day);
      return {
        date: day,
        workoutCompleted: countScheduled(workoutCheckIn, scheduled?.workoutIds ?? []),
        workoutTotal: scheduled?.workoutTotal ?? 0,
        dietCompleted: countScheduled(dietCheckIn, scheduled?.dietIds ?? []),
        dietTotal: scheduled?.dietTotal ?? 0,
        isRestDay: scheduled?.isRestDay ?? false,
      };
    },
  );
  // Rest days are not misses, so they are out of both sides of the ratio.
  const trainingDays = dailyActivity.filter((entry) => !entry.isRestDay);
  const completedDays = trainingDays.filter(
    (entry) => entry.workoutCompleted > 0 || entry.dietCompleted > 0,
  ).length;

  const openGallery = () => router.push({ pathname: '/client-photos', params: { clientId, name } });
  const openProfile = () => router.push({ pathname: '/client-profile', params: { clientId, name } });

  // Call and WhatsApp share the one number, so they show and hide together.
  const canContact = buildTelUrl(profile?.phone) !== null && buildWhatsAppUrl(profile?.phone) !== null;

  const handleCall = async () => {
    setContactError(null);
    const result = await startCall(profile?.phone);
    if (result.status === 'error') setContactError(result.message);
  };

  // Nothing prefilled: this opens a conversation, it doesn't send a message.
  const handleWhatsApp = async () => {
    setContactError(null);
    const result = await openWhatsApp(profile?.phone);
    if (result.status === 'error') setContactError(result.message);
  };

  const handleRemovePlan = async (label: string, assignment: PlanAssignment) => {
    const kind = label.toLowerCase();
    const confirmed = await confirmDestructive({
      title: `Remove ${kind} plan?`,
      message: `${name} will have no ${kind} plan until you assign a new one. Their past check-ins stay.`,
      confirmLabel: 'Remove',
    });
    if (!confirmed) return;

    setPlanError(null);
    try {
      await assignmentApi.cancel(assignment.id);
      await reloadAfterPlanChange();
    } catch (error) {
      setPlanError(error instanceof Error ? error.message : 'Could not remove the plan. Please try again.');
    }
  };

  // In this tab's own stack, so saving the plan comes back here.
  const openPlanEditor = (planId: string) => router.push({ pathname: '/edit-plan', params: { planId } });

  // Gives the client their own copy, then opens it: editing it changes nothing for anyone else.
  const handleCustomize = async (assignment: PlanAssignment) => {
    setPlanError(null);
    setCustomizingId(assignment.id);
    try {
      const updated = await assignmentApi.customize(assignment.id);
      await reloadAfterPlanChange();
      openPlanEditor(updated.planId);
    } catch (error) {
      setPlanError(error instanceof Error ? error.message : 'Could not copy the plan. Please try again.');
    }
    setCustomizingId(null);
  };

  const handleRemoveClient = async () => {
    const confirmed = await confirmDestructive({
      title: `Remove ${name}?`,
      message: `${name} leaves your roster and their plans and subscription end. Their account and history stay, and you can invite them again later.`,
      confirmLabel: 'Remove',
    });
    if (!confirmed) return;

    setRemoveError(null);
    setIsRemoving(true);
    try {
      await coachClientApi.end(clientId);
      router.back();
    } catch (error) {
      setRemoveError(error instanceof Error ? error.message : 'Could not remove this client. Please try again.');
      setIsRemoving(false);
    }
  };

  const renderPlanCard = (label: string, type: PlanType, assignment: PlanAssignment | undefined) => {
    const stats = assignment ? planStats(assignment.plan) : null;
    const isActive = assignment?.status === 'ACTIVE';
    const isCustom = assignment?.plan.customForClientId === clientId;

    return (
      <View style={[styles.planRow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <View style={styles.planTitleRow}>
          <Chip label={label} tone={type === 'DIET' ? 'terracotta' : 'green'} />
          {assignment && stats ? (
            <View style={styles.planChips}>
              {isCustom ? <Chip label="Custom" tone="neutral" /> : null}
              <Chip
                label={assignment.status === 'ACTIVE' ? 'Active' : assignment.status.toLowerCase()}
                tone={assignment.status === 'ACTIVE' ? 'success' : 'neutral'}
              />
            </View>
          ) : null}
        </View>

        {assignment && stats ? (
          <View style={styles.planBody}>
            <ThemedText type="smallBold">{assignment.plan.title}</ThemedText>
            {planSummary(assignment.plan) ? (
              <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>
                {planSummary(assignment.plan)}
              </ThemedText>
            ) : null}
            <ThemedText type="meta">
              {[stats.primary, stats.secondary].filter(Boolean).join(' · ')}
            </ThemedText>
          </View>
        ) : (
          <ThemedText type="small" themeColor="textSecondary">
            No {label.toLowerCase()} plan assigned yet.
          </ThemedText>
        )}

        {isActive && isCustom ? (
          <ThemedText type="meta">Made for {name}. Changes here reach no one else.</ThemedText>
        ) : null}

        <View style={styles.planActions}>
          <Button
            label={isActive ? 'Change plan' : 'Assign plan'}
            variant={isActive ? 'secondary' : 'primary'}
            size="sm"
            onPress={() => setPickerType(type)}
          />
          {isActive && assignment ? (
            isCustom ? (
              <Button
                label="Edit plan"
                variant="secondary"
                size="sm"
                accessibilityLabel={`Edit ${name}'s ${label.toLowerCase()} plan`}
                onPress={() => openPlanEditor(assignment.planId)}
              />
            ) : (
              <Button
                label="Customise"
                variant="secondary"
                size="sm"
                accessibilityLabel={`Customise this ${label.toLowerCase()} plan for ${name}`}
                loading={customizingId === assignment.id}
                disabled={customizingId !== null}
                onPress={() => void handleCustomize(assignment)}
              />
            )
          ) : null}
          {isActive && assignment ? (
            <Button
              label="Remove"
              variant="ghost"
              size="sm"
              accessibilityLabel={`Remove ${label.toLowerCase()} plan`}
              onPress={() => void handleRemovePlan(label, assignment)}
            />
          ) : null}
        </View>
      </View>
    );
  };

  const profileRow = (
    <Row onPress={openProfile} accessibilityLabel="Profile and goals">
      <ThemedText type="heading" style={styles.rowLabel}>
        Profile and goals
      </ThemedText>
    </Row>
  );

  const plansSection = (
    <Section title="Current plans">
      {planError ? (
        <ThemedText type="small" themeColor="danger">
          {planError}
        </ThemedText>
      ) : null}
      <Card style={styles.plansCard}>
        <InsetPanel>
          {renderPlanCard('Workout', 'WORKOUT', latestWorkout)}
          {renderPlanCard('Diet', 'DIET', latestDiet)}
        </InsetPanel>
      </Card>

      <PlanPickerModal
        type={pickerType}
        clientId={clientId}
        currentPlanId={(pickerType === 'DIET' ? activeDiet : activeWorkout)?.planId ?? null}
        onClose={() => setPickerType(null)}
        onAssigned={reloadAfterPlanChange}
      />

    </Section>
  );

  const progressSection = (
    <Section title="Progress">
      <Card>
        <View style={styles.cardHeader}>
          <ThemedText type="heading">Weight trend</ThemedText>
          {latestChartEntry ? (
            <View style={styles.latestWeight}>
              <ThemedText type="numeric">{latestChartEntry.weightKg}</ThemedText>
              <ThemedText type="meta">kg</ThemedText>
            </View>
          ) : (
            <ThemedText type="meta">No data yet</ThemedText>
          )}
        </View>
        <View style={styles.chartBody}>
          <WeightRangeSelector value={chartRange} onChange={(range) => selectChart({ range, month: chartMonth })} />
          {chartRange === 'month-by-month' ? (
            <MonthNavigator
              label={chartMonthLabel}
              onPrevious={() => stepChartMonth(-1)}
              onNext={() => stepChartMonth(1)}
              isAtCurrentMonth={isChartAtCurrentMonth}
            />
          ) : null}
          <WeightChart entries={chartWeights} from={chartDates.from} to={chartDates.to} />
        </View>
      </Card>

      <Card style={styles.monthCard}>
        <MonthNavigator
          label={month.monthYearLabel}
          onPrevious={() => stepMonth(-1)}
          onNext={() => stepMonth(1)}
          isAtCurrentMonth={isAtCurrentMonth}
        />
        <ThemedText type="meta">
          {completedDays} of {trainingDays.length} training days logged
        </ThemedText>
        <View style={styles.legendRow}>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: theme.chartWorkout }]} />
            <ThemedText type="meta" themeColor="textSecondary">
              Workout
            </ThemedText>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: theme.chartDiet }]} />
            <ThemedText type="meta" themeColor="textSecondary">
              Diet
            </ThemedText>
          </View>
        </View>
        <MonthlyActivityCalendar
          entries={dailyActivity}
          daysInMonth={month.daysInMonth}
          firstWeekday={month.firstWeekday}
          onDayPress={(day) => setOpenDate(`${month.from.slice(0, 8)}${String(day).padStart(2, '0')}`)}
          lastPressableDay={lastPressableDay}
        />
      </Card>
      <DayDetailModal date={openDate} onClose={() => setOpenDate(null)} load={loadDay} />
    </Section>
  );

  const subscriptionSection = (
    <SubscriptionSection
      clientId={clientId}
      clientName={name}
      subscriptions={subscriptions}
      reload={loadSubscriptions}
      onChange={() => void loadProfile()}>
      <View style={[styles.removeBlock, { borderTopColor: theme.border }]}>
        <Button
          label="Remove client"
          variant="danger"
          size="sm"
          loading={isRemoving}
          onPress={() => void handleRemoveClient()}
        />
        {removeError ? (
          <ThemedText type="small" themeColor="danger">
            {removeError}
          </ThemedText>
        ) : null}
      </View>
    </SubscriptionSection>
  );

  return (
    <ScreenScaffold includeBottomTabInset refreshing={isRefreshing} onRefresh={refresh} wide>
      <DetailHeader
        title={name}
        subtitle={email}
        actions={
          <>
            {canContact ? (
              <>
                <IconButton icon={CALL_ICON} label={`Call ${name}`} onPress={() => void handleCall()} />
                <IconButton
                  icon={MESSAGE_ICON}
                  label={`Message ${name} on WhatsApp`}
                  onPress={() => void handleWhatsApp()}
                />
              </>
            ) : null}
            <IconButton icon={GALLERY_ICON} label={`Photos of ${name}`} onPress={openGallery} />
          </>
        }
      />
      <InlineNotice message={contactError} onDismiss={dismissContactError} />

      {isLoading ? (
        <ActivityIndicator color={theme.textSecondary} />
      ) : (
        <>
          <View style={styles.identity}>
            <Avatar name={name} size="md" imageUrl={profile?.avatarUrl ?? null} tone="warm" />
            <View style={styles.identityCopy}>
              <Chip label="Client" tone="terracotta" />
              {profile?.goals ? (
                <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>
                  {profile.goals}
                </ThemedText>
              ) : null}
              <ThemedText type="meta">
                {profile?.onboardedAt ? `Client since ${longDateLabel(profile.onboardedAt)}` : 'Start date unknown'}
              </ThemedText>
              {/* Hidden, not disabled, without a usable number — this line says why instead. */}
              {canContact ? null : <ThemedText type="meta">Hasn’t added a phone number yet</ThemedText>}
            </View>
          </View>

          {attention.length > 0 ? (
            <View
              accessibilityLabel={`Needs attention: ${attention.join(', ')}`}
              style={[styles.attention, { backgroundColor: theme.dangerSoft }]}>
              <View style={[styles.attentionDot, { backgroundColor: theme.danger }]} />
              <ThemedText type="smallBold" themeColor="danger" style={styles.attentionText}>
                {attention.join(' · ')}
              </ThemedText>
            </View>
          ) : null}

          {isDesktop ? (
            // Who they are, what they are on and what they pay, beside how they are doing.
            <View style={styles.columns}>
              <View style={styles.column}>
                {profileRow}
                {plansSection}
                {subscriptionSection}
              </View>
              <View style={styles.column}>{progressSection}</View>
            </View>
          ) : (
            <>
              {profileRow}
              {plansSection}
              {progressSection}
              {subscriptionSection}
            </>
          )}
        </>
      )}
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  columns: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.threeHalf,
  },
  // The screen's own gap between sections.
  column: {
    flex: 1,
    gap: Spacing.threeHalf,
  },
  rowLabel: {
    flex: 1,
  },
  removeBlock: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.three,
    gap: Spacing.two,
    alignItems: 'flex-start',
  },
  planActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.two,
  },
  planChips: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  plansCard: {
    padding: Spacing.twoHalf,
  },
  planRow: {
    borderRadius: Radii.md,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.twoHalf,
  },
  monthCard: {
    gap: Spacing.twoHalf,
  },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  identityCopy: {
    flex: 1,
    gap: Spacing.one,
    alignItems: 'flex-start',
  },
  attention: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderRadius: Radii.md,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.twoHalf,
  },
  attentionDot: {
    width: Spacing.two,
    height: Spacing.two,
    borderRadius: Radii.pill,
  },
  attentionText: {
    flex: 1,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.two,
  },
  planBody: {
    gap: Spacing.one,
  },
  planTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  chartBody: {
    gap: Spacing.three,
    paddingTop: Spacing.three,
  },
  latestWeight: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Spacing.half,
  },
  legendRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.three,
    paddingBottom: Spacing.one,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: Radii.pill,
  },
});
