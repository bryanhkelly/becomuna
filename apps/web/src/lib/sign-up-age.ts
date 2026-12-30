/** How someone starts an account, by the birth date they give. */
export type SignUpAge = 'child' | 'teen' | 'adult';

function birthday(value: string, years: number): string {
  return `${String(Number(value.slice(0, 4)) + years).padStart(4, '0')}${value.slice(4)}`;
}

/** Under 13 asks a parent; 13 to 17 names one; 18 and over neither. Dates are
 * `YYYY-MM-DD`. Undefined when the date cannot be a birth date. */
export function signUpAge(value: string, today: string): SignUpAge | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value > today) return undefined;
  if (value <= '1900-01-01') return undefined;
  if (birthday(value, 13) > today) return 'child';
  return birthday(value, 18) > today ? 'teen' : 'adult';
}

const key = 'becomuna:sign-up-birth-date';

/** A child's answer is kept until the tab closes, so that going back does not
 * invite a different birthday. */
export function rememberedBirthDate(): string {
  try {
    return globalThis.sessionStorage?.getItem(key) ?? '';
  } catch {
    return '';
  }
}

export function rememberBirthDate(value: string) {
  try {
    globalThis.sessionStorage?.setItem(key, value);
  } catch {
    // Storage is off: the page still works, without remembering.
  }
}
