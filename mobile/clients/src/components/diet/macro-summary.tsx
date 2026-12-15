import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { eatenOfPlannedLabel, formatAmount, macroRingValues, macroSummary, type Macros } from '@/lib/macros';
import { MacroRing } from '@coachos/theme';

type MacroSummaryProps = {
  eaten: Macros;
  planned: Macros;
  /** One muted line under the figures. */
  note: string;
};

/** The day's ring, with protein, carbs and fat eaten of planned beneath it. */
export function MacroSummary({ eaten, planned, note }: MacroSummaryProps) {
  const theme = useTheme();
  const rings = macroRingValues(eaten, planned);

  return (
    <View style={styles.macros}>
      <MacroRing
        size={104}
        rings={rings}
        centerValue={formatAmount(eaten.kcal)}
        centerLabel={`of ${formatAmount(planned.kcal)} kcal`}
        accessibilityLabel={macroSummary(eaten, planned)}
      />
      <View style={styles.figures}>
        {rings.map((ring) => (
          <View
            key={ring.key}
            style={styles.figure}
            accessible
            accessibilityLabel={eatenOfPlannedLabel(ring.key, eaten[ring.key], planned[ring.key])}>
            <View style={styles.figureTop}>
              <View style={[styles.figureDot, { backgroundColor: theme[ring.color] }]} />
              <ThemedText type="numeric">{formatAmount(eaten[ring.key])}</ThemedText>
            </View>
            <ThemedText type="meta" themeColor="textSecondary">
              {`/ ${formatAmount(planned[ring.key])} g ${ring.label.toLowerCase()}`}
            </ThemedText>
          </View>
        ))}
      </View>
      <ThemedText type="meta" themeColor="textMuted" style={styles.note}>
        {note}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  macros: {
    alignItems: 'center',
    gap: Spacing.three,
    marginTop: Spacing.two,
  },
  figures: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    columnGap: Spacing.four,
    rowGap: Spacing.twoHalf,
  },
  figure: {
    alignItems: 'center',
  },
  figureTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  figureDot: {
    width: Spacing.two,
    height: Spacing.two,
    borderRadius: Radii.pill,
  },
  note: {
    textAlign: 'center',
  },
});
