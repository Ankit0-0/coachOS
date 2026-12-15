import type { PlanDraft, UploadContentType } from '@/lib/api';

/** The backend refuses anything larger (features/plan-import/service.ts). */
export const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * What the picker offers. CSV goes by several names depending on the phone and
 * the app that saved it; `application/vnd.ms-excel` also lets an old .xls
 * through, which the extension check then turns away with a clear message.
 */
export const IMPORT_PICKER_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  XLSX,
  'text/csv',
  'text/comma-separated-values',
  'application/csv',
  'application/vnd.ms-excel',
];

export const UNSUPPORTED_IMPORT_MESSAGE =
  'That kind of file can’t be read. Use a PDF, a photo, an Excel sheet (.xlsx) or a CSV, or fill the plan in by hand.';

export const TOO_LARGE_IMPORT_MESSAGE = 'That file is over 10 MB. Try a smaller one, or fill the plan in by hand.';

const BY_MIME_TYPE: Record<string, UploadContentType> = {
  'application/pdf': 'application/pdf',
  'image/jpeg': 'image/jpeg',
  'image/jpg': 'image/jpeg',
  'image/png': 'image/png',
  'image/webp': 'image/webp',
  [XLSX]: XLSX,
  'text/csv': 'text/csv',
  'text/comma-separated-values': 'text/csv',
  'application/csv': 'text/csv',
};

const BY_EXTENSION: Record<string, UploadContentType> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  xlsx: XLSX,
  csv: 'text/csv',
};

/** The type to upload a picked file as, or null when it can't be read. The name decides when the type is vague. */
export function importContentType(mimeType: string | undefined, name: string): UploadContentType | null {
  const reported = BY_MIME_TYPE[(mimeType ?? '').toLowerCase().split(';')[0]?.trim() ?? ''];
  if (reported) return reported;

  const lower = name.toLowerCase();
  const dot = lower.lastIndexOf('.');
  return dot === -1 ? null : (BY_EXTENSION[lower.slice(dot + 1)] ?? null);
}

export type ImportFileCheck = { ok: true; contentType: UploadContentType } | { ok: false; message: string };

/** Whether a picked file is worth uploading. An unknown size goes through: the server checks it too. */
export function checkImportFile(file: { mimeType?: string; name: string; size?: number }): ImportFileCheck {
  const contentType = importContentType(file.mimeType, file.name);
  if (!contentType) return { ok: false, message: UNSUPPORTED_IMPORT_MESSAGE };
  if (file.size !== undefined && file.size > MAX_IMPORT_BYTES) return { ok: false, message: TOO_LARGE_IMPORT_MESSAGE };
  return { ok: true, contentType };
}

/** One builder day made from the draft. Lists can be empty: the builder adds its blank row. */
export type ImportedDay = {
  key: string;
  label: string;
  isRestDay: boolean;
  duration: string;
  calories: string;
  exercises: { rowId: string; name: string; note: string; sets: string; reps: string; rest: string }[];
  meals: { rowId: string; label: string }[];
};

/** The draft's days as builder rows. Rows get fresh row ids and no plan ids, so every item is new on save. */
export function daysFromDraft(draft: PlanDraft, newRowId: () => string): ImportedDay[] {
  return draft.days.map((day) => ({
    key: newRowId(),
    label: day.label,
    isRestDay: draft.type === 'WORKOUT' && day.isRestDay,
    duration: day.duration,
    calories: day.calories,
    exercises: day.exercises.map((exercise) => ({
      rowId: newRowId(),
      name: exercise.name,
      note: exercise.note,
      sets: exercise.sets,
      reps: exercise.reps,
      rest: exercise.rest,
    })),
    meals: day.meals.map((meal) => ({ rowId: newRowId(), label: meal.label })),
  }));
}
