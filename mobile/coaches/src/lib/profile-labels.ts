/** The server's limits for the lists a coach shows on Explore. */
export const CERTIFICATION_LIMITS = { min: 2, max: 60, maxItems: 10, noun: 'certification' } as const;
export const LANGUAGE_LIMITS = { min: 2, max: 30, maxItems: 6, noun: 'language' } as const;

export type LabelLimits = { min: number; max: number; maxItems: number; noun: string };

/** The list with `input` added, or why it can't be. A repeat, whatever its case, changes nothing. */
export function addLabel(list: string[], input: string, limits: LabelLimits): { list: string[] } | { error: string } {
  const label = input.trim().replace(/\s+/g, ' ');
  if (label.length < limits.min) return { error: `A ${limits.noun} needs at least ${limits.min} characters.` };
  if (label.length > limits.max) return { error: `Keep each ${limits.noun} to ${limits.max} characters or fewer.` };
  if (list.some((item) => item.toLowerCase() === label.toLowerCase())) return { list };
  if (list.length >= limits.maxItems) return { error: `You can list up to ${limits.maxItems}. Remove one to add another.` };
  return { list: [...list, label] };
}

export function removeLabel(list: string[], label: string): string[] {
  return list.filter((item) => item !== label);
}
