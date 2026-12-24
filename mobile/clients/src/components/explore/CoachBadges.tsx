import { SymbolView } from 'expo-symbols';
import type { ChipTone } from '@coachos/theme';
import { type ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Chip } from '@/components/ui/pill';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { CoachBadge } from '@/lib/api';
import { badgeChips, certificationPreview, languagesLine } from '@/lib/explore';

type SymbolName = ComponentProps<typeof SymbolView>['name'];

export const CERTIFICATION_ICON: SymbolName = { ios: 'medal', android: 'military_tech', web: 'military_tech' };
export const LANGUAGES_ICON: SymbolName = { ios: 'character.bubble', android: 'translate', web: 'translate' };

const BADGE_STYLE: Partial<Record<CoachBadge, { tone: ChipTone; icon: SymbolName }>> = {
  TOP_RATED: { tone: 'partial', icon: { ios: 'star', android: 'star', web: 'star' } },
  CERTIFIED: { tone: 'success', icon: { ios: 'checkmark.seal', android: 'verified', web: 'verified' } },
  FREE_CALL: { tone: 'neutral', icon: { ios: 'phone', android: 'call', web: 'call' } },
};

/** "Top rated", "Certified", "Intro call": only the ones that apply. */
export function BadgeRow({ badges }: { badges: CoachBadge[] }) {
  const chips = badgeChips(badges);
  if (chips.length === 0) return null;
  return (
    <View style={styles.wrap}>
      {chips.map(({ badge, label }) => (
        <Chip key={badge} label={label} tone={BADGE_STYLE[badge]?.tone} icon={BADGE_STYLE[badge]?.icon} />
      ))}
    </View>
  );
}

/** Certifications as chips, the first few and "+N", or all of them. */
export function CertificationChips({ certifications, max }: { certifications: string[]; max?: number }) {
  const { shown, hidden } = certificationPreview(certifications, max ?? certifications.length);
  if (shown.length === 0) return null;
  return (
    <View style={styles.wrap}>
      {shown.map((certification) => (
        <Chip key={certification} label={certification} tone="neutral" icon={CERTIFICATION_ICON} />
      ))}
      {hidden > 0 ? <Chip label={`+${hidden}`} tone="neutral" /> : null}
    </View>
  );
}

/** "Hindi · English" as a muted line. */
export function LanguagesLine({ languages }: { languages: string[] }) {
  const theme = useTheme();
  const line = languagesLine(languages);
  if (!line) return null;
  return (
    <View style={styles.line}>
      <SymbolView name={LANGUAGES_ICON} size={14} tintColor={theme.textMuted} />
      <ThemedText type="small" themeColor="textMuted" style={styles.lineText}>
        {line}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  lineText: {
    flexShrink: 1,
  },
});
