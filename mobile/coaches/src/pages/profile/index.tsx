import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { AccountSection } from '@/components/profile/account-section';
import { AiSection } from '@/components/profile/ai-section';
import { LabelEditor } from '@/components/profile/LabelEditor';
import { ReviewsSheet } from '@/components/profile/ReviewsSheet';
import { RemindersSection } from '@/components/profile/reminders-section';
import { ScreenScaffold } from '@/components/screen-scaffold';
import { ThemedText } from '@/components/themed-text';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FieldRow } from '@/components/ui/field-row';
import { Chip } from '@/components/ui/pill';
import { Section } from '@/components/ui/section';
import { Radii, Spacing } from '@/constants/theme';
import { useRefresh } from '@/hooks/use-refresh';
import { useTheme } from '@/hooks/use-theme';
import { coachInviteApi, coachProfileApi, coachReviewApi, planApi, type CoachProfile, type CoachReviews } from '@/lib/api';
import { ratingRowLabel } from '@/lib/call-request-rows';
import { withPending } from '@/lib/async-task';
import { pickAndUploadImage } from '@/lib/image-upload';
import { isValidUpiId } from '@/lib/payment';
import { formatPhone, INVALID_PHONE_MESSAGE, parsePhone, phoneFieldHint, phoneForEditing } from '@/lib/phone';
import { CERTIFICATION_LIMITS, LANGUAGE_LIMITS } from '@/lib/profile-labels';
import { AppearanceSection, ListRow, TextField, Toggle } from '@coachos/theme';

type Stats = { clients: number; workoutPlans: number; dietPlans: number };

type Draft = {
  name: string;
  phone: string;
  upiId: string;
  yearsExperience: string;
  specialties: string;
  bio: string;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}

function formatMemberSince(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Not set';
  return date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

function draftFrom(profile: CoachProfile): Draft {
  return {
    name: profile.name,
    phone: phoneForEditing(profile.phone),
    upiId: profile.upiId ?? '',
    yearsExperience: profile.yearsExperience === null ? '' : String(profile.yearsExperience),
    specialties: profile.specialties.join(', '),
    bio: profile.bio ?? '',
  };
}

export function ProfileScreen() {
  const theme = useTheme();
  const [profile, setProfile] = useState<CoachProfile | null>(null);
  const [stats, setStats] = useState<Stats>({ clients: 0, workoutPlans: 0, dietPlans: 0 });
  const [isLoading, setIsLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  // Shown inline rather than via Alert, which is a no-op on React Native Web.
  const [formError, setFormError] = useState<string | null>(null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [isSavingListing, setIsSavingListing] = useState(false);
  const [listingError, setListingError] = useState<string | null>(null);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [isSavingCalls, setIsSavingCalls] = useState(false);
  const [callsError, setCallsError] = useState<string | null>(null);
  const [reviews, setReviews] = useState<CoachReviews | null>(null);
  const [showReviews, setShowReviews] = useState(false);

  const load = useCallback(async () => {
    try {
      const [nextProfile, clients, workout, diet, nextReviews] = await Promise.all([
        coachProfileApi.get(),
        coachInviteApi.list('ACCEPTED'),
        planApi.list('WORKOUT'),
        planApi.list('DIET'),
        // Secondary: the row just stays hidden without it.
        coachReviewApi.list().catch(() => null),
      ]);
      setProfile(nextProfile);
      setReviews(nextReviews);
      setStats({
        clients: clients.length,
        workoutPlans: workout.own.length,
        dietPlans: diet.own.length,
      });
    } catch {
      // As before: the screen shows its "didn't load" card when nothing has loaded.
    }
    setIsLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const { isRefreshing, refresh } = useRefresh(load);

  /** Optimistic: flips at once, and flips back if the save fails. */
  const handleListingChange = async (listed: boolean) => {
    if (!profile || isSavingListing) return;
    const previous = profile;
    setListingError(null);
    setIsSavingListing(true);
    setProfile({ ...profile, listedInExplore: listed });
    try {
      setProfile(await coachProfileApi.update({ listedInExplore: listed }));
    } catch (error) {
      setProfile(previous);
      setListingError(errorMessage(error));
    }
    setIsSavingListing(false);
  };

  /** Optimistic, like the Explore switch. */
  const handleCallsChange = async (accepts: boolean) => {
    if (!profile || isSavingCalls) return;
    const previous = profile;
    setCallsError(null);
    setIsSavingCalls(true);
    setProfile({ ...profile, acceptsCallRequests: accepts });
    try {
      setProfile(await coachProfileApi.update({ acceptsCallRequests: accepts }));
    } catch (error) {
      setProfile(previous);
      setCallsError(errorMessage(error));
    }
    setIsSavingCalls(false);
  };

  /** Saves a certifications or languages list as it's edited; the error to show, or null. */
  const saveLabels = async (field: 'certifications' | 'languages', next: string[]): Promise<string | null> => {
    if (!profile) return null;
    const previous = profile;
    setProfile({ ...profile, [field]: next });
    const changes = { [field]: next };
    try {
      setProfile(await coachProfileApi.update(changes));
      return null;
    } catch (error) {
      setProfile(previous);
      return errorMessage(error);
    }
  };

  const handleAvatarPress = async () => {
    if (isUploadingAvatar) return;

    setAvatarError(null);
    await withPending(setIsUploadingAvatar, async () => {
      try {
        const result = await pickAndUploadImage('avatar');

        // Cancelling leaves the current avatar exactly as it was.
        if (result.status === 'cancelled') return;
        if (result.status === 'error') {
          setAvatarError(result.message);
          return;
        }

        // The response carries a freshly signed avatarUrl, so the new photo
        // appears without a reload.
        setProfile(await coachProfileApi.update({ avatarKey: result.key }));
      } catch (error) {
        setAvatarError(errorMessage(error));
      }
    });
  };

  const startEditing = () => {
    if (!profile) return;
    setDraft(draftFrom(profile));
    setFormError(null);
    setIsEditing(true);
  };

  const cancelEditing = () => {
    setIsEditing(false);
    setDraft(null);
    setFormError(null);
  };

  const handleSave = async () => {
    if (!draft) return;
    if (!draft.name.trim()) {
      setFormError('Your name is how clients recognise you — it cannot be empty.');
      return;
    }

    const years = draft.yearsExperience.trim();
    const parsedYears = years === '' ? null : Number.parseInt(years, 10);
    if (parsedYears !== null && (Number.isNaN(parsedYears) || parsedYears < 0)) {
      setFormError('Enter a whole number of years of experience, or leave it blank.');
      return;
    }

    // Optional: blank clears it. Anything else has to be a number WhatsApp can reach.
    const phone = parsePhone(draft.phone);
    if (phone.status === 'invalid') {
      setFormError(INVALID_PHONE_MESSAGE);
      return;
    }

    const upiId = draft.upiId.trim();
    if (upiId !== '' && !isValidUpiId(upiId)) {
      setFormError('That doesn’t look like a UPI ID. It’s usually your phone number or name, then @ and your bank, like aman@okaxis.');
      return;
    }

    // Built before the try: React Compiler can't compile a conditional inside one.
    const changes = {
      name: draft.name.trim(),
      phone: phone.status === 'valid' ? phone.digits : '',
      upiId,
      bio: draft.bio.trim(),
      yearsExperience: parsedYears,
      specialties: draft.specialties
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean),
    };
    try {
      setIsSaving(true);
      setFormError(null);
      const updated = await coachProfileApi.update(changes);
      setProfile(updated);
      setIsEditing(false);
      setDraft(null);
    } catch (error) {
      setFormError(errorMessage(error));
    }
    setIsSaving(false);
  };

  if (isLoading) {
    return (
      <ScreenScaffold includeBottomTabInset>
        <ActivityIndicator color={theme.textSecondary} />
      </ScreenScaffold>
    );
  }

  if (!profile) {
    return (
      <ScreenScaffold includeBottomTabInset refreshing={isRefreshing} onRefresh={refresh}>
        <ThemedText type="display">Profile</ThemedText>
        <Card>
          <ThemedText type="smallBold">Your profile didn&apos;t load</ThemedText>
          <ThemedText type="small" themeColor="textSecondary" style={styles.errorCopy}>
            Check your connection and try again.
          </ThemedText>
          <Button label="Retry" variant="secondary" onPress={() => void load()} />
        </Card>
      </ScreenScaffold>
    );
  }

  return (
    <ScreenScaffold includeBottomTabInset refreshing={isRefreshing} onRefresh={refresh} avoidKeyboard>
      <View style={styles.identity}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={profile.avatarUrl ? 'Change your photo' : 'Add a photo'}
          onPress={() => void handleAvatarPress()}
          disabled={isUploadingAvatar}
          style={styles.avatarButton}>
          <Avatar name={profile.name} size="lg" imageUrl={profile.avatarUrl} />
          {isUploadingAvatar ? (
            <View style={[styles.avatarOverlay, { backgroundColor: theme.surfaceInset }]}>
              <ActivityIndicator size="small" color={theme.textSecondary} />
            </View>
          ) : null}
        </Pressable>

        <View style={styles.identityText}>
          <ThemedText type="display">{profile.name}</ThemedText>
          <View style={styles.identityMeta}>
            <Chip label="Coach" tone="green" />
            <ThemedText type="meta">Coaching since {formatMemberSince(profile.memberSince)}</ThemedText>
          </View>
          <ThemedText type="meta">
            {isUploadingAvatar ? 'Uploading photo…' : 'Tap your photo to change it'}
          </ThemedText>
        </View>
      </View>

      {avatarError ? (
        <View style={[styles.errorBanner, { backgroundColor: theme.dangerSoft }]}>
          <ThemedText type="small" themeColor="danger">
            {avatarError}
          </ThemedText>
        </View>
      ) : null}

      <Card style={styles.statStrip}>
        <View style={styles.stat}>
          <ThemedText type="numeric">{stats.clients}</ThemedText>
          <ThemedText type="meta">Clients</ThemedText>
        </View>
        <View style={[styles.statDivider, { backgroundColor: theme.border }]} />
        <View style={styles.stat}>
          <ThemedText type="numeric">{stats.workoutPlans}</ThemedText>
          <ThemedText type="meta">Workout plans</ThemedText>
        </View>
        <View style={[styles.statDivider, { backgroundColor: theme.border }]} />
        <View style={styles.stat}>
          <ThemedText type="numeric">{stats.dietPlans}</ThemedText>
          <ThemedText type="meta">Diet plans</ThemedText>
        </View>
      </Card>

      {isEditing && draft ? (
        <Section title="Edit details">
          <Card style={styles.form}>
            <View style={styles.field}>
              <ThemedText type="label" themeColor="textSecondary">
                Name
              </ThemedText>
              <TextField
                value={draft.name}
                onChangeText={(value) => setDraft({ ...draft, name: value })}
                placeholder="Your full name"
                editable={!isSaving}
              />
            </View>

            <View style={styles.field}>
              <ThemedText type="label" themeColor="textSecondary">
                Phone
              </ThemedText>
              <TextField
                value={draft.phone}
                onChangeText={(value) => setDraft({ ...draft, phone: value })}
                placeholder="98765 43210"
                keyboardType="phone-pad"
                autoComplete="tel"
                textContentType="telephoneNumber"
                editable={!isSaving}
              />
              <ThemedText type="meta">{phoneFieldHint(draft.phone)}</ThemedText>
              <ThemedText type="meta">Only clients you coach can see it, to message you on WhatsApp.</ThemedText>
            </View>

            <View style={styles.field}>
              <ThemedText type="label" themeColor="textSecondary">
                UPI ID
              </ThemedText>
              <TextField
                value={draft.upiId}
                onChangeText={(value) => setDraft({ ...draft, upiId: value })}
                placeholder="yourname@okaxis"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                editable={!isSaving}
              />
              <ThemedText type="meta">
                Clients pay you here with one tap from their UPI app. The money goes straight to you; CoachFolio never
                holds it.
              </ThemedText>
            </View>

            <View style={styles.field}>
              <ThemedText type="label" themeColor="textSecondary">
                Years of experience
              </ThemedText>
              <TextField
                value={draft.yearsExperience}
                onChangeText={(value) => setDraft({ ...draft, yearsExperience: value })}
                placeholder="e.g. 7"
                keyboardType="number-pad"
                editable={!isSaving}
              />
            </View>

            <View style={styles.field}>
              <ThemedText type="label" themeColor="textSecondary">
                Specialties
              </ThemedText>
              <TextField
                value={draft.specialties}
                onChangeText={(value) => setDraft({ ...draft, specialties: value })}
                placeholder="Strength, Mobility, Nutrition"
                editable={!isSaving}
              />
              <ThemedText type="meta">Separate each one with a comma.</ThemedText>
            </View>

            <View style={styles.field}>
              <ThemedText type="label" themeColor="textSecondary">
                Bio
              </ThemedText>
              <TextField
                value={draft.bio}
                onChangeText={(value) => setDraft({ ...draft, bio: value })}
                placeholder="What you focus on, who you work best with"
                multiline
                editable={!isSaving}
              />
            </View>

            {formError ? (
              <View style={[styles.errorBanner, { backgroundColor: theme.dangerSoft }]}>
                <ThemedText type="small" themeColor="danger">
                  {formError}
                </ThemedText>
              </View>
            ) : null}

            <View style={styles.formActions}>
              <View style={styles.formAction}>
                <Button label="Cancel" variant="secondary" onPress={cancelEditing} disabled={isSaving} fullWidth />
              </View>
              <View style={styles.formAction}>
                <Button label="Save changes" onPress={handleSave} loading={isSaving} fullWidth />
              </View>
            </View>
          </Card>
        </Section>
      ) : (
        <Section title="Details" actionLabel="Edit" onActionPress={startEditing}>
          <Card padded={false} style={styles.detailCard}>
            <FieldRow label="Name" value={profile.name} />
            <FieldRow label="Email" value={profile.email} />
            <FieldRow label="Phone" value={formatPhone(profile.phone)} />
            <FieldRow label="UPI ID" value={profile.upiId} />
            <FieldRow
              label="Experience"
              value={profile.yearsExperience === null ? null : `${profile.yearsExperience} years`}
            />
            <View style={[styles.specialtyRow, { borderBottomColor: theme.border }]}>
              <ThemedText type="label" themeColor="textSecondary">
                Specialties
              </ThemedText>
              {profile.specialties.length === 0 ? (
                <ThemedText type="smallBold" themeColor="textMuted">
                  Not set
                </ThemedText>
              ) : (
                <View style={styles.specialtyPills}>
                  {profile.specialties.map((specialty) => (
                    <Chip key={specialty} label={specialty} tone="green" />
                  ))}
                </View>
              )}
            </View>
            <FieldRow label="Bio" value={profile.bio} stacked divider={false} />
          </Card>
        </Section>
      )}

      <Section title="Explore">
        <Card padded={false}>
          <ListRow
            label="Show me in Explore"
            description="Clients can find you and ask you to coach them. Your email and phone stay private."
            trailing={
              <Toggle
                value={profile.listedInExplore}
                onValueChange={(listed) => void handleListingChange(listed)}
                disabled={isSavingListing}
                accessibilityLabel="Show me in Explore"
              />
            }
            divider
          />
          {profile.listedInExplore && profile.approvalStatus !== 'APPROVED' ? (
            <ThemedText type="meta" style={styles.listingNote}>
              You&apos;ll appear once an admin approves your account.
            </ThemedText>
          ) : null}
          {listingError ? (
            <View style={[styles.errorBanner, styles.listingNote, { backgroundColor: theme.dangerSoft }]}>
              <ThemedText type="small" themeColor="danger">
                {listingError}
              </ThemedText>
            </View>
          ) : null}
          <ListRow
            label="Accept intro calls"
            description="Clients can ask for a call on one of the next 5 days."
            trailing={
              <Toggle
                value={profile.acceptsCallRequests ?? true}
                onValueChange={(accepts) => void handleCallsChange(accepts)}
                disabled={isSavingCalls}
                accessibilityLabel="Accept intro calls"
              />
            }
            divider={reviews !== null}
          />
          {callsError ? (
            <View style={[styles.errorBanner, styles.listingNote, { backgroundColor: theme.dangerSoft }]}>
              <ThemedText type="small" themeColor="danger">
                {callsError}
              </ThemedText>
            </View>
          ) : null}
          {reviews ? (
            <ListRow
              label="Your rating"
              description={ratingRowLabel(reviews.average, reviews.count)}
              onPress={() => setShowReviews(true)}
            />
          ) : null}
        </Card>
        <Card style={styles.labelsCard}>
          <LabelEditor
            title="Certifications"
            helper="Shown on your Explore profile as listed by you."
            placeholder="For example, ACE Personal Trainer"
            values={profile.certifications ?? []}
            limits={CERTIFICATION_LIMITS}
            onChange={(next) => saveLabels('certifications', next)}
          />
          <LabelEditor
            title="Languages"
            helper="The languages you coach in."
            placeholder="For example, Hindi"
            values={profile.languages ?? []}
            limits={LANGUAGE_LIMITS}
            onChange={(next) => saveLabels('languages', next)}
          />
        </Card>
      </Section>

      {showReviews && reviews ? <ReviewsSheet reviews={reviews} onClose={() => setShowReviews(false)} /> : null}

      <RemindersSection />

      <AiSection />

      <AppearanceSection />

      <AccountSection
        signOutNote="You’ll need to sign in again to reach your clients."
        deleteConsequence="Your profile, the plans you wrote and your clients’ plan history are deleted. Your clients keep their own accounts."
      />
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingTop: Spacing.two,
  },
  avatarButton: {
    position: 'relative',
  },
  avatarOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: Radii.pill,
    opacity: 0.8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityText: {
    flex: 1,
    gap: Spacing.one,
  },
  identityMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    flexWrap: 'wrap',
  },
  statStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.three,
  },
  stat: {
    flex: 1,
    alignItems: 'center',
    gap: Spacing.half,
  },
  statDivider: {
    width: StyleSheet.hairlineWidth,
    alignSelf: 'stretch',
  },
  detailCard: {
    paddingHorizontal: Spacing.three,
  },
  specialtyRow: {
    paddingVertical: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Spacing.two,
  },
  specialtyPills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.one,
  },
  form: {
    gap: Spacing.three,
  },
  field: {
    gap: Spacing.one,
  },
  formActions: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  formAction: {
    flex: 1,
  },
  errorCopy: {
    marginBottom: Spacing.two,
  },
  errorBanner: {
    borderRadius: Radii.sm,
    padding: Spacing.three,
  },
  listingNote: {
    marginHorizontal: Spacing.threeHalf,
    marginBottom: Spacing.threeHalf,
  },
  labelsCard: {
    gap: Spacing.four,
  },
});
