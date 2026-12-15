import { describe, expect, it } from 'vitest';

import {
  MAX_IMPORT_BYTES,
  TOO_LARGE_IMPORT_MESSAGE,
  UNSUPPORTED_IMPORT_MESSAGE,
  checkImportFile,
  daysFromDraft,
  importContentType,
} from '@/lib/plan-import';
import type { PlanDraft } from '@/lib/api';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

describe('importContentType', () => {
  it('takes a type the backend accepts as it is', () => {
    expect(importContentType('application/pdf', 'plan.pdf')).toBe('application/pdf');
    expect(importContentType(XLSX, 'plan.xlsx')).toBe(XLSX);
    expect(importContentType('image/png', 'photo.png')).toBe('image/png');
  });

  it('reads the other names CSV and JPEG go by', () => {
    expect(importContentType('text/comma-separated-values', 'plan.csv')).toBe('text/csv');
    expect(importContentType('text/csv; charset=utf-8', 'plan.csv')).toBe('text/csv');
    expect(importContentType('image/jpg', 'photo.jpg')).toBe('image/jpeg');
  });

  it('goes by the name when the type is missing or vague', () => {
    expect(importContentType(undefined, 'Week 1.PDF')).toBe('application/pdf');
    expect(importContentType('application/octet-stream', 'plan.xlsx')).toBe(XLSX);
    expect(importContentType('', 'scan.jpeg')).toBe('image/jpeg');
  });

  it('treats a CSV that Windows calls an Excel file as a CSV', () => {
    expect(importContentType('application/vnd.ms-excel', 'plan.csv')).toBe('text/csv');
  });

  it('refuses what the backend can’t read', () => {
    expect(importContentType('application/vnd.ms-excel', 'plan.xls')).toBeNull();
    expect(importContentType('application/msword', 'plan.doc')).toBeNull();
    expect(importContentType('image/heic', 'photo.heic')).toBeNull();
    expect(importContentType(undefined, 'no-extension')).toBeNull();
  });
});

describe('checkImportFile', () => {
  it('passes a readable file under the limit', () => {
    expect(checkImportFile({ mimeType: 'text/csv', name: 'plan.csv', size: 1200 })).toEqual({
      ok: true,
      contentType: 'text/csv',
    });
  });

  it('lets an unknown size through, since the server checks it', () => {
    expect(checkImportFile({ name: 'plan.pdf' })).toEqual({ ok: true, contentType: 'application/pdf' });
  });

  it('turns away a file over 10 MB, and points at the manual path', () => {
    const result = checkImportFile({ mimeType: 'application/pdf', name: 'plan.pdf', size: MAX_IMPORT_BYTES + 1 });
    expect(result).toEqual({ ok: false, message: TOO_LARGE_IMPORT_MESSAGE });
    expect(TOO_LARGE_IMPORT_MESSAGE).toContain('by hand');
  });

  it('accepts exactly 10 MB', () => {
    expect(checkImportFile({ mimeType: 'application/pdf', name: 'plan.pdf', size: MAX_IMPORT_BYTES }).ok).toBe(true);
  });

  it('names what it can read when it can’t read this one', () => {
    expect(checkImportFile({ mimeType: 'application/zip', name: 'plan.zip', size: 10 })).toEqual({
      ok: false,
      message: UNSUPPORTED_IMPORT_MESSAGE,
    });
    expect(UNSUPPORTED_IMPORT_MESSAGE).toMatch(/PDF.*photo.*\.xlsx.*CSV/);
  });
});

describe('daysFromDraft', () => {
  const draft: PlanDraft = {
    type: 'WORKOUT',
    title: 'Push pull',
    focus: '',
    summary: '',
    difficulty: '',
    cycleLengthDays: 2,
    days: [
      {
        label: 'Push',
        isRestDay: false,
        duration: '45 min',
        calories: '',
        exercises: [{ name: 'Bench press', note: '', sets: '4', reps: '8', rest: '90s' }],
        meals: [],
      },
      { label: 'Rest', isRestDay: true, duration: '', calories: '', exercises: [], meals: [] },
    ],
    warnings: [],
  };

  it('keeps every value and gives each row its own new id', () => {
    let count = 0;
    const days = daysFromDraft(draft, () => `id-${(count += 1)}`);
    expect(days).toEqual([
      {
        key: 'id-1',
        label: 'Push',
        isRestDay: false,
        duration: '45 min',
        calories: '',
        exercises: [{ rowId: 'id-2', name: 'Bench press', note: '', sets: '4', reps: '8', rest: '90s' }],
        meals: [],
      },
      { key: 'id-3', label: 'Rest', isRestDay: true, duration: '', calories: '', exercises: [], meals: [] },
    ]);
  });

  it('never carries a plan id, so nothing ties to an old check-in', () => {
    const days = daysFromDraft(draft, () => 'x');
    for (const row of days.flatMap((day) => day.exercises)) expect(row).not.toHaveProperty('id');
  });

  it('has no rest days on a diet plan', () => {
    const diet: PlanDraft = {
      ...draft,
      type: 'DIET',
      days: [{ label: '', isRestDay: true, duration: '', calories: '', exercises: [], meals: [{ label: 'Poha' }] }],
    };
    const [day] = daysFromDraft(diet, () => 'x');
    expect(day?.isRestDay).toBe(false);
    expect(day?.meals).toEqual([{ rowId: 'x', label: 'Poha' }]);
  });
});
