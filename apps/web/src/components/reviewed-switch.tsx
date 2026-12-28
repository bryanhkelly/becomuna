import { formText, OperationForm } from './operation-form.js';

export type SwitchReview = {
  enabled: boolean;
  reviewerName?: string;
  reviewerRole?: string;
  reviewedOn?: string;
  idempotencyKey: string;
};

/** Turns something on with who reviewed it and when, or off at any time. */
export function ReviewedSwitch({
  name,
  on,
  save,
  refresh,
}: {
  /** What is turned on or off, as it reads mid-sentence. */
  name: string;
  on: boolean;
  save: (review: SwitchReview) => Promise<unknown>;
  refresh: () => Promise<void>;
}) {
  if (on)
    return (
      <OperationForm
        compact
        fields={[]}
        submitLabel={`Turn ${name} off`}
        submitTone="danger"
        onSubmit={(values) =>
          save({
            enabled: false,
            idempotencyKey: formText(values['idempotencyKey']),
          })
        }
        onSuccess={refresh}
      />
    );
  return (
    <OperationForm
      fields={[
        { name: 'reviewerName', label: 'Who reviewed it', required: true },
        {
          name: 'reviewerRole',
          label: 'Their role or qualification',
          required: true,
        },
        {
          name: 'reviewedOn',
          label: 'Date reviewed (YYYY-MM-DD)',
          required: true,
          validate: (value) =>
            /^\d{4}-\d{2}-\d{2}$/.test(formText(value))
              ? undefined
              : 'Enter the date as YYYY-MM-DD.',
        },
      ]}
      submitLabel={`Turn ${name} on`}
      onSubmit={(values) =>
        save({
          enabled: true,
          reviewerName: formText(values['reviewerName']).trim(),
          reviewerRole: formText(values['reviewerRole']).trim(),
          reviewedOn: formText(values['reviewedOn']),
          idempotencyKey: formText(values['idempotencyKey']),
        })
      }
      onSuccess={refresh}
    />
  );
}
