import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { HitTarget, Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatDateKey, monthRange } from '@/lib/dates';
import { dayDots } from '@/lib/sessions';

type ScheduleMonthGridProps = {
  year: number;
  /** 0-based, as `Date` counts. */
  month: number;
  /** Sessions on each local date, by YYYY-MM-DD. */
  counts: Record<string, number>;
  /** Days with an intro call request: a second dot, in the clients' colour. */
  callDays?: Set<string>;
  today: string;
  selected: string | null;
  onSelect: (dateKey: string) => void;
};

const WEEK_HEADER = [
  { key: 'sun', label: 'S' },
  { key: 'mon', label: 'M' },
  { key: 'tue', label: 'T' },
  { key: 'wed', label: 'W' },
  { key: 'thu', label: 'T' },
  { key: 'fri', label: 'F' },
  { key: 'sat', label: 'S' },
];
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const DAY_CIRCLE = Spacing.five;
const DOT = Spacing.one + Spacing.half;

/** A month of days, each with a dot per session and one for calls asked for; tapping one selects it. */
export function ScheduleMonthGrid({ year, month, counts, callDays, today, selected, onSelect }: ScheduleMonthGridProps) {
  const theme = useTheme();
  const range = monthRange(year, month);

  return (
    <View>
      <View style={styles.weekRow}>
        {WEEK_HEADER.map((day) => (
          <View key={day.key} style={styles.cell}>
            <ThemedText type="meta" themeColor="textMuted">
              {day.label}
            </ThemedText>
          </View>
        ))}
      </View>

      <View style={styles.grid}>
        {/* Blanks so the 1st lands under its real weekday. */}
        {Array.from({ length: range.firstWeekday }, (_, index) => (
          <View key={`lead-${index}`} style={styles.cell} />
        ))}

        {Array.from({ length: range.daysInMonth }, (_, index) => index + 1).map((dayNumber) => {
          const date = new Date(year, month, dayNumber);
          const dateKey = formatDateKey(date);
          const count = counts[dateKey] ?? 0;
          const { dots, more } = dayDots(count);
          const isSelected = dateKey === selected;
          const isToday = dateKey === today;
          const hasCall = callDays ? callDays.has(dateKey) : false;
          const label = `${WEEKDAY_NAMES[date.getDay()]} ${dayNumber} ${range.label}${isToday ? ', today' : ''}: ${
            count === 0 ? 'nothing booked' : `${count} ${count === 1 ? 'session' : 'sessions'}`
          }${hasCall ? ', call requested' : ''}`;

          return (
            <Pressable
              key={dateKey}
              accessibilityRole="button"
              accessibilityLabel={label}
              aria-selected={isSelected}
              onPress={() => onSelect(dateKey)}
              style={({ pressed }) => [styles.cell, styles.day, pressed && styles.pressed]}>
              <View
                style={[
                  styles.circle,
                  // Unringed days take the card's colour, so the ring never shifts the number.
                  { borderColor: isToday || isSelected ? theme.primary : theme.surface },
                  isSelected && { backgroundColor: theme.primary },
                ]}>
                <ThemedText type="smallBold" themeColor={isSelected ? 'onPrimary' : 'textPrimary'}>
                  {dayNumber}
                </ThemedText>
              </View>
              <View style={styles.dots}>
                {Array.from({ length: dots }, (_, dot) => (
                  <View key={dot} style={[styles.dot, { backgroundColor: theme.chartWorkout }]} />
                ))}
                {more > 0 ? (
                  <ThemedText type="chip" themeColor="textMuted">
                    +{more}
                  </ThemedText>
                ) : null}
                {hasCall ? <View style={[styles.dot, { backgroundColor: theme.accentClient }]} /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  weekRow: {
    flexDirection: 'row',
    marginBottom: Spacing.two,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    // Seven 14.28% cells fill a row exactly, so packing left keeps a short last row under its weekdays.
    justifyContent: 'flex-start',
    rowGap: Spacing.one,
  },
  cell: {
    width: '14.28%',
    alignItems: 'center',
  },
  day: {
    minHeight: HitTarget + Spacing.twoHalf,
    paddingTop: Spacing.half,
    gap: Spacing.half,
  },
  pressed: {
    opacity: 0.6,
  },
  circle: {
    width: DAY_CIRCLE,
    height: DAY_CIRCLE,
    borderRadius: Radii.pill,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dots: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.half,
    minHeight: Spacing.twoHalf,
  },
  dot: {
    width: DOT,
    height: DOT,
    borderRadius: Radii.pill,
  },
});
