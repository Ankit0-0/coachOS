import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { MACRO_FIELDS, type MacroInputs, type MacroKey } from '@/lib/macros';
import { TextField } from '@coachos/theme';

type MacroFieldsProps = {
  values: MacroInputs;
  onChange: (key: MacroKey, text: string) => void;
  /** The field to mark, after a save it stopped. */
  invalid: MacroKey | null;
  /** Names the meal for screen readers. */
  mealLabel: string;
};

/** kcal on its own line, then protein, carbs, fat and fibre two to a line, which fits 320pt. */
export function MacroFields({ values, onChange, invalid, mealLabel }: MacroFieldsProps) {
  return (
    <View style={styles.grid}>
      {MACRO_FIELDS.map(({ key, label }) => (
        <View key={key} style={[styles.field, key === 'kcal' && styles.wide]}>
          <ThemedText type="meta" themeColor="textSecondary">
            {label}
          </ThemedText>
          <TextField
            value={values[key]}
            onChangeText={(text) => onChange(key, text)}
            keyboardType="decimal-pad"
            invalid={invalid === key}
            placeholder={key === 'fibreG' ? '0' : undefined}
            accessibilityLabel={`${mealLabel}, ${label}`}
          />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  field: {
    flexGrow: 1,
    flexBasis: '40%',
    gap: Spacing.one,
  },
  wide: {
    flexBasis: '100%',
  },
});
