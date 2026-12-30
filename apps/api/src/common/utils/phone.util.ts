/**
 * Canonical phone normalizer shared across login, registration, and backfill.
 * Strips formatting and defaults 10-digit local numbers without a '+' prefix to '+91'.
 */
export function normalizeMobile(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('[')) return null;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return null;

  if (trimmed.startsWith('+')) {
    return `+${digits}`;
  }
  if (digits.length === 10) {
    return `+91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return `+91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+${digits}`;
  }
  return `+${digits}`;
}

export function looksLikeAdminLoginId(raw: string): boolean {
  return /^VIMS-ADM-\d+$/i.test(raw.trim());
}
