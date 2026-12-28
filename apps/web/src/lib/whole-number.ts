/** Whether a form value is a whole number within the bounds. */
export function wholeBetween(value: unknown, min: number, max: number) {
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max;
}
