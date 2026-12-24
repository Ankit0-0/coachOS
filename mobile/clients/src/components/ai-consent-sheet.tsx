import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { Radii, Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { useTheme } from '@/hooks/use-theme';
import { meApi, type AuthUser } from '@/lib/api';
import { describeError } from '@/lib/api-errors';
import { openLegalPage, PRIVACY_URL } from '@/lib/legal';

const BODY =
  'To estimate the calories and macros you ate, CoachFolio sends this meal photo and the foods your coach planned for it to Gemini, Google’s AI service. Your name, email and phone number are not sent. Your photo still goes to your coach either way. You can turn this off any time in Profile.';

async function grantConsent(): Promise<{ user: AuthUser } | { error: string }> {
  try {
    return { user: await meApi.setAiConsent(true) };
  } catch (caught) {
    return { error: describeError(caught) };
  }
}

type AiConsentSheetProps = {
  visible: boolean;
  /** Consent is saved and the session updated: go on with what was asked. */
  onAllowed: () => void;
  /** "Not now", the close button or the backdrop. */
  onNotNow: () => void;
};

/** Asks before anything goes to the AI provider (App Store 5.1.2(i)). */
export function AiConsentSheet({ visible, onAllowed, onNotNow }: AiConsentSheetProps) {
  const theme = useTheme();
  const { setUser } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const allow = async () => {
    setBusy(true);
    setError(null);
    const result = await grantConsent();
    setBusy(false);
    if ('user' in result) {
      setUser(result.user);
      onAllowed();
      return;
    }
    setError(result.error);
  };

  const notNow = () => {
    setError(null);
    onNotNow();
  };

  return (
    <Modal visible={visible} onClose={notNow} title="Use AI for this?">
      <ThemedText type="small" themeColor="textSecondary">
        {BODY}
      </ThemedText>
      <Pressable
        accessibilityRole="link"
        onPress={() => openLegalPage(PRIVACY_URL)}
        hitSlop={12}
        style={styles.link}>
        <ThemedText type="linkPrimary">Privacy policy</ThemedText>
      </Pressable>
      {error ? (
        <View style={[styles.error, { backgroundColor: theme.dangerSoft }]}>
          <ThemedText type="small" themeColor="danger">
            {error}
          </ThemedText>
        </View>
      ) : null}
      <View style={styles.actions}>
        <View style={styles.action}>
          <Button label="Not now" variant="secondary" onPress={notNow} disabled={busy} fullWidth />
        </View>
        <View style={styles.action}>
          <Button label="Allow" onPress={() => void allow()} loading={busy} fullWidth />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  link: {
    alignSelf: 'flex-start',
  },
  error: {
    borderRadius: Radii.sm,
    padding: Spacing.three,
  },
  actions: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  action: {
    flex: 1,
  },
});
