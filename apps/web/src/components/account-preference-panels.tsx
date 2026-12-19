import {
  Button,
  Field,
  Notice,
  Panel,
  Select,
  Stack,
  Switch,
} from '@becomuna/brentwood';
import { useEffect, useMemo, useState } from 'react';
import { requestErrorMessage } from '../lib/api-error.js';
import {
  useAccountPreferences,
  type AccountPreferences,
} from '../lib/account-preferences-context.js';
import { formatDateTime } from '../lib/format.js';

type Feedback = { tone: 'success' | 'danger'; text: string } | undefined;

function Message({ feedback }: { feedback: Feedback }) {
  return feedback ? (
    <Notice
      tone={feedback.tone}
      announcement={feedback.tone === 'danger' ? 'assertive' : 'polite'}
    >
      {feedback.text}
    </Notice>
  ) : null;
}

/** Regional formats offered; Becomuna's own text is English. */
const locales = [
  ['en-US', 'English (United States)'],
  ['en-GB', 'English (United Kingdom)'],
  ['en-CA', 'English (Canada)'],
  ['en-AU', 'English (Australia)'],
  ['es-US', 'Español (Estados Unidos)'],
  ['es-MX', 'Español (México)'],
  ['es-ES', 'Español (España)'],
  ['fr-CA', 'Français (Canada)'],
  ['fr-FR', 'Français (France)'],
  ['de-DE', 'Deutsch (Deutschland)'],
  ['pt-BR', 'Português (Brasil)'],
  ['zh-CN', '中文（中国）'],
  ['ko-KR', '한국어 (대한민국)'],
  ['vi-VN', 'Tiếng Việt (Việt Nam)'],
  ['tl-PH', 'Filipino (Pilipinas)'],
  ['ar-EG', 'العربية (مصر)'],
] as const;

function timeZones(): string[] {
  try {
    return Intl.supportedValuesOf('timeZone');
  } catch {
    return [Intl.DateTimeFormat().resolvedOptions().timeZone];
  }
}

const dateFormats: [AccountPreferences['dateFormat'], string][] = [
  ['locale', 'Follow the regional format'],
  ['month-day-year', 'Month day, year (Dec 18, 2026)'],
  ['day-month-year', 'Day month year (18 Dec 2026)'],
  ['year-month-day', 'Year month day (2026 Dec 18)'],
];

const hourCycles: [AccountPreferences['hourCycle'], string][] = [
  ['locale', 'Follow the regional format'],
  ['12', '12-hour (2:30 PM)'],
  ['24', '24-hour (14:30)'],
];

function isOneOf<T extends string>(
  options: readonly (readonly [T, string])[],
  value: string,
): value is T {
  return options.some(([id]) => id === value);
}

/** Regional format, time zone, date order and clock for dates and times. */
export function LanguageRegionPanel() {
  const { preferences, error, update, announcement } = useAccountPreferences();
  const device = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zones = useMemo(timeZones, []);
  const [locale, setLocale] = useState('en-US');
  const [timeZone, setTimeZone] = useState('');
  const [dateFormat, setDateFormat] =
    useState<AccountPreferences['dateFormat']>('locale');
  const [hourCycle, setHourCycle] =
    useState<AccountPreferences['hourCycle']>('locale');
  const [pending, setPending] = useState(false);
  // A new format remounts the page; the provider carries the saved message across.
  const [feedback, setFeedback] = useState<Feedback | undefined>(() => {
    const text = announcement.peek();
    return text ? { tone: 'success', text } : undefined;
  });
  useEffect(() => {
    if (announcement.peek()) announcement.set(undefined);
  }, [announcement]);

  useEffect(() => {
    if (!preferences) return;
    setLocale(preferences.locale);
    setTimeZone(preferences.timeZone ?? '');
    setDateFormat(preferences.dateFormat);
    setHourCycle(preferences.hourCycle);
  }, [preferences]);

  async function save() {
    setPending(true);
    setFeedback(undefined);
    announcement.set('Language and region saved.');
    try {
      await update({
        locale,
        timeZone: timeZone || null,
        dateFormat,
        hourCycle,
      });
      setFeedback({ tone: 'success', text: 'Language and region saved.' });
    } catch (cause) {
      announcement.set(undefined);
      setFeedback({
        tone: 'danger',
        text: requestErrorMessage(cause, 'Your choices were not saved.'),
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <Panel
      title="Language & region"
      description="How dates and times are written for you on every device. Becomuna's own text is in English."
    >
      {error ? (
        <Notice tone="danger">
          {requestErrorMessage(error, 'Could not load your preferences.')}
        </Notice>
      ) : null}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Stack>
          <Field label="Regional format">
            <Select
              value={locale}
              onChange={(event) => setLocale(event.target.value)}
            >
              {locales.some(([id]) => id === locale) ? null : (
                <option value={locale}>{locale}</option>
              )}
              {locales.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Time zone"
            description="Times are shown in this zone, wherever you are."
          >
            <Select
              value={timeZone}
              onChange={(event) => setTimeZone(event.target.value)}
            >
              <option value="">This device&apos;s time zone ({device})</option>
              {zones.map((zone) => (
                <option key={zone} value={zone}>
                  {zone.replaceAll('_', ' ')}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Date format">
            <Select
              value={dateFormat}
              onChange={(event) => {
                if (isOneOf(dateFormats, event.target.value))
                  setDateFormat(event.target.value);
              }}
            >
              {dateFormats.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Clock">
            <Select
              value={hourCycle}
              onChange={(event) => {
                if (isOneOf(hourCycles, event.target.value))
                  setHourCycle(event.target.value);
              }}
            >
              {hourCycles.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Button type="submit" disabled={pending || !preferences}>
            {pending ? 'Saving…' : 'Save language and region'}
          </Button>
          <Message feedback={feedback} />
          {preferences?.stored ? (
            <Notice tone="info">Example: {formatDateTime(new Date())}</Notice>
          ) : null}
        </Stack>
      </form>
    </Panel>
  );
}

const accessibilityChoices: [
  keyof AccountPreferences['accessibility'],
  string,
  string,
][] = [
  [
    'reduceMotion',
    'Reduce motion',
    'Turn off animations and smooth scrolling.',
  ],
  [
    'largerText',
    'Larger text',
    'Make text and spacing about an eighth larger.',
  ],
  [
    'highContrast',
    'More contrast',
    'Show secondary text and borders in stronger colors.',
  ],
  [
    'underlineLinks',
    'Underline links',
    'Always underline links so they stand out from text.',
  ],
];

/** Accessibility choices saved to the account and applied on every device. */
export function AccessibilityPanel() {
  const { preferences, error, update } = useAccountPreferences();
  const [pending, setPending] = useState<{
    id: keyof AccountPreferences['accessibility'];
    on: boolean;
  }>();
  const [feedback, setFeedback] = useState<Feedback>();

  async function change(
    id: keyof AccountPreferences['accessibility'],
    on: boolean,
  ) {
    if (!preferences) return;
    // Show the new position at once; the saved value replaces it, or restores it on failure.
    setPending({ id, on });
    setFeedback(undefined);
    try {
      await update({
        accessibility: { ...preferences.accessibility, [id]: on },
      });
      setFeedback({ tone: 'success', text: 'Accessibility choice saved.' });
    } catch (cause) {
      setFeedback({
        tone: 'danger',
        text: requestErrorMessage(cause, 'Your choice was not saved.'),
      });
    } finally {
      setPending(undefined);
    }
  }

  return (
    <Panel
      title="Accessibility"
      description="These follow your account to every device. Your device's own accessibility settings still apply."
    >
      <Stack>
        {error ? (
          <Notice tone="danger">
            {requestErrorMessage(error, 'Could not load your preferences.')}
          </Notice>
        ) : null}
        {accessibilityChoices.map(([id, label, description]) => (
          <Field key={id} label={label} description={description}>
            <Switch
              checked={
                pending?.id === id
                  ? pending.on
                  : (preferences?.accessibility[id] ?? false)
              }
              disabled={!preferences || pending !== undefined}
              onChange={(event) => void change(id, event.target.checked)}
            />
          </Field>
        ))}
        <Message feedback={feedback} />
      </Stack>
    </Panel>
  );
}
