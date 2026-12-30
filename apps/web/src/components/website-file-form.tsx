import {
  Button,
  Field,
  FileSelectionField,
  Inline,
  Notice,
  Panel,
  Select,
  Stack,
  Typography,
} from '@becomuna/brentwood';
import { useRef, useState } from 'react';
import { WebsiteContent } from './website-content.js';
import { unwrap } from '../lib/api.js';
import { commandState } from '../lib/page-state.js';
import { saveWebsiteRevision } from '../lib/save-website-revision.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import {
  parseBrandFile,
  parseWebsiteFile,
  websiteFileMaximumBytes,
} from '../lib/website-file.js';
import { designPackKind } from '../lib/website-studio.js';

type SiteScope = {
  organizationId: string;
  operationId: string;
  siteId: string;
};

type Checked = {
  website: ReturnType<typeof parseWebsiteFile>;
  brandTokens: Record<string, unknown>;
  rendering: Record<string, unknown>;
};

async function read(file: File, label: string) {
  if (file.size < 1 || file.size > websiteFileMaximumBytes) {
    throw new Error(`Choose a ${label} file up to 512 KB.`);
  }
  return file.text();
}

/**
 * Save a complete website from its files. The API's pinned renderer draws the
 * exact files first; only what was drawn can be saved, and saving publishes
 * nothing.
 */
export function WebsiteFileForm({
  scope,
  designs,
  websiteId,
  websiteName,
  latest,
  onSaved,
  refresh,
}: {
  scope: SiteScope;
  designs: readonly { id: string; name: string }[];
  websiteId: string;
  websiteName: string;
  latest?:
    | {
        templateVersionId: string;
        brandVersionId: string;
        brandTokens: Record<string, unknown>;
      }
    | undefined;
  onSaved: (websiteId: string) => void;
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client } = useScopedSdk();
  const [websiteFile, setWebsiteFile] = useState<File | null>(null);
  const [brandFile, setBrandFile] = useState<File | null>(null);
  const [chosenDesign, setChosenDesign] = useState('');
  const [checked, setChecked] = useState<Checked>();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const attempt = useRef(0);
  const save = useSdkMutation<{ websiteId: string; revisionId: string }>();
  const designId =
    chosenDesign ||
    designs.find((design) => design.id === latest?.templateVersionId)?.id ||
    designs[0]?.id ||
    '';

  // What was drawn no longer matches the choices, so it can't be saved.
  function change(apply: () => void) {
    attempt.current += 1;
    apply();
    setChecked(undefined);
    setChecking(false);
    setError('');
  }

  async function check() {
    if (!websiteFile) return;
    const current = ++attempt.current;
    setChecking(true);
    setChecked(undefined);
    setError('');
    try {
      const website = parseWebsiteFile(await read(websiteFile, 'website'));
      const brandTokens = brandFile
        ? parseBrandFile(await read(brandFile, 'brand'))
        : latest?.brandTokens;
      if (!brandTokens) throw new Error('Choose a brand file.');
      const rendering = unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/website-draft-renderings',
          {
            headers: { 'x-becomuna-organization': scope.organizationId },
            params: { path: scope },
            body: {
              templateVersionId: designId,
              brandTokens,
              content: website.content,
            },
          },
        ),
      );
      if (attempt.current === current)
        setChecked({ website, brandTokens, rendering });
    } catch (caught) {
      if (attempt.current === current)
        setError(
          caught instanceof Error
            ? caught.message
            : 'This website could not be drawn.',
        );
    } finally {
      if (attempt.current === current) setChecking(false);
    }
  }

  const onSave = (draft: Checked) =>
    void save.execute(
      (idempotencyKey) =>
        saveWebsiteRevision(
          client,
          scope,
          {
            websiteId,
            websiteName: websiteName || draft.website.name,
            templateVersionId: designId,
            brand: () => draft.brandTokens,
            content: () => draft.website.content,
            latest,
          },
          idempotencyKey,
        ),
      {
        intent: JSON.stringify([
          websiteId,
          designId,
          draft.brandTokens,
          draft.website.content,
        ]),
        onAccepted: (result) => {
          setChecked(undefined);
          setWebsiteFile(null);
          setBrandFile(null);
          onSaved(result.websiteId);
        },
        refresh,
      },
    );
  const state = commandState(save, 'Website revision saved.');
  const busy = checking || state.kind === 'pending';

  return (
    <Panel
      title="Website file"
      description="Save a complete website prepared as a file, with any number of pages. Saving does not publish it."
    >
      <Stack>
        <FileSelectionField
          label="Website file"
          accept="application/json,.json"
          file={websiteFile}
          disabled={busy}
          required
          onChange={(file) => change(() => setWebsiteFile(file))}
        />
        <FileSelectionField
          label={latest ? 'Brand file (optional)' : 'Brand file'}
          accept="application/json,.json"
          file={brandFile}
          disabled={busy}
          required={!latest}
          {...(latest
            ? { description: 'Leave empty to keep the current brand.' }
            : {})}
          onChange={(file) => change(() => setBrandFile(file))}
        />
        <Field label="Design" required>
          <Select
            value={designId}
            disabled={busy}
            onChange={(event) => {
              const { value } = event.target;
              change(() => setChosenDesign(value));
            }}
          >
            {designs.map((design) => (
              <option key={design.id} value={design.id}>
                {design.name}
              </option>
            ))}
          </Select>
        </Field>
        <Inline>
          <Button
            type="button"
            variant="outline"
            disabled={busy || !websiteFile || (!brandFile && !latest)}
            loading={checking}
            onClick={() => void check()}
          >
            Check and preview
          </Button>
          <Button
            type="button"
            disabled={busy || !checked}
            loading={state.kind === 'pending'}
            onClick={() => {
              if (checked) onSave(checked);
            }}
          >
            Save website revision
          </Button>
        </Inline>
        {error ? <Notice tone="danger">{error}</Notice> : null}
        {state.kind === 'accepted' || state.kind === 'failed' ? (
          <Notice tone={state.kind === 'failed' ? 'danger' : 'success'}>
            {state.detail}
          </Notice>
        ) : null}
        {checked ? (
          <>
            <Typography as="p">
              {checked.website.name}: {checked.website.pageCount} pages.
            </Typography>
            {checked.website.notice ? (
              <Notice tone="attention">
                Every page will show this notice: {checked.website.notice}
              </Notice>
            ) : null}
            <WebsiteContent
              content={{ renderedWebsite: checked.rendering }}
              brandTokens={checked.brandTokens}
              templateContract={{ kind: designPackKind }}
              media={[]}
            />
          </>
        ) : null}
      </Stack>
    </Panel>
  );
}
