/** Research typography specimens → font stacks (reference preview only). */

const BRAND_FONT_STACKS = {
  'formal-serif': ['Libre Baskerville', 'Libre Franklin'],
  'neutral-sans': ['Inter', 'Inter'],
  'humanist-sans': ['Nunito Sans', 'Nunito'],
  'expressive-display': ['Fredoka', 'Inter'],
  'editorial-serif': ['Newsreader', 'Inter'],
  'professional-sans': ['IBM Plex Sans', 'IBM Plex Sans'],
};

export function resolveFontStacks(packSkin, brand) {
  const stack = brand?.typography && Object.hasOwn(BRAND_FONT_STACKS, brand.typography) ? BRAND_FONT_STACKS[brand.typography] : null;
  if (!stack) return packSkin.fonts;
  // Keep the pack display face so the eleven designs stay distinct under one brand.
  return [packSkin.fonts[0], stack[1] ?? stack[0]];
}