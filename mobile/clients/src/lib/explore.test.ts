import { describe, expect, it } from 'vitest';

import type { DirectoryCoach } from '@/lib/api';
import {
  ALL_SPECIALTIES,
  badgeChips,
  certificationPreview,
  experienceLabel,
  filterBySpecialty,
  languagesLine,
  ratingAccessibilityLabel,
  ratingSummaryLabel,
  sortCoaches,
  specialtyOptions,
  starFills,
  suggestedCoaches,
} from '@/lib/explore';

function coach(overrides: Partial<DirectoryCoach>): DirectoryCoach {
  return {
    id: overrides.name ?? 'c',
    name: 'Coach',
    bio: null,
    specialties: [],
    yearsExperience: null,
    avatarUrl: null,
    activeClientCount: 0,
    totalClientCount: 0,
    relationship: 'NONE',
    pendingRequestId: null,
    rating: null,
    reviewCount: 0,
    certifications: [],
    languages: [],
    acceptsCallRequests: true,
    badges: ['NEW_COACH', 'FREE_CALL'],
    ...overrides,
  };
}

const top = coach({ name: 'Top', rating: { average: 4.6, count: 8 }, badges: ['TOP_RATED'], activeClientCount: 2, yearsExperience: 3 });
const good = coach({ name: 'Good', rating: { average: 4.8, count: 3 }, badges: [], activeClientCount: 9, yearsExperience: 1 });
const fresh = coach({ name: 'Fresh', activeClientCount: 5, yearsExperience: 10 });

describe('explore', () => {
  it('sorts top rated first, then by rating, clients or experience', () => {
    expect(sortCoaches([fresh, good, top], 'TOP_RATED').map((c) => c.name)).toEqual(['Top', 'Good', 'Fresh']);
    expect(sortCoaches([fresh, good, top], 'MOST_CLIENTS').map((c) => c.name)).toEqual(['Good', 'Fresh', 'Top']);
    expect(sortCoaches([fresh, good, top], 'MOST_EXPERIENCE').map((c) => c.name)).toEqual(['Fresh', 'Top', 'Good']);
  });

  it('suggests up to six coaches, leaving out the current one', () => {
    const mine = coach({ name: 'Mine', relationship: 'COACHING', badges: ['TOP_RATED'] });
    expect(suggestedCoaches([fresh, mine, good, top]).map((c) => c.name)).toEqual(['Top', 'Good', 'Fresh']);
    expect(suggestedCoaches(Array.from({ length: 9 }, (_, i) => coach({ name: `C${i}` })))).toHaveLength(6);
  });

  it('builds specialty chips, most common first, and filters by them', () => {
    const a = coach({ name: 'A', specialties: ['Strength', 'Fat loss'] });
    const b = coach({ name: 'B', specialties: ['fat loss'] });
    expect(specialtyOptions([a, b])).toEqual([ALL_SPECIALTIES, 'Fat loss', 'Strength']);
    expect(filterBySpecialty([a, b], 'Fat loss').map((c) => c.name)).toEqual(['A', 'B']);
    expect(filterBySpecialty([a, b], 'Strength').map((c) => c.name)).toEqual(['A']);
    expect(filterBySpecialty([a, b], ALL_SPECIALTIES)).toHaveLength(2);
  });

  it('rounds stars down to the half star', () => {
    expect(starFills(4.6)).toEqual(['full', 'full', 'full', 'full', 'half']);
    expect(starFills(4.4)).toEqual(['full', 'full', 'full', 'full', 'empty']);
    expect(starFills(5)).toEqual(['full', 'full', 'full', 'full', 'full']);
    expect(starFills(1.5)).toEqual(['full', 'half', 'empty', 'empty', 'empty']);
  });

  it('labels ratings, badges, certifications and languages', () => {
    expect(ratingSummaryLabel({ average: 4.6, count: 12 })).toBe('4.6 (12)');
    expect(ratingSummaryLabel({ average: 5, count: 3 })).toBe('5.0 (3)');
    expect(ratingAccessibilityLabel({ average: 4.6, count: 12 })).toBe('Rated 4.6 out of 5 from 12 ratings');
    expect(badgeChips(['TOP_RATED', 'CERTIFIED', 'NEW_COACH', 'FREE_CALL']).map((chip) => chip.label)).toEqual(['Top rated', 'Certified', 'Intro call']);
    expect(certificationPreview(['ACE', 'ISSA', 'NASM'])).toEqual({ shown: ['ACE', 'ISSA'], hidden: 1 });
    expect(certificationPreview(['ACE'])).toEqual({ shown: ['ACE'], hidden: 0 });
    expect(languagesLine(['Hindi', 'English'])).toBe('Hindi · English');
    expect(languagesLine([])).toBeNull();
    expect(experienceLabel(0)).toBe('Under a year coaching');
  });
});
