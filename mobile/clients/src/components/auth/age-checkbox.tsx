import { Checkbox } from '@coachos/theme';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { openLegalPage, PRIVACY_URL, TERMS_URL } from '@/lib/legal';

const LABEL = 'I’m 18 or older and agree to the Terms and Privacy policy';

/** "I'm 18 or older…", with the two pages as links. Sign-up and the age check both use it. */
export function AgeCheckbox({ checked, onChange, disabled }: { checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean }) {
  return (
    <View style={styles.row}>
      <Checkbox checked={checked} onPress={() => onChange(!checked)} accessibilityLabel={LABEL} disabled={disabled} />
      <ThemedText type="small" themeColor="textSecondary" style={styles.label}>
        I’m 18 or older and agree to the{' '}
        <ThemedText type="smallBold" themeColor="primary" accessibilityRole="link" onPress={() => openLegalPage(TERMS_URL)}>
          Terms
        </ThemedText>{' '}
        and{' '}
        <ThemedText type="smallBold" themeColor="primary" accessibilityRole="link" onPress={() => openLegalPage(PRIVACY_URL)}>
          Privacy policy
        </ThemedText>
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.twoHalf,
  },
  label: {
    flex: 1,
  },
});
