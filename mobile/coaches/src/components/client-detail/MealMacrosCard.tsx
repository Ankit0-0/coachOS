import { useFocusEffect } from 'expo-router';
import { useCallback, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { MonthNavigator } from '@/components/client-detail/MonthNavigator';
import { MacroFields } from '@/components/macros/MacroFields';
import { MacroSummary } from '@/components/macros/MacroSummary';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card, InsetPanel, Row } from '@/components/ui/card';
import { InlineNotice } from '@/components/ui/inline-notice';
import { Spacing } from '@/constants/theme';
import type { RefreshHandle } from '@/hooks/use-refresh';
import { useTheme } from '@/hooks/use-theme';
import { ApiError, nutritionApi } from '@/lib/api';
import { describeError } from '@/lib/api-errors';
import { addDays, formatDateKey, shortDateLabel } from '@/lib/dates';
import {
  MACRO_FIELDS,
  MACRO_LIMITS,
  ZERO_MACROS,
  formatAmount,
  macroInputsFrom,
  macroLine,
  macrosFromInputs,
  type MacroInputs,
  type MacroKey,
  type NutritionDay,
  type NutritionDayMeal,
} from '@/lib/macros';

type Loaded = { date: string; day: NutritionDay | null } | { date: string; failed: true };
type Edit = { mealItemId: string; values: MacroInputs; invalid: MacroKey | null };

/** Where an eaten meal's numbers came from. */
function sourceCaption(meal: NutritionDayMeal): string | null {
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

/**
 * One day of a client's meals against the plan's numbers: the same ring the
 * client sees, and a row per meal where the coach can correct what it came to.
 */
export function MealMacrosCard({ clientId, ref }: { clientId: string; ref?: Ref<RefreshHandle> }) {
  const theme = useTheme();
  const today = formatDateKey(new Date());
  const [date, setDate] = useState(today);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Days can be stepped through faster than they load: only the latest may land.
  const latestRequest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latestRequest.current;
    try {
      const day = await nutritionApi.day({ clientId, date });
      if (request === latestRequest.current) setLoaded({ date, day });
    } catch {
      if (request === latestRequest.current) setLoaded({ date, failed: true });
    }
  }, [clientId, date]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  useImperativeHandle(ref, () => ({ reload: load }), [load]);

  const step = (delta: number) => {
    const next = addDays(date, delta);
    if (next > today) return;
    setDate(next);
    setEdit(null);
    setSaveError(null);
  };

  const current = loaded?.date === date ? loaded : null;
  const day = current && !('failed' in current) ? current.day : null;

  const save = async () => {
    if (!edit || !day?.checkInId) return;
    const parsed = macrosFromInputs(edit.values);
    if ('invalid' in parsed) {
      setEdit({ ...edit, invalid: parsed.invalid });
      return;
    }
    setSaveError(null);
    setIsSaving(true);
    try {
      await nutritionApi.setMacros(day.checkInId, edit.mealItemId, parsed.macros);
      setEdit(null);
      await load();
    } catch (error) {
      setSaveError(saveErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  let body: ReactNode;
  if (!current) {
    body = <ActivityIndicator color={theme.textSecondary} />;
  } else if ('failed' in current) {
    body = (
      <ThemedText type="small" themeColor="textSecondary">
        Couldn’t load this day. Pull down to try again.
      </ThemedText>
    );
  } else if (!day) {
    body = (
      <ThemedText type="small" themeColor="textSecondary">
        No diet plan on this day.
      </ThemedText>
    );
  } else if (!day.targets) {
    body = (
      <ThemedText type="small" themeColor="textSecondary">
        This day’s meals have no numbers yet. Add them to the meals in the diet plan.
      </ThemedText>
    );
  } else {
    const targets = day.targets;
    const eaten = day.eaten ?? ZERO_MACROS;
    body = (
      <>
        <MacroSummary
          eaten={eaten}
          planned={targets}
          note="Eaten of what you planned. A ticked meal counts as planned until a photo estimate or your numbers replace it."
        />

        <InsetPanel>
          {day.meals.map((meal) => {
            const editing = edit?.mealItemId === meal.mealItemId ? edit : null;
            const caption = sourceCaption(meal);
            return (
              <Row key={meal.mealItemId} chevron={false}>
                <View style={styles.meal}>
                  <ThemedText type="smallBold" numberOfLines={2}>
                    {meal.label}
                  </ThemedText>
                  <ThemedText type="meta" themeColor="textSecondary">
                    {meal.eaten ? macroLine(meal.eaten) : 'Not ticked'}
                  </ThemedText>
                  {caption ? (
                    <ThemedText type="meta" themeColor="textMuted">
                      {caption}
                    </ThemedText>
                  ) : null}

                  {editing ? (
                    <View style={styles.editor}>
                      <MacroFields
                        values={editing.values}
                        invalid={editing.invalid}
                        mealLabel={meal.label}
                        onChange={(key, text) =>
                          setEdit({ ...editing, values: { ...editing.values, [key]: text }, invalid: null })
                        }
                      />
                      {editing.invalid ? (
                        <ThemedText type="meta" themeColor="danger">
                          {fieldError(editing.invalid)}
                        </ThemedText>
                      ) : null}
                      <View style={styles.actions}>
                        <Button
                          label="Cancel"
                          variant="ghost"
                          size="sm"
                          onPress={() => setEdit(null)}
                          disabled={isSaving}
                        />
                        <Button label="Save" variant="secondary" size="sm" onPress={save} loading={isSaving} />
                      </View>
                    </View>
                  ) : day.checkInId ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Edit the numbers for ${meal.label}`}
                      hitSlop={Spacing.twoHalf}
                      onPress={() => {
                        setSaveError(null);
                        setEdit({
                          mealItemId: meal.mealItemId,
                          values: macroInputsFrom(meal.eaten ?? meal.planned),
                          invalid: null,
                        });
                      }}
                      style={styles.link}>
                      <ThemedText type="small" themeColor="primary">
                        Edit numbers
                      </ThemedText>
                    </Pressable>
                  ) : null}
                </View>
              </Row>
            );
          })}
        </InsetPanel>
        {day.checkInId ? null : (
          <ThemedText type="meta" themeColor="textMuted">
            Nothing logged on this day yet, so there is nothing to correct.
          </ThemedText>
        )}
        <InlineNotice message={saveError} onDismiss={() => setSaveError(null)} />
      </>
    );
  }

  return (
    <Card style={styles.card}>
      <ThemedText type="heading">Meals eaten</ThemedText>
      <MonthNavigator
        label={date === today ? 'Today' : shortDateLabel(date)}
        stepLabel="day"
        onPrevious={() => step(-1)}
        onNext={() => step(1)}
        isAtCurrentMonth={date >= today}
      />
      {body}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.three,
  },
  meal: {
    flex: 1,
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
});
