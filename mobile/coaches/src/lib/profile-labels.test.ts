import { describe, expect, it } from 'vitest';

import { addLabel, CERTIFICATION_LIMITS, LANGUAGE_LIMITS, removeLabel } from '@/lib/profile-labels';

describe('profile labels', () => {
  it('adds a trimmed label once', () => {
    expect(addLabel([], '  ACE   Personal Trainer ', CERTIFICATION_LIMITS)).toEqual({ list: ['ACE Personal Trainer'] });
    expect(addLabel(['Hindi'], 'hindi', LANGUAGE_LIMITS)).toEqual({ list: ['Hindi'] });
  });

  it('keeps to the server’s limits', () => {
    expect(addLabel([], 'A', LANGUAGE_LIMITS)).toEqual({ error: 'A language needs at least 2 characters.' });
    expect(addLabel([], 'x'.repeat(31), LANGUAGE_LIMITS)).toEqual({ error: 'Keep each language to 30 characters or fewer.' });
    const six = ['Hindi', 'English', 'Tamil', 'Telugu', 'Marathi', 'Bengali'];
    expect(addLabel(six, 'Kannada', LANGUAGE_LIMITS)).toEqual({ error: 'You can list up to 6. Remove one to add another.' });
    expect(addLabel(six, 'english', LANGUAGE_LIMITS)).toEqual({ list: six });
  });

  it('removes one label', () => {
    expect(removeLabel(['ACE', 'ISSA'], 'ACE')).toEqual(['ISSA']);
  });
});
