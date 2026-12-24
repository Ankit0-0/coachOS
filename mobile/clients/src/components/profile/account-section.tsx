import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ListRow } from '@coachos/theme';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Radii, Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { useTheme } from '@/hooks/use-theme';
import { describeError } from '@/lib/api-errors';
import { openLegalPage, PRIVACY_URL, TERMS_URL } from '@/lib/legal';

type AccountSectionProps = {
  /** What signing out costs, e.g. "You'll need to sign in again to reach your clients." */
  signOutNote: string;
  /** What deleting removes, before "This can't be undone." */
  deleteConsequence: string;
};

/**
 * The foot of Profile: the legal pages (App Store 5.1.1(i)), then sign out and delete account.
 * Each confirms inline (Alert is a no-op on web). Both stores require that
 * an account made in the app can be deleted in the app.
 */
export function AccountSection({ signOutNote, deleteConsequence }: AccountSectionProps) {
  const theme = useTheme();
  const { signOut, deleteAccount } = useAuth();
  const [confirming, setConfirming] = useState<'sign-out' | 'delete' | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDelete = async () => {
    setIsDeleting(true);
    setError(null);
    try {
      await deleteAccount();
      // Signed out: the root layout takes it from here.
    } catch (caught) {
      setError(describeError(caught));
      setIsDeleting(false);
    }
  };

  const cancel = () => {
    setConfirming(null);
    setError(null);
  };

  return (
    <View style={styles.footer}>
      <Card padded={false} style={styles.card}>
        <ListRow label="Privacy policy" onPress={() => openLegalPage(PRIVACY_URL)} divider />
        <ListRow label="Terms" onPress={() => openLegalPage(TERMS_URL)} />
      </Card>
      <Card padded={false} style={styles.card}>
        {confirming === 'sign-out' ? (
          <View style={styles.confirm}>
            <ThemedText type="smallBold">Sign out?</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {signOutNote}
            </ThemedText>
            <View style={styles.actions}>
              <View style={styles.action}>
                <Button label="Cancel" variant="secondary" onPress={cancel} fullWidth />
              </View>
              <View style={styles.action}>
                <Button label="Sign out" variant="danger" onPress={() => void signOut()} fullWidth />
              </View>
            </View>
          </View>
        ) : confirming === 'delete' ? (
          <View style={styles.confirm}>
            <ThemedText type="smallBold">Delete your account for good?</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {deleteConsequence} This can’t be undone.
            </ThemedText>
            {error ? (
              <View style={[styles.error, { backgroundColor: theme.dangerSoft }]}>
                <ThemedText type="small" themeColor="danger">
                  {error}
                </ThemedText>
              </View>
            ) : null}
            <View style={styles.actions}>
              <View style={styles.action}>
                <Button label="Keep account" variant="secondary" onPress={cancel} disabled={isDeleting} fullWidth />
              </View>
              <View style={styles.action}>
                <Button label="Delete" variant="danger" onPress={() => void handleDelete()} loading={isDeleting} fullWidth />
              </View>
            </View>
          </View>
        ) : (
          <>
            <ListRow label="Sign out" tone="danger" onPress={() => setConfirming('sign-out')} divider />
            <ListRow label="Delete account" tone="danger" onPress={() => setConfirming('delete')} />
          </>
        )}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  footer: {
    gap: Spacing.three,
  },
  // Clips the rows' pressed tint to the card's corners.
  card: {
    overflow: 'hidden',
  },
  confirm: {
    gap: Spacing.two,
    padding: Spacing.threeHalf,
  },
  error: {
    borderRadius: Radii.sm,
    padding: Spacing.three,
  },
  actions: {
    flexDirection: 'row',
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  action: {
    flex: 1,
  },
});
