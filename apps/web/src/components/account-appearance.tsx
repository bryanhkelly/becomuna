import {
  Button,
  Field,
  Notice,
  Panel,
  Select,
  Stack,
  Switch,
} from '@becomuna/brentwood';
import { useEffect, useState } from 'react';
import {
  accountDensity,
  useAccountPreferences,
} from '../lib/account-preferences-context.js';
import { useDeviceAppearance } from '../lib/device-appearance-context.js';
import { isDensity, isTheme } from '../lib/device-appearance.js';

export function AccountAppearance() {
  const { appearance, save } = useDeviceAppearance();
  const { preferences, update } = useAccountPreferences();
  const synced = preferences?.syncAppearance ?? false;
  const [draft, setDraft] = useState(appearance);
  const [sync, setSync] = useState(synced);
  const [feedback, setFeedback] = useState<'saved' | 'failed'>();
  useEffect(() => setSync(synced), [synced]);
  const dirty =
    draft.theme !== appearance.theme ||
    draft.density !== appearance.density ||
    sync !== synced;

  async function submit() {
    if (!save(draft)) {
      setFeedback('failed');
      return;
    }
    try {
      // Saved to the account only when it follows the person to every device.
      if (sync)
        await update({
          appearance: {
            theme: draft.theme,
            density: accountDensity(draft.density),
          },
          syncAppearance: true,
        });
      else if (synced) await update({ syncAppearance: false });
      setFeedback('saved');
    } catch {
      setFeedback('failed');
    }
  }

  return (
    <Panel
      title="Appearance"
      description="Choose how Becomuna looks for your account."
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Stack>
          <Field label="Theme">
            <Select
              value={draft.theme}
              onChange={(event) => {
                const value = event.target.value;
                if (isTheme(value)) {
                  setDraft((current) => ({ ...current, theme: value }));
                  setFeedback(undefined);
                }
              }}
            >
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </Select>
          </Field>
          <Field label="Display density">
            <Select
              value={draft.density}
              onChange={(event) => {
                const value = event.target.value;
                if (isDensity(value)) {
                  setDraft((current) => ({ ...current, density: value }));
                  setFeedback(undefined);
                }
              }}
            >
              <option value="standard">Standard</option>
              <option value="compact">Compact</option>
            </Select>
          </Field>
          <Field
            label="Use on all my devices"
            description="Save these choices to your account. Otherwise they apply only to this browser."
          >
            <Switch
              checked={sync}
              disabled={!preferences}
              onChange={(event) => {
                setSync(event.target.checked);
                setFeedback(undefined);
              }}
            />
          </Field>
          <Button type="submit" disabled={!dirty}>
            Save appearance
          </Button>
          {feedback === 'saved' ? (
            <Notice tone="success">
              {sync
                ? 'Appearance saved to your account.'
                : 'Appearance saved on this browser.'}
            </Notice>
          ) : feedback === 'failed' ? (
            <Notice tone="danger" announcement="assertive">
              Appearance could not be saved. Check your connection and browser
              storage settings.
            </Notice>
          ) : null}
        </Stack>
      </form>
    </Panel>
  );
}
