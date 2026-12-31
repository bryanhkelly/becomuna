import type { paths } from '@becomuna/sdk';

export const writingHelpPath =
  '/api/v1/organizations/{organizationId}/writing-help' as const;
type Requests = paths[`${typeof writingHelpPath}/requests`]['post'];
export type WritingAsk = NonNullable<
  Requests['requestBody']
>['content']['application/json'];
export type WritingDraft =
  Requests['responses'][200]['content']['application/json'];

export const providerNames: Readonly<Record<string, string>> = {
  gloo: 'Gloo',
  openai: 'OpenAI',
};

/** Why there is no draft, and what the person can do about it. */
export const writingFailures = {
  names_a_person:
    'This names someone who learns here, has applied, or belongs to their family, so nothing was sent. Take the name out and ask again.',
  refused:
    'The AI provider would not write this. Change what you ask for, or write it yourself.',
  busy: 'The AI provider is busy or its budget is used up. Try again later, or write it yourself.',
  unusable:
    'What came back could not be used, so it is not shown. Ask again, or ask for one part.',
  unavailable:
    'The AI provider could not be reached. Try again later, or write it yourself.',
  uncertain:
    'It is not clear whether the AI provider finished. Nothing in your form changed. You can ask again.',
} as const as Readonly<Record<string, string>> & { uncertain: string };

/** The lines of a list a draft wrote, without its bullets. */
export const listDraft = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim())
    .filter(Boolean);

/** Sections of a program's page that a draft can fill. */
export const pageSections = [
  { name: 'outcomes', heading: 'What you will learn' },
  { name: 'requirements', heading: 'What you need' },
] as const;

interface PageSection {
  heading: string;
  body: string;
}
const same = (one: string, other: string) =>
  one.trim().toLowerCase() === other.toLowerCase();

export const pageSection = (
  sections: readonly PageSection[],
  heading: string,
): string => sections.find((item) => same(item.heading, heading))?.body ?? '';

/** The page's sections with this one filled, added at the end when new. */
export const withPageSection = (
  sections: readonly PageSection[],
  heading: string,
  body: string,
): PageSection[] =>
  sections.some((item) => same(item.heading, heading))
    ? sections.map((item) =>
        same(item.heading, heading) ? { ...item, body } : item,
      )
    : [...sections, { heading, body }];
