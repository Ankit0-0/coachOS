import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { addMonths, isDateKey } from '@/lib/dates';
import {
  defaultPeriod,
  periodError,
  periodRangeLabel,
  presetOf,
  type PeriodDraft,
  type PeriodPreset,
} from '@/lib/subscription-period';
import { Select, TextField } from '@coachos/theme';

type Choice = `${PeriodPreset}` | 'open' | 'custom';

const CHOICES: { value: Choice; label: string }[] = [
  { value: '1', label: '1 month' },
  { value: '3', label: '3 months' },
  { value: '6', label: '6 months' },
  { value: '12', label: '12 months' },
  { value: 'open', label: 'Ongoing' },
  { value: 'custom', label: 'Custom dates' },
];

type SubscriptionPeriodPickerProps = {
  value: PeriodDraft;
  onChange: (value: PeriodDraft) => void;
  disabled?: boolean;
};

/**
 * The first subscription period, when inviting or accepting a request.
 * Prefilled (today, three months out), so the common case is untouched. A
 * length runs from the start; "Custom dates" opens both dates for typing.
 */
export function SubscriptionPeriodPicker({ value, onChange, disabled }: SubscriptionPeriodPickerProps) {
  const preset = presetOf(value);
  // Custom stays chosen even when the typed dates happen to match a length.
  const [isCustom, setIsCustom] = useState(preset === null);
  const error = periodError(value);
  const choice: Choice = isCustom || preset === null ? 'custom' : preset === 'open' ? 'open' : `${preset}`;

  const choose = (next: Choice) => {
    setIsCustom(next === 'custom');
    if (next === 'custom') {
      if (value === null) onChange(defaultPeriod());
      return;
    }
    if (next === 'open') return onChange(null);
    const start = value && isDateKey(value.start) ? value.start : defaultPeriod().start;
    onChange({ start, end: addMonths(start, Number(next)) });
  };

  return (
    <View style={styles.block}>
      <Select
        label="Subscription"
        options={CHOICES}
        value={choice}
        onChange={choose}
        disabled={disabled}
        accessibilityLabel="Subscription length"
      />
      {value === null ? (
        <ThemedText type="meta">No end date. Add a period later from the client&apos;s page.</ThemedText>
      ) : choice === 'custom' ? (
        <View style={styles.dates}>
          <View style={styles.date}>
            <ThemedText type="meta">Starts</ThemedText>
            <TextField
              value={value.start}
              onChangeText={(start) => onChange({ start, end: value.end })}
              placeholder="YYYY-MM-DD"
              autoCapitalize="none"
              autoCorrect={false}
              editable={!disabled}
              accessibilityLabel="Subscription start date, YYYY-MM-DD"
            />
          </View>
          <View style={styles.date}>
            <ThemedText type="meta">Ends</ThemedText>
            <TextField
              value={value.end}
              onChangeText={(end) => onChange({ start: value.start, end })}
              placeholder="YYYY-MM-DD"
              autoCapitalize="none"
              autoCorrect={false}
              editable={!disabled}
              invalid={error !== null}
              accessibilityLabel="Subscription end date, YYYY-MM-DD"
            />
          </View>
        </View>
      ) : (
        <ThemedText type="meta">{periodRangeLabel(value)}</ThemedText>
      )}
      {error ? (
        <ThemedText type="small" themeColor="danger" accessibilityLiveRegion="polite">
          {error}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    gap: Spacing.two,
  },
  dates: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  date: {
    flex: 1,
    gap: Spacing.one,
  },
});
