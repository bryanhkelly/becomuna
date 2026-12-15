/** Client-side brand validation before posting to the canonical brand API. */
function bounded(value: unknown, maximum: number, label: string): string {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    [...value.trim()].length > maximum ||
    !value.isWellFormed() ||
    value.includes('\0')
  ) {
    throw new Error(label + ' must contain 1–' + maximum + ' characters.');
  }
  return value.trim();
}

export function isVersionedWebsiteTemplate(contract: Record<string, unknown>) {
  return contract['kind'] === 'becomuna-website-pack/v1';
}

export function buildVersionedBrand(values: Readonly<Record<string, unknown>>) {
  const color = (name: string) => {
    const result = bounded(values[name], 7, name);
    if (!/^#[0-9a-f]{6}$/i.test(result)) {
      throw new Error('Enter a six-digit hexadecimal ' + name + ' color.');
    }
    return result.toLowerCase();
  };
  const font = values['font'];
  if (font !== 'serif' && font !== 'sans') throw new Error('Select a font.');
  const brand = {
    primary: color('primary'),
    surface: color('surface'),
    ink: color('ink'),
    font,
  };
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((index) => {
      const c = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  for (const foreground of [brand.ink, brand.primary]) {
    const colors = [luminance(foreground), luminance(brand.surface)];
    if ((Math.max(...colors) + 0.05) / (Math.min(...colors) + 0.05) < 4.5) {
      throw new Error(
        'Text and primary color must contrast with the surface by at least 4.5:1.',
      );
    }
  }
  return brand;
}
