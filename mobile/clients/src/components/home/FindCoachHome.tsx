import { Chip, CompactCardWidth, IconTile, NumberBadge } from '@coachos/theme';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { RatingSummary } from '@/components/explore/Stars';
import { InboxBell } from '@/components/home/InboxBell';
import { ScreenScaffold } from '@/components/screen-scaffold';
import { ThemedText } from '@/components/themed-text';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Section } from '@/components/ui/section';
import { ScreenPadding, Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { useRefresh } from '@/hooks/use-refresh';
import { useTheme } from '@/hooks/use-theme';
import {
  callRequestApi,
  clientInviteApi,
  coachRequestApi,
  exploreApi,
  type ClientCallRequest,
  type ClientInvite,
  type CoachRequest,
  type DirectoryCoach,
} from '@/lib/api';
import { todayKey } from '@/lib/dates';
import { suggestedCoaches } from '@/lib/explore';
import { homeActivity, welcomeLine } from '@/lib/find-coach';
import { useInbox } from '@/lib/inbox';

const ARROW_ICON = { ios: 'arrow.right', android: 'arrow_forward', web: 'arrow_forward' } as const;
const PRESSED_SCALE = 0.97;
const PRESS_MS = 120;

const STEPS = [
  {
    title: 'Pick a coach',
    detail: 'Compare ratings, experience and specialties.',
    icon: { ios: 'person.crop.circle.badge.checkmark', android: 'person_search', web: 'person_search' },
  },
  {
    title: 'Book an intro call or ask to join',
    detail: 'Talk it through first, or send a request straight away.',
    icon: { ios: 'phone', android: 'call', web: 'call' },
  },
  {
    title: 'Get your plan',
    detail: 'Track workouts and meals here every day.',
    icon: { ios: 'checklist', android: 'task_alt', web: 'task_alt' },
  },
] as const;

type FindCoachData = {
  invites: ClientInvite[];
  requests: CoachRequest[];
  calls: ClientCallRequest[];
  /** Null when the directory couldn't be loaded. */
  coaches: DirectoryCoach[] | null;
  /** Something other than the directory failed. */
  partial: boolean;
};

/** Each part fails on its own, so one slow list doesn't blank the screen. */
async function loadFindCoach(): Promise<FindCoachData> {
  let partial = false;
  const fallback = <T,>(value: T) => () => {
    partial = true;
    return value;
  };
  const [invites, requests, calls, coaches] = await Promise.all([
    clientInviteApi.list('PENDING').catch(fallback<ClientInvite[]>([])),
    coachRequestApi.list('PENDING').catch(fallback<CoachRequest[]>([])),
    callRequestApi.list().catch(fallback<ClientCallRequest[]>([])),
    exploreApi.listCoaches().catch(() => null),
  ]);
  return { invites, requests, calls, coaches, partial };
}

/** Home's call to action: light scale on press. get/set, not .value, so React Compiler can compile it. */
function ExploreButton({ onPress }: { onPress: () => void }) {
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return (
    <Animated.View style={animatedStyle}>
      <Button
        label="Explore coaches"
        icon={ARROW_ICON}
        iconPosition="end"
        fullWidth
        onPress={onPress}
        onPressIn={() => {
          scale.set(withTiming(PRESSED_SCALE, { duration: PRESS_MS }));
        }}
        onPressOut={() => {
          scale.set(withTiming(1, { duration: PRESS_MS }));
        }}
      />
    </Animated.View>
  );
}

function SuggestedCoachCard({ coach, onPress }: { coach: DirectoryCoach; onPress: () => void }) {
  const specialty = coach.specialties[0];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`View ${coach.name}'s profile`}
      onPress={onPress}
      style={({ pressed }) => [styles.suggestion, pressed && styles.pressed]}>
      <Card style={styles.suggestionCard}>
        <Avatar name={coach.name} size="md" imageUrl={coach.avatarUrl} />
        <ThemedText type="smallBold" numberOfLines={1}>
          {coach.name}
        </ThemedText>
        <RatingSummary rating={coach.rating} size={12} />
        {specialty ? <Chip label={specialty} tone="green" singleLine /> : null}
      </Card>
    </Pressable>
  );
}

type FindCoachHomeProps = {
  /** Home's own loaders (the coach check), run with this screen's on pull to refresh. */
  onRefresh: () => Promise<unknown>;
};

/** Home before there's a coach: what's pending, why and how to find one, and a few to start with. */
export function FindCoachHome({ onRefresh }: FindCoachHomeProps) {
  const theme = useTheme();
  const router = useRouter();
  const { user } = useAuth();
  const inbox = useInbox();
  const [data, setData] = useState<FindCoachData | null>(null);

  const load = useCallback(async () => {
    setData(await loadFindCoach());
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const { isRefreshing, refresh } = useRefresh(load, onRefresh, inbox.refresh);

  const activity = data ? homeActivity(data.invites, data.requests, data.calls, todayKey()) : [];
  const suggestions = data?.coaches ? suggestedCoaches(data.coaches) : [];
  const openExplore = () => router.push('/explore-coaches');
  const openCoach = (id: string) => router.push({ pathname: '/coaches/[id]', params: { id } });

  return (
    <ScreenScaffold includeBottomTabInset refreshing={isRefreshing} onRefresh={refresh}>
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <ThemedText type="display">{welcomeLine(user?.name)}</ThemedText>
          <ThemedText themeColor="textSecondary">Let&apos;s find your coach.</ThemedText>
        </View>
        <InboxBell />
      </View>

      {activity.length > 0 ? (
        <Section title="What's happening">
          <View style={styles.activity}>
            {activity.map((item) => (
              <Card key={item.key} style={styles.activityCard}>
                <ThemedText type="small" style={styles.activityText}>
                  {item.text}
                </ThemedText>
                <Button
                  label={item.action}
                  variant="secondary"
                  size="sm"
                  accessibilityLabel={`${item.action}: ${item.text}`}
                  onPress={() => router.push(item.route as Href)}
                />
              </Card>
            ))}
          </View>
        </Section>
      ) : null}

      {data?.partial ? (
        <ThemedText type="small" themeColor="danger">
          Couldn&apos;t load all your invites and requests. Pull down to try again.
        </ThemedText>
      ) : null}

      <Card style={[styles.hero, { backgroundColor: theme.chipBg, borderColor: theme.chipBg }]}>
        <IconTile icon={{ ios: 'figure.run', android: 'directions_run', web: 'directions_run' }} tone="primary" />
        <ThemedText type="subtitle">Find your coach</ThemedText>
        <ThemedText themeColor="textSecondary">
          Get workouts and meals planned for you, and a coach who checks your progress every day.
        </ThemedText>
        <ExploreButton onPress={openExplore} />
      </Card>

      <Section title="How it works">
        <Card style={styles.steps}>
          {STEPS.map((step, index) => (
            <View key={step.title} style={styles.step}>
              <NumberBadge value={index + 1} />
              <View style={styles.stepCopy}>
                <ThemedText type="smallBold">{step.title}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {step.detail}
                </ThemedText>
              </View>
              <SymbolView name={step.icon} size={20} tintColor={theme.textMuted} />
            </View>
          ))}
        </Card>
      </Section>

      {!data ? (
        <ActivityIndicator color={theme.textSecondary} />
      ) : data.coaches === null ? (
        <Card style={styles.stateCard}>
          <ThemedText type="smallBold">Couldn&apos;t load coaches</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Pull down to try again, or open Explore.
          </ThemedText>
        </Card>
      ) : suggestions.length > 0 ? (
        <View style={styles.suggestions}>
          <View style={styles.suggestionsHeader}>
            <ThemedText type="subtitle">Coaches you might like</ThemedText>
            <Button label="See all" variant="ghost" size="sm" onPress={openExplore} />
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.suggestionScroller}
            contentContainerStyle={styles.suggestionRow}>
            {suggestions.map((coach) => (
              <SuggestedCoachCard key={coach.id} coach={coach} onPress={() => openCoach(coach.id)} />
            ))}
          </ScrollView>
        </View>
      ) : null}
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.three,
    paddingTop: Spacing.two,
  },
  headerCopy: {
    flex: 1,
    gap: Spacing.two,
  },
  activity: {
    gap: Spacing.two,
  },
  activityCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  activityText: {
    flex: 1,
  },
  hero: {
    gap: Spacing.twoHalf,
  },
  steps: {
    gap: Spacing.three,
  },
  step: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  stepCopy: {
    flex: 1,
    gap: Spacing.half,
  },
  stateCard: {
    gap: Spacing.two,
  },
  suggestions: {
    gap: Spacing.two,
  },
  suggestionsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  // Cards run to the screen edge, not the gutter.
  suggestionScroller: {
    marginHorizontal: -ScreenPadding,
  },
  suggestionRow: {
    gap: Spacing.twoHalf,
    paddingHorizontal: ScreenPadding,
  },
  suggestion: {
    width: CompactCardWidth,
  },
  suggestionCard: {
    flex: 1,
    gap: Spacing.two,
    alignItems: 'flex-start',
  },
  pressed: {
    opacity: 0.85,
  },
});
