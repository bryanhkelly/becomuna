/** Governed color tokens: preserve brand accents, derive accessible functional colors. */
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
export function normalizeColor(value) {
  if (typeof value !== 'string' || !HEX.test(value)) throw new Error('Invalid brand color');
  const h = value.slice(1).toLowerCase();
  return '#' + (h.length === 3 ? [...h].map(c => c + c).join('') : h);
}
function rgb(value) {
  const h = normalizeColor(value).slice(1);
  return [0,2,4].map(i => parseInt(h.slice(i,i+2),16));
}
function luminance(value) {
  return rgb(value).map(c => { const x = c / 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; })
    .reduce((sum, c, i) => sum + c * [.2126,.7152,.0722][i],0);
}
export function contrastRatio(a,b) {
  const x=luminance(a), y=luminance(b);
  return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
export function mixColor(a,b,t) {
  const x=rgb(a), y=rgb(b);
  return '#' + x.map((c,i) => Math.round(c+(y[i]-c)*t).toString(16).padStart(2,'0')).join('');
}
function bestNeutral(bg) {
  return contrastRatio('#000000',bg) >= contrastRatio('#ffffff',bg) ? '#000000' : '#ffffff';
}
export function ensureContrast(fg,bg,target=4.5) {
  if (contrastRatio(fg,bg)>=target) return normalizeColor(fg);
  const end=bestNeutral(bg);
  for (let step=1;step<=100;step++) {
    const candidate=mixColor(fg,end,step/100);
    if (contrastRatio(candidate,bg)>=target) return candidate;
  }
  return end;
}
export function brandColors(brand={}) {
  const c=brand.colors ?? {};
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw new Error('Invalid brand colors');
  for (const value of Object.values(c)) normalizeColor(value);
  const canvas=normalizeColor(c.canvas ?? '#ffffff');
  const ink=ensureContrast(c.ink ?? '#1a1a1a',canvas);
  const accent=normalizeColor(c.accent ?? '#2563eb');
  const muted=ensureContrast(c.muted ?? mixColor(canvas,ink,.65),canvas);
  return {
    canvas,ink,accent,muted,line:normalizeColor(c.line ?? mixColor(canvas,ink,.18)),
    link:ensureContrast(accent,canvas),
    accentInk:ensureContrast(ink,accent),
    focus:ensureContrast(accent,canvas,3),
    controlBorder:ensureContrast(c.line ?? mixColor(canvas,ink,.18),canvas,3),
  };
}
