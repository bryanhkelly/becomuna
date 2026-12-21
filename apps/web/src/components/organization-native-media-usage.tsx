import {
  Button,
  Field,
  Notice,
  NumberField,
  RecordFacts,
} from '@becomuna/brentwood';
import { useState } from 'react';

export interface NativeMediaUsage {
  periodStart: string;
  periodEnd: string;
  usedMinutes: number;
  monthlyParticipantMinutes: number | null;
  state: 'none' | 'within' | 'warning' | 'reached';
  revision: number;
}

const minutes = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });

function monthOf(value: string) {
  return new Date(value).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** This month's participant minutes and the organization's monthly cap:
 * a warning from 80%, and new joins refused once it is reached. */
export function OrganizationNativeMediaUsage({
  usage,
  pending,
  onSetCap,
}: {
  usage: NativeMediaUsage;
  pending: boolean;
  onSetCap: (minutes: number | null) => void;
}) {
  const [draft, setDraft] = useState(
    usage.monthlyParticipantMinutes === null
      ? ''
      : String(usage.monthlyParticipantMinutes),
  );
  const parsed = Number(draft);
  const valid =
    draft.trim() !== '' &&
    Number.isInteger(parsed) &&
    parsed >= 1 &&
    parsed <= 100_000_000;
  const cap = usage.monthlyParticipantMinutes;

  return (
    <div className="page-stack">
      <RecordFacts
        columns={2}
        items={[
          {
            id: 'used',
            label: `Used in ${monthOf(usage.periodStart)}`,
            value: `${minutes.format(usage.usedMinutes)} participant minutes`,
          },
          {
            id: 'cap',
            label: 'Monthly limit',
            value:
              cap === null
                ? 'No limit'
                : `${minutes.format(cap)} participant minutes`,
          },
        ]}
      />
      {usage.state === 'warning' ? (
        <Notice tone="attention">
          This organization has used at least 80% of its online video minutes
          for the month.
        </Notice>
      ) : null}
      {usage.state === 'reached' ? (
        <Notice tone="danger">
          This organization has used its online video minutes for the month.
          Nobody new can join a video room until next month or until the limit
          is raised. People already connected stay connected.
        </Notice>
      ) : null}
      <Field
        label="Monthly limit in participant minutes"
        description="Each person counts for each minute they are connected. Months follow UTC."
      >
        <NumberField
          value={draft}
          onValueChange={setDraft}
          min={1}
          max={100_000_000}
          step={100}
        />
      </Field>
      <div className="action-row">
        <Button
          type="button"
          loading={pending}
          disabled={pending || !valid || parsed === cap}
          onClick={() => onSetCap(parsed)}
        >
          Save limit
        </Button>
        {cap !== null ? (
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => {
              setDraft('');
              onSetCap(null);
            }}
          >
            Remove limit
          </Button>
        ) : null}
      </div>
    </div>
  );
}
