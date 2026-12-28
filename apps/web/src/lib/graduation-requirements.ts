export type GraduationRequirement = {
  title: string;
  subject?: string;
  credits?: string;
};

const TOTAL = 'Total credits';

/** One requirement on each line, as staff type them. */
export function formatGraduationRequirements(
  items: readonly {
    title: string;
    subject: string | null;
    credits: string | null;
  }[],
): string {
  return items
    .map(({ title, subject, credits }) => {
      if (!credits) return title;
      const name =
        !subject || subject === title ? title : `${title} = ${subject}`;
      return `${name}, ${credits}`;
    })
    .join('\n');
}

/**
 * Reads "English, 4" as credits in that subject, "Total credits, 24" as every
 * credit, and a line without a number as something staff confirm. "Language
 * arts = English, 4" shows a different name. Says what is wrong with the first
 * bad line.
 */
export function parseGraduationRequirements(
  text: string,
): { items: GraduationRequirement[] } | { error: string } {
  const items: GraduationRequirement[] = [];
  const titles = new Set<string>();
  const counted = new Set<string>();
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const match = /^(.*?)\s*[,\t]\s*(\d+(?:\.\d+)?)$/.exec(line);
    const [name = '', subjectName] = (match?.[1] ?? line)
      .split(/\s=\s/, 2)
      .map((part) => part.trim());
    const credits = match?.[2];
    const total = name.toLowerCase() === TOTAL.toLowerCase();
    const title = total ? TOTAL : name;
    if (!title || title.length > 200)
      return { error: `Give "${line.slice(0, 60)}" a name.` };
    if (
      credits !== undefined &&
      (!/^\d{1,4}(\.\d{1,3})?$/.test(credits) ||
        Number(credits) <= 0 ||
        Number(credits) > 1000)
    )
      return { error: `Use a number of credits up to 1000 for ${title}.` };
    if (total && !credits)
      return { error: 'Write how many credits in total, such as 24.' };
    if (titles.has(title.toLowerCase()))
      return { error: `${title} is listed twice.` };
    titles.add(title.toLowerCase());
    if (!credits) {
      items.push({ title });
      continue;
    }
    const subject = total ? undefined : subjectName || title;
    if (subject && subject.length > 120)
      return { error: `Shorten the subject for ${title}.` };
    const key = subject?.toLowerCase() ?? '';
    if (counted.has(key))
      return { error: `Credits in ${subject ?? 'total'} are counted twice.` };
    counted.add(key);
    items.push({ title, credits, ...(subject ? { subject } : {}) });
  }
  if (!items.length) return { error: 'Write at least one requirement.' };
  return items.length > 60
    ? { error: 'List up to 60 requirements.' }
    : { items };
}
