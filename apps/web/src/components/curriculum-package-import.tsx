import {
  Button,
  CheckboxField,
  DocumentUploadField,
  Notice,
  Spinner,
  Stack,
} from '@becomuna/brentwood';
import { useEffect, useRef, useState } from 'react';
import { putToStorage } from '../lib/api.js';
import {
  readCurriculumPackage,
  type CurriculumPackage,
} from '../lib/curriculum-package.js';
import {
  checkCurriculumPlan,
  importCurriculumPackage,
  type CurriculumPlanCheck,
} from '../lib/curriculum-plan-import.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { counted, PackageCheckResult } from './curriculum-package-check.js';
import { MutationNotice } from './mutation-notice.js';

interface CheckedPackage {
  source: CurriculumPackage;
  check: CurriculumPlanCheck;
  attemptId: string;
}

/** Choose a package, see everything wrong with it, then import it in one go. */
export function CurriculumPackageImport({
  onStart,
  onImported,
  refresh,
}: {
  onStart: () => void;
  onImported: (importId: string) => void;
  refresh: (importId: string) => Promise<void>;
}) {
  const { client, organizationHeaders, operationId } = useScopedSdk();
  const [file, setFile] = useState<File | null>(null);
  const [checked, setChecked] = useState<CheckedPackage | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [step, setStep] = useState('');
  const latest = useRef(0);
  const imported = useRef('');
  const command =
    useSdkMutation<Awaited<ReturnType<typeof importCurriculumPackage>>>();
  // An answer that arrives after another file was chosen is ignored.
  useEffect(
    () => () => {
      latest.current += 1;
    },
    [operationId],
  );

  async function choose(selected: File | null) {
    const turn = (latest.current += 1);
    setFile(selected);
    setChecked(null);
    setError('');
    setConfirmed(false);
    setChecking(selected !== null);
    command.reset();
    onStart();
    if (!selected) return;
    try {
      const source = await readCurriculumPackage(selected);
      const check = await checkCurriculumPlan(client, organizationHeaders, {
        operationId,
        plan: source.plan,
      });
      if (turn !== latest.current) return;
      setChecked({ source, check, attemptId: crypto.randomUUID() });
    } catch (caught) {
      if (turn !== latest.current) return;
      setError(
        caught instanceof Error
          ? caught.message
          : 'The file could not be checked.',
      );
    } finally {
      if (turn === latest.current) setChecking(false);
    }
  }

  const ready =
    checked !== null &&
    checked.check.valid &&
    checked.source.problems.length === 0;
  const replay = checked?.check.disposition === 'replay';
  const nothingToDo = replay && checked.source.files.length === 0;
  const result = command.result;
  return (
    <Stack>
      <DocumentUploadField
        label="Curriculum package"
        file={file}
        accept=".zip,.json,application/zip,application/json"
        fileDescription="A zip file with the plan and its files, or a plan on its own as JSON. It is checked before anything is imported."
        disabled={!operationId || checking || command.pending}
        onFileChange={(selected) => void choose(selected)}
      />
      {!operationId ? <p>Choose a school or program first.</p> : null}
      {checking ? <Spinner label="Checking the package." /> : null}
      {error ? (
        <Notice tone="danger" announcement="assertive">
          {error}{' '}
          <Button type="button" onClick={() => void choose(file)}>
            Check again
          </Button>
        </Notice>
      ) : null}
      {checked ? <PackageCheckResult {...checked} /> : null}
      {ready && !nothingToDo && !command.accepted ? (
        <>
          <CheckboxField
            label={
              checked.source.files.length
                ? 'My organization has the right to use this plan and these files for instruction.'
                : 'My organization has the right to use this plan for instruction.'
            }
            checked={confirmed}
            disabled={command.pending}
            onChange={(event) => setConfirmed(event.target.checked)}
          />
          <Button
            type="button"
            disabled={!confirmed || command.pending}
            loading={command.pending}
            onClick={() =>
              void command.execute(
                () =>
                  importCurriculumPackage(client, organizationHeaders, {
                    operationId,
                    source: checked.source,
                    importId: checked.check.importId,
                    attemptId: checked.attemptId,
                    transfer: putToStorage,
                    onStep: setStep,
                    onImported: (importId) => {
                      imported.current = importId;
                      // Show the drafts even if a file then fails to load.
                      void refresh(importId);
                    },
                  }),
                {
                  intent: checked.attemptId,
                  onAccepted: ({ importId }) => onImported(importId),
                  refresh: [() => refresh(imported.current)],
                },
              )
            }
          >
            {replay ? 'Load the missing files' : 'Import'}
          </Button>
          {command.pending && step ? <Spinner label={step} /> : null}
        </>
      ) : null}
      <MutationNotice
        error={command.error}
        refreshError={command.refreshError}
        accepted={
          command.accepted && result
            ? [
                replay ? 'The plan is open below.' : 'Course drafts created.',
                result.loaded
                  ? `${counted(result.loaded, 'file')} loaded.`
                  : '',
                result.skipped
                  ? `${counted(result.skipped, 'file')} already loaded or not loadable, so left as they were.`
                  : '',
                'Review the courses below.',
              ]
                .filter(Boolean)
                .join(' ')
            : undefined
        }
      />
    </Stack>
  );
}
