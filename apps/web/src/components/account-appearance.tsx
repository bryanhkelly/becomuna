import {
  Button,
  Field,
  Notice,
  Panel,
  Select,
  Stack,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { useDeviceAppearance } from '../lib/device-appearance-context.js';
import { isDensity, isTheme } from '../lib/device-appearance.js';

export function AccountAppearance() {
  const { appearance, save } = useDeviceAppearance();
  const [draft, setDraft] = useState(appearance);
  const [feedback, setFeedback] = useState<'saved' | 'failed'>();
  const dirty =
    draft.theme !== appearance.theme || draft.density !== appearance.density;

  return (
    <Panel
      title="Appearance"
      description="Choose how the application looks on this browser for your account. These choices do not sync to other devices."
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setFeedback(save(draft) ? 'saved' : 'failed');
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
          <Button type="submit" disabled={!dirty}>
            Save appearance
          </Button>
          {feedback === 'saved' ? (
            <Notice tone="success">Appearance saved on this device.</Notice>
          ) : feedback === 'failed' ? (
            <Notice tone="danger" announcement="assertive">
              Appearance could not be saved. Check your browser storage
              settings.
            </Notice>
          ) : null}
        </Stack>
      </form>
    </Panel>
  );
}
