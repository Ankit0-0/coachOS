import { ListRow, Toggle } from '@coachos/theme';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Card } from '@/components/ui/card';
import { Section } from '@/components/ui/section';
import { Radii, Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { useTheme } from '@/hooks/use-theme';
import { setDeclinedAi } from '@/lib/ai-consent-storage';
import { meApi, type AuthUser } from '@/lib/api';
import { describeError } from '@/lib/api-errors';
import { openLegalPage, PRIVACY_URL } from '@/lib/legal';

async function saveConsent(granted: boolean): Promise<{ user: AuthUser } | { error: string }> {
  try {
    return { user: await meApi.setAiConsent(granted) };
  } catch (caught) {
    return { error: describeError(caught) };
  }
}

/** Turns AI features on or off: the consent the AI sheet asks for. */
export function AiSection() {
  const theme = useTheme();
  const { user, setUser } = useAuth();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const enabled = user ? user.aiConsent : false;

  const change = async (granted: boolean) => {
    setSaving(true);
    setError(null);
    const result = await saveConsent(granted);
    setSaving(false);
    if ('user' in result) {
      setUser(result.user);
      // Asking again is fine once they have turned it on themselves.
      if (granted) void setDeclinedAi(false);
      return;
    }
    setError(result.error);
  };

  return (
    <Section title="AI">
      <Card padded={false}>
        <ListRow
          label="AI features"
          description="Meal estimates use Gemini, Google’s AI service."
          trailing={
            <Toggle
              value={enabled}
              onValueChange={(granted) => void change(granted)}
              disabled={saving || !user}
              accessibilityLabel="AI features"
            />
          }
        />
        <Pressable
          accessibilityRole="link"
          onPress={() => openLegalPage(PRIVACY_URL)}
          hitSlop={12}
          style={styles.note}>
          <ThemedText type="linkPrimary">Learn more</ThemedText>
        </Pressable>
        {error ? (
          <View style={[styles.error, styles.note, { backgroundColor: theme.dangerSoft }]}>
            <ThemedText type="small" themeColor="danger">
              {error}
            </ThemedText>
          </View>
        ) : null}
      </Card>
    </Section>
  );
}

const styles = StyleSheet.create({
  note: {
    alignSelf: 'flex-start',
    marginHorizontal: Spacing.threeHalf,
    marginBottom: Spacing.threeHalf,
  },
  error: {
    alignSelf: 'stretch',
    borderRadius: Radii.sm,
    padding: Spacing.three,
  },
});
