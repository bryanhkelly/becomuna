/** Preserve exact decimal input instead of rounding monetary values. */
export function positiveDecimal(value: string): string {
  const input = value.trim();
  if (
    !/^[0-9]{1,18}(\.[0-9]{1,6})?$/.test(input) ||
    !/[1-9]/.test(input)
  ) {
    throw new Error('Enter a positive decimal with up to six decimal places.');
  }
  return input;
}

export function currencyCode(value: string): string {
  const code = value.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) {
    throw new Error('Enter a three-letter currency code.');
  }
  return code;
}
