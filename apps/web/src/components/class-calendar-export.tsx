import { Button, Notice } from '@becomuna/brentwood';
import { exportClassCalendar } from '@becomuna/sdk';
import { useState } from 'react';
import { useApiContext } from '../lib/api-context.js';
import { saveCalendarFile } from '../lib/calendar-download.js';
import { observeSessionResponse } from '../lib/session-ended.js';

/**
 * Download the class's scheduled sessions as an .ics snapshot through the
 * SDK's authenticated class export. Nothing is sent to a calendar provider,
 * and later schedule changes need a new download.
 */
export function ClassCalendarExport({ classId }: { classId: string }) {
  const { context } = useApiContext();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  async function download() {
    setPending(true);
    setError(undefined);
    try {
      const file = await exportClassCalendar(
        {
          baseUrl: context.baseUrl.replace(/\/$/, ''),
          accessToken: () => context.accessToken || undefined,
          onResponse: observeSessionResponse,
        },
        {
          classId,
          ...(context.organizationId
            ? { organizationId: context.organizationId }
            : {}),
          ...(context.organizationId && context.operationId
            ? { operationId: context.operationId }
            : {}),
        },
      );
      saveCalendarFile(file.filename, file.content);
    } catch (cause) {
      setError(
        cause instanceof Error &&
          cause.message === 'Calendar export is too large'
          ? 'This class has more than 500 sessions, too many for one calendar file.'
          : 'The class calendar could not be downloaded. Try again.',
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        loading={pending}
        disabled={pending}
        onClick={() => void download()}
      >
        Add schedule to calendar
      </Button>
      {error ? (
        <Notice tone="danger" announcement="assertive">
          {error}
        </Notice>
      ) : null}
    </>
  );
}
