import type { CoachBadge, CoachRating, DirectoryCoach, ExploreRelationship } from '@/lib/api';

export function experienceLabel(years: number | null): string | null {
  if (years === null) return null;
  // Not "New coach": that is the label for a coach without enough ratings yet.
  if (years === 0) return 'Under a year coaching';
  return `${years} ${years === 1 ? 'year' : 'years'} coaching`;
}

/**
 * The fewest clients worth putting on a card. A new coach's "0 clients" or
 * "1 client" reads as a warning rather than a fact, so below this the count is
 * left off entirely and the card leans on experience and specialties instead.
 */
export const MIN_CLIENTS_TO_SHOW = 3;

/**
 * "12 active clients", or "8 clients coached" for a coach whose current roster
 * is small but whose track record isn't — or null when neither is big enough to
 * say anything good.
 */
export function clientCountLabel(coach: Pick<DirectoryCoach, 'activeClientCount' | 'totalClientCount'>): string | null {
  if (coach.activeClientCount >= MIN_CLIENTS_TO_SHOW) return `${coach.activeClientCount} active clients`;
  if (coach.totalClientCount >= MIN_CLIENTS_TO_SHOW) return `${coach.totalClientCount} clients coached`;
  return null;
}

/** The status a card shows, or null when there's nothing between you yet. */
export function relationshipPill(relationship: ExploreRelationship): { label: string; tone: 'accent' | 'neutral' } | null {
  switch (relationship) {
    case 'COACHING':
      return { label: 'Your coach', tone: 'accent' };
    case 'INVITED':
      return { label: 'Invited you', tone: 'neutral' };
    case 'REQUESTED':
      return { label: 'Request sent', tone: 'neutral' };
    default:
      return null;
  }
}

export type CoachSort = 'TOP_RATED' | 'MOST_CLIENTS' | 'MOST_EXPERIENCE';

export const COACH_SORTS: { value: CoachSort; label: string }[] = [
  { value: 'TOP_RATED', label: 'Top rated' },
  { value: 'MOST_CLIENTS', label: 'Most clients' },
  { value: 'MOST_EXPERIENCE', label: 'Most experience' },
];

/** The first specialty chip, which shows every coach. */
export const ALL_SPECIALTIES = 'All';

type Sortable = Pick<DirectoryCoach, 'name' | 'badges' | 'rating' | 'activeClientCount' | 'totalClientCount' | 'yearsExperience'>;

function byName(a: Sortable, b: Sortable): number {
  return a.name.localeCompare(b.name);
}

function byRating(a: Sortable, b: Sortable): number {
  const topRated = Number(b.badges.includes('TOP_RATED')) - Number(a.badges.includes('TOP_RATED'));
  if (topRated !== 0) return topRated;
  // Unrated coaches after rated ones, never ranked by a number they don't have.
  const average = (b.rating?.average ?? -1) - (a.rating?.average ?? -1);
  if (average !== 0) return average;
  return (b.rating?.count ?? 0) - (a.rating?.count ?? 0);
}

function byClients(a: Sortable, b: Sortable): number {
  return b.activeClientCount - a.activeClientCount || b.totalClientCount - a.totalClientCount;
}

function byExperience(a: Sortable, b: Sortable): number {
  return (b.yearsExperience ?? -1) - (a.yearsExperience ?? -1);
}

/** A sorted copy; ties fall back to the next sensible order, then the name. */
export function sortCoaches<T extends Sortable>(coaches: T[], sort: CoachSort): T[] {
  const order =
    sort === 'MOST_CLIENTS'
      ? [byClients, byRating, byName]
      : sort === 'MOST_EXPERIENCE'
        ? [byExperience, byRating, byName]
        : [byRating, byClients, byName];
  return [...coaches].sort((a, b) => {
    for (const compare of order) {
      const result = compare(a, b);
      if (result !== 0) return result;
    }
    return 0;
  });
}

/** "All", then every specialty the listed coaches name, most common first. */
export function specialtyOptions(coaches: Pick<DirectoryCoach, 'specialties'>[]): string[] {
  const counts = new Map<string, { label: string; count: number }>();
  for (const coach of coaches) {
    for (const specialty of coach.specialties) {
      const label = specialty.trim();
      if (!label) continue;
      const key = label.toLowerCase();
      const entry = counts.get(key);
      counts.set(key, { label: entry?.label ?? label, count: (entry?.count ?? 0) + 1 });
    }
  }
  const labels = [...counts.values()]
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .map((entry) => entry.label);
  return [ALL_SPECIALTIES, ...labels];
}

export function filterBySpecialty<T extends Pick<DirectoryCoach, 'specialties'>>(coaches: T[], specialty: string): T[] {
  if (specialty === ALL_SPECIALTIES) return coaches;
  const wanted = specialty.toLowerCase();
  return coaches.filter((coach) => coach.specialties.some((item) => item.trim().toLowerCase() === wanted));
}

/** Home's "Coaches you might like": top rated first, then rating, then active clients. */
export function suggestedCoaches<T extends Sortable & Pick<DirectoryCoach, 'relationship'>>(coaches: T[], limit = 6): T[] {
  return sortCoaches(
    coaches.filter((coach) => coach.relationship !== 'COACHING'),
    'TOP_RATED',
  ).slice(0, limit);
}

export type StarFill = 'full' | 'half' | 'empty';

/** Five stars, rounded down to the half star so a rating never looks higher than it is. */
export function starFills(average: number): StarFill[] {
  const halves = Math.floor(Math.min(Math.max(average, 0), 5) * 2);
  return Array.from({ length: 5 }, (_, index) => {
    const remaining = halves - index * 2;
    return remaining >= 2 ? 'full' : remaining === 1 ? 'half' : 'empty';
  });
}

/** "4.6 (12)". */
export function ratingSummaryLabel(rating: CoachRating): string {
  return `${rating.average.toFixed(1)} (${rating.count})`;
}

export function ratingAccessibilityLabel(rating: CoachRating): string {
  return `Rated ${rating.average.toFixed(1)} out of 5 from ${rating.count} ${rating.count === 1 ? 'rating' : 'ratings'}`;
}

/** Badges shown as chips. "New coach" stands in for the stars instead, so it isn't one of them. */
const BADGE_LABELS: Partial<Record<CoachBadge, string>> = {
  TOP_RATED: 'Top rated',
  CERTIFIED: 'Certified',
  FREE_CALL: 'Intro call',
};

export function badgeChips(badges: CoachBadge[]): { badge: CoachBadge; label: string }[] {
  return badges.flatMap((badge) => {
    const label = BADGE_LABELS[badge];
    return label ? [{ badge, label }] : [];
  });
}

/** The first few certifications, and how many more there are. */
export function certificationPreview(certifications: string[], max = 2): { shown: string[]; hidden: number } {
  return { shown: certifications.slice(0, max), hidden: Math.max(certifications.length - max, 0) };
}

/** "Hindi · English", or null with none. */
export function languagesLine(languages: string[]): string | null {
  return languages.length > 0 ? languages.join(' · ') : null;
}
