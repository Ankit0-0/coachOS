import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { MacroFields } from '@/components/macros/MacroFields';
import { MacroSummary } from '@/components/macros/MacroSummary';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { InsetPanel, Row } from '@/components/ui/card';
import { InlineNotice } from '@/components/ui/inline-notice';
import { Modal } from '@/components/ui/modal';
import { Chip } from '@/components/ui/pill';
import { HitTarget, Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError, nutritionApi, type CheckIn, type ScheduleEntry } from '@/lib/api';
import { describeError } from '@/lib/api-errors';
import { formatDateKey, longDateLabel, weekdayLabel } from '@/lib/dates';
import { buildDaySections, type DayItem, type DaySection } from '@/lib/day-detail';
import { dayMeals, type DayMeal, type DayMeals } from '@/lib/day-meals';
import {
  MACRO_FIELDS,
  MACRO_LIMITS,
  formatAmount,
  macroInputsFrom,
  macroLine,
  macrosFromInputs,
  type MacroInputs,
  type MacroKey,
} from '@/lib/macros';
import { ProgressBar, signedImageSource, type ThemeColor } from '@coachos/theme';

type SymbolName = ComponentProps<typeof SymbolView>['name'];

/** Fetches one date's schedule and check-ins. Must be a stable reference. */
export type DayDetailLoader = (date: string) => Promise<{ schedule: ScheduleEntry[]; checkIns: CheckIn[] }>;

type DayDetailModalProps = {
  /** YYYY-MM-DD; null when closed. */
  date: string | null;
  onClose: () => void;
  load: DayDetailLoader;
};

type Loaded = { sections: DaySection[]; meals: DayMeals | null };
type Result = ({ key: string } & Loaded) | { key: string; failed: true };
type Edit = { values: MacroInputs; invalid: MacroKey | null };

const DONE_ICON: SymbolName = { ios: 'checkmark.circle.fill', android: 'check_circle', web: 'check_circle' };
const PARTIAL_ICON: SymbolName = { ios: 'circle.lefthalf.filled', android: 'timelapse', web: 'timelapse' };
const TODO_ICON: SymbolName = { ios: 'circle', android: 'radio_button_unchecked', web: 'radio_button_unchecked' };

/** The day's sections, and the diet day's meal numbers where it was logged. */
function loadedDay({ schedule, checkIns }: { schedule: ScheduleEntry[]; checkIns: CheckIn[] }): Loaded {
  const diet = schedule.find((entry) => entry.type === 'DIET');
  const dietCheckIn = diet ? checkIns.find((checkIn) => checkIn.assignmentId === diet.assignmentId) : undefined;
  return { sections: buildDaySections(schedule, checkIns), meals: dayMeals(diet, dietCheckIn) };
}

/** Where an eaten meal's numbers came from. */
function sourceCaption(meal: DayMeal): string | null {
  if (meal.source === 'COACH') return 'Your numbers';
  if (meal.source === 'ESTIMATED') return 'Estimated from their photo. Not exact.';
  if (meal.eaten) return 'Counted as planned';
  return null;
}

function fieldError(key: MacroKey): string {
  const field = MACRO_FIELDS.find((candidate) => candidate.key === key);
  return `${field?.label ?? 'Each field'} needs a number from 0 to ${formatAmount(MACRO_LIMITS[key])}.`;
}

/** The statuses that mean something for a correction, named; the rest get the general copy. */
function saveErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 423) return 'Your account is waiting for approval, so you can’t change a client’s numbers yet.';
    if (error.status === 403) return 'This client isn’t on your roster any more, so you can’t change their numbers.';
    if (error.status === 404) return 'That meal is no longer in their plan for this day. Pull down to refresh.';
  }
  return describeError(error);
}

/** A past day from the history calendar: what was scheduled and what got logged. */
export function DayDetailModal({ date, onClose, load }: DayDetailModalProps) {
  const theme = useTheme();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [photo, setPhoto] = useState<{ key: string; url: string } | null>(null);
  const key = `${date}#${attempt}`;
  const isFuture = date !== null && date > formatDateKey(new Date());

  useEffect(() => {
    if (!date || isFuture) return;
    let active = true;
    load(date)
      .then((day) => {
        if (active) setResult({ key, ...loadedDay(day) });
      })
      .catch(() => {
        if (active) setResult({ key, failed: true });
      });
    return () => {
      active = false;
    };
  }, [date, isFuture, key, load]);

  // After a correction: the same day again, without a spinner.
  const reloadDay = async () => {
    if (!date) return;
    try {
      const day = await load(date);
      setResult((current) => (current?.key === key ? { key, ...loadedDay(day) } : current));
    } catch {
      // The correction saved; keep the day that's on screen.
    }
  };

  // Keyed by date, so a slow response for one day never shows under another.
  const current = result?.key === key ? result : null;
  const openPhoto = photo?.key === key ? photo.url : null;
  const title = date ? `${weekdayLabel(date)}, ${longDateLabel(date)}` : '';

  let body;
  if (isFuture) {
    body = (
      <ThemedText type="small" themeColor="textSecondary">
        Not yet — this day hasn&apos;t happened.
      </ThemedText>
    );
  } else if (openPhoto) {
    body = (
      <View style={styles.block}>
        <Image
          source={signedImageSource(openPhoto)}
          cachePolicy="disk"
          style={[styles.fullPhoto, { backgroundColor: theme.surfaceInset }]}
          contentFit="contain"
          accessibilityLabel="Meal photo"
        />
        <Button label="Back to the day" variant="secondary" onPress={() => setPhoto(null)} />
      </View>
    );
  } else if (!current) {
    body = <ActivityIndicator color={theme.textSecondary} />;
  } else if ('failed' in current) {
    body = (
      <View style={styles.block}>
        <ThemedText type="small" themeColor="textSecondary">
          This day didn&apos;t load. Check your connection and try again.
        </ThemedText>
        <Button label="Try again" variant="secondary" onPress={() => setAttempt((count) => count + 1)} />
      </View>
    );
  } else if (current.sections.length === 0) {
    body = (
      <ThemedText type="small" themeColor="textSecondary">
        No plan was assigned on this date.
      </ThemedText>
    );
  } else {
    body = current.sections.map((section) => (
      <DaySectionView
        key={section.type}
        section={section}
        meals={section.type === 'DIET' ? current.meals : null}
        onOpenPhoto={(url) => setPhoto({ key, url })}
        onSaved={reloadDay}
      />
    ));
  }

  return (
    <Modal visible={date !== null} onClose={onClose} title={title}>
      {body}
    </Modal>
  );
}

function DaySectionView({
  section,
  meals,
  onOpenPhoto,
  onSaved,
}: {
  section: DaySection;
  meals: DayMeals | null;
  onOpenPhoto: (url: string) => void;
  onSaved: () => Promise<void>;
}) {
  const isWorkout = section.type === 'WORKOUT';
  const mealById = new Map((meals?.meals ?? []).map((meal) => [meal.mealItemId, meal]));
  return (
    <View style={styles.block}>
      <View style={styles.sectionHeader}>
        <Chip label={isWorkout ? 'Workout' : 'Diet'} tone={isWorkout ? 'green' : 'terracotta'} />
        <ThemedText type="meta" numberOfLines={1} style={styles.planTitle}>
          {section.planTitle}
        </ThemedText>
      </View>
      <ThemedText type="heading">{section.cycleLabel}</ThemedText>

      {section.isRestDay ? (
        <ThemedText type="small" themeColor="textSecondary">
          Rest day. Nothing was scheduled, so there was nothing to log.
        </ThemedText>
      ) : (
        <>
          <ProgressBar
            value={section.percent / 100}
            color={isWorkout ? 'chartWorkout' : 'chartDiet'}
            label={`${section.completed} of ${section.total} ${isWorkout ? 'sets' : 'meals'} done`}
            detail={`${section.percent}%`}
          />
          {meals?.totals ? (
            <MacroSummary
              eaten={meals.totals.eaten}
              planned={meals.totals.planned}
              note="Eaten of what you planned. A ticked meal counts as planned until a photo estimate or your numbers replace it."
            />
          ) : null}
          {section.logged ? null : (
            <ThemedText type="small" themeColor="textSecondary">
              Nothing logged this day.
            </ThemedText>
          )}
          {section.items.length > 0 ? (
            <InsetPanel>
              {section.items.map((item) => {
                const meal = mealById.get(item.id);
                return (
                  <ItemRow key={item.id} item={item} isWorkout={isWorkout} onOpenPhoto={onOpenPhoto}>
                    {meals && meal ? <MealNumbers checkInId={meals.checkInId} meal={meal} onSaved={onSaved} /> : null}
                  </ItemRow>
                );
              })}
            </InsetPanel>
          ) : null}
        </>
      )}

      {section.notes ? (
        <View style={styles.note}>
          <ThemedText type="label" themeColor="textSecondary">
            Note
          </ThemedText>
          <ThemedText type="small">{section.notes}</ThemedText>
        </View>
      ) : null}
    </View>
  );
}

/** What one logged meal came to, and the coach's correction of it. */
function MealNumbers({
  checkInId,
  meal,
  onSaved,
}: {
  checkInId: string;
  meal: DayMeal;
  onSaved: () => Promise<void>;
}) {
  const [edit, setEdit] = useState<Edit | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const caption = sourceCaption(meal);

  const save = async () => {
    if (!edit) return;
    const parsed = macrosFromInputs(edit.values);
    if ('invalid' in parsed) {
      setEdit({ ...edit, invalid: parsed.invalid });
      return;
    }
    setSaveError(null);
    setIsSaving(true);
    try {
      await nutritionApi.setMacros(checkInId, meal.mealItemId, parsed.macros);
      setEdit(null);
      await onSaved();
    } catch (error) {
      setSaveError(saveErrorMessage(error));
    }
    setIsSaving(false);
  };

  return (
    <View style={styles.numbers}>
      {meal.eaten ? (
        <ThemedText type="meta" themeColor="textSecondary">
          {macroLine(meal.eaten)}
        </ThemedText>
      ) : null}
      {caption ? (
        <ThemedText type="meta" themeColor="textMuted">
          {caption}
        </ThemedText>
      ) : null}

      {edit ? (
        <View style={styles.editor}>
          <MacroFields
            values={edit.values}
            invalid={edit.invalid}
            mealLabel={meal.label}
            onChange={(field, text) => setEdit({ values: { ...edit.values, [field]: text }, invalid: null })}
          />
          {edit.invalid ? (
            <ThemedText type="meta" themeColor="danger">
              {fieldError(edit.invalid)}
            </ThemedText>
          ) : null}
          <View style={styles.actions}>
            <Button label="Cancel" variant="ghost" size="sm" onPress={() => setEdit(null)} disabled={isSaving} />
            <Button label="Save" variant="secondary" size="sm" onPress={save} loading={isSaving} />
          </View>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Edit the numbers for ${meal.label}`}
          hitSlop={Spacing.twoHalf}
          onPress={() => {
            setSaveError(null);
            setEdit({ values: macroInputsFrom(meal.eaten ?? meal.planned), invalid: null });
          }}
          style={styles.link}>
          <ThemedText type="small" themeColor="primary">
            Edit numbers
          </ThemedText>
        </Pressable>
      )}
      <InlineNotice message={saveError} onDismiss={() => setSaveError(null)} />
    </View>
  );
}

function ItemRow({
  item,
  isWorkout,
  onOpenPhoto,
  children,
}: {
  item: DayItem;
  isWorkout: boolean;
  onOpenPhoto: (url: string) => void;
  children?: ReactNode;
}) {
  const theme = useTheme();
  const status = item.done >= item.total ? 'done' : item.done > 0 ? 'partial' : 'todo';
  const color: ThemeColor = status === 'done' ? 'success' : status === 'partial' ? 'partial' : 'textMuted';
  const icon = status === 'done' ? DONE_ICON : status === 'partial' ? PARTIAL_ICON : TODO_ICON;
  const progress = isWorkout
    ? `${item.done} of ${item.total} ${item.total === 1 ? 'set' : 'sets'} done`
    : item.done > 0
      ? 'Done'
      : 'Not done';
  const photoUrl = item.photoUrl;

  return (
    <Row chevron={false}>
      <SymbolView name={icon} size={20} tintColor={theme[color]} />
      <View style={styles.itemText}>
        <ThemedText type="smallBold">{item.name}</ThemedText>
        <ThemedText type="meta">{[item.detail, progress].filter(Boolean).join(' · ')}</ThemedText>
        {item.lifted.length > 0 ? <ThemedText type="small">{item.lifted.join(' · ')}</ThemedText> : null}
        {item.comments.map((comment) => (
          <ThemedText key={comment} type="small" themeColor="textSecondary">
            “{comment}”
          </ThemedText>
        ))}
        {children}
      </View>
      {photoUrl ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open the photo of ${item.name}`}
          onPress={() => onOpenPhoto(photoUrl)}>
          <Image
            source={signedImageSource(photoUrl)}
            cachePolicy="disk"
            contentFit="cover"
            style={[styles.thumb, { backgroundColor: theme.surfaceInset }]}
          />
        </Pressable>
      ) : null}
    </Row>
  );
}

const styles = StyleSheet.create({
  block: {
    gap: Spacing.twoHalf,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  planTitle: {
    flex: 1,
  },
  itemText: {
    flex: 1,
    gap: Spacing.half,
  },
  numbers: {
    gap: Spacing.half,
  },
  editor: {
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.two,
  },
  link: {
    alignSelf: 'flex-start',
    paddingVertical: Spacing.one,
  },
  thumb: {
    width: HitTarget,
    height: HitTarget,
    borderRadius: Radii.sm,
  },
  fullPhoto: {
    width: '100%',
    aspectRatio: 3 / 4,
    borderRadius: Radii.md,
  },
  note: {
    gap: Spacing.one,
  },
});
