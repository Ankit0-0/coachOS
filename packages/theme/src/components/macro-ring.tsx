import { StyleSheet, View } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';

import { useTheme } from '../provider';
import type { ThemeColor } from '../themes';
import { ThemedText } from './text';

export type MacroRingProps = {
  /** 0–1 each; over 1 is allowed and renders as a full ring, never a warning. */
  rings: { value: number; color: ThemeColor; label: string }[];
  size?: number;
  /** Shown in the middle: "1,840" over "kcal". */
  centerValue?: string;
  centerLabel?: string;
  /** One summary for the whole ring; defaults to each ring's label and percent. */
  accessibilityLabel?: string;
};

const STROKE = 2.5;
const RING_GAP = 1.5;

function fraction(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

/** Concentric progress rings, outermost first, drawn like the history calendar's. */
export function MacroRing({ rings, size = 72, centerValue, centerLabel, accessibilityLabel }: MacroRingProps) {
  const theme = useTheme();
  const center = size / 2;
  const summary =
    accessibilityLabel ?? rings.map((ring) => `${ring.label} ${Math.round(fraction(ring.value) * 100)}%`).join(', ');
  const large = size >= 72;

  return (
    <View accessible accessibilityRole="image" accessibilityLabel={summary} style={[styles.root, { width: size, height: size }]}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {rings.map((ring, index) => {
          const radius = center - STROKE / 2 - index * (STROKE + RING_GAP);
          if (radius <= STROKE) return null;
          const circumference = 2 * Math.PI * radius;
          const filled = fraction(ring.value);
          return (
            <G key={ring.label}>
              <Circle cx={center} cy={center} r={radius} fill="none" stroke={theme.chartEmpty} strokeWidth={STROKE} />
              {filled > 0 ? (
                <Circle
                  cx={center}
                  cy={center}
                  r={radius}
                  fill="none"
                  stroke={theme[ring.color]}
                  strokeWidth={STROKE}
                  strokeDasharray={`${circumference} ${circumference}`}
                  strokeDashoffset={circumference * (1 - filled)}
                  strokeLinecap="round"
                  transform={`rotate(-90 ${center} ${center})`}
                />
              ) : null}
            </G>
          );
        })}
      </Svg>
      {centerValue || centerLabel ? (
        <View style={styles.center} pointerEvents="none">
          {centerValue ? (
            <ThemedText type={large ? 'smallBold' : 'chip'} themeColor="textHeading" numberOfLines={1}>
              {centerValue}
            </ThemedText>
          ) : null}
          {centerLabel ? (
            <ThemedText type="chip" themeColor="textMuted" numberOfLines={1}>
              {centerLabel}
            </ThemedText>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
