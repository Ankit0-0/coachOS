/**
 * Indian mobile numbers: ten digits starting 6–9, written bare or after
 * "+91" / "91", with any spaces, dashes, dots or brackets between groups.
 */
const INDIAN_MOBILE = /^(?:\+?91)?([6-9]\d{9})$/;

/** "+919876543210", or null when it isn't an Indian mobile number. */
export function normalizeIndianMobile(input: string): string | null {
  const compact = input.trim().replace(/[\s\-().]/g, "");
  const match = INDIAN_MOBILE.exec(compact);
  return match ? `+91${match[1]}` : null;
}

/** Profiles store digits only, country code first (as wa.me wants): "919876543210". */
export function profilePhoneDigits(normalized: string): string {
  return normalized.replace(/^\+/, "");
}
