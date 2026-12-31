import {
  Button,
  DirectoryTable,
  EmptyState,
  Notice,
  Panel,
  QueryState,
  Stack,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { queryView } from '../lib/page-state.js';
import {
  reachByProgram,
  sourceName,
  type ProgramReach,
  type ReachSource,
  type ReachTotals,
} from '../lib/prospect-summary.js';
import { useProgramReach } from '../lib/prospects.js';
import { applicationUrl } from '../lib/share.js';
import { sharedProgramLink } from '../lib/visit-origin.js';
import { formatDay } from './enrollment-deferral.js';
import { OperationForm, formText } from './operation-form.js';
import { dateField } from './school-operations.js';
import { ShareLinkActions } from './share-actions.js';

const counts = <
  T extends Pick<ReachTotals, 'visits' | 'asked' | 'applied' | 'enrolled'>,
>(): DirectoryColumn<T>[] => [
  { id: 'visits', title: 'Visits', render: (item) => item.visits },
  { id: 'asked', title: 'Asked', render: (item) => item.asked },
  { id: 'applied', title: 'Applied', render: (item) => item.applied },
  { id: 'enrolled', title: 'Enrolled', render: (item) => item.enrolled },
];

/** Where the visitors of each program page came from, and what they did. */
export function ProgramReachPanel({ operationId }: { operationId: string }) {
  const [period, setPeriod] = useState<{ from: string; to: string } | null>(
    null,
  );
  const [selected, setSelected] = useState<string>();
  const query = useProgramReach(operationId, period);
  const data = query.data;
  const programs = reachByProgram(data?.sources ?? []);
  const program = programs.find((item) => item.programId === selected);
  return (
    <>
      <Panel
        title="Where people come from"
        description="Visits to your public program pages, and who then asked, applied and enrolled."
      >
        <QueryState
          state={queryView(query, 'Counting visits.')}
          onRetry={() => void query.refetch()}
        >
          {data ? (
            <Stack gap="relaxed">
              <OperationForm
                compact
                draftKey={`${data.from}:${data.to}`}
                fields={[
                  {
                    ...dateField('from', 'From', true),
                    initialValue: data.from,
                  },
                  {
                    ...dateField('to', 'To', true),
                    initialValue: data.to,
                    validate: (value, values) =>
                      formText(value) < formText(values['from'])
                        ? 'Choose a day after the first.'
                        : undefined,
                  },
                ]}
                submitLabel="Show this period"
                renderResult={() => null}
                onSubmit={(values) => {
                  setPeriod({
                    from: formText(values.from),
                    to: formText(values.to),
                  });
                  return Promise.resolve(null);
                }}
              />
              <DirectoryTable
                label="Programs"
                caption={`${formatDay(data.from)} to ${formatDay(data.to)}`}
                rows={programs}
                columns={[
                  {
                    id: 'program',
                    title: 'Program',
                    render: (item) => item.programTitle,
                  },
                  ...counts<ReachTotals>(),
                  {
                    id: 'open',
                    title: 'Came from',
                    render: (item) => (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        aria-label={`Show where people came from: ${item.programTitle}`}
                        onClick={() => setSelected(item.programId)}
                      >
                        Show
                      </Button>
                    ),
                  },
                ]}
                rowKey={(item) => item.programId}
                rowLabel={(item) => item.programTitle}
                empty={
                  <EmptyState title="No visits in this period" kind="records" />
                }
              />
              {program ? (
                <DirectoryTable
                  label={`Where people came from: ${program.programTitle}`}
                  caption={program.programTitle}
                  rows={data.sources.filter(
                    (item) => item.programId === program.programId,
                  )}
                  columns={[
                    { id: 'from', title: 'Came from', render: sourceName },
                    ...counts<ReachSource>(),
                  ]}
                  rowKey={sourceKey}
                  rowLabel={sourceName}
                />
              ) : null}
              <Notice tone="info">
                A visit is a program page opened in one browser tab. People are
                counted once in each column, under the place they came from
                first. Someone who applied without opening a public page, or on
                another device, shows as not recorded.
              </Notice>
            </Stack>
          ) : null}
        </QueryState>
      </Panel>
      {data ? <ProgramLinks pages={data.pages} /> : null}
    </>
  );
}

const sourceKey = (item: ReachSource) =>
  JSON.stringify([item.known, item.source, item.medium, item.campaign]);

/** A link for each place a program is shared, so its visitors are counted. */
function ProgramLinks({ pages }: { pages: ProgramReach['pages'] }) {
  return (
    <Panel
      title="Share a program"
      description="Make one link for each place you share it. Visits then show which place brought people."
    >
      {pages.length ? (
        <OperationForm
          fields={[
            {
              name: 'programId',
              label: 'Program',
              type: 'select',
              required: true,
              options: pages.map((item) => ({
                value: item.programId,
                label: item.programTitle,
              })),
              ...(pages.length === 1 && pages[0]
                ? { initialValue: pages[0].programId }
                : {}),
            },
            {
              name: 'source',
              label: 'Where you share it',
              required: true,
              description: 'For example: Facebook, church bulletin.',
              validate: nameLength,
            },
            {
              name: 'campaign',
              label: 'Campaign',
              description: 'If it belongs to one, for example: January start.',
              validate: nameLength,
            },
          ]}
          submitLabel="Make the link"
          successLabel="Your link is ready."
          renderResult={(link: { url: string; title: string }) => (
            <Stack>
              <p>{link.url}</p>
              <ShareLinkActions
                url={link.url}
                title={link.title}
                copyLabel="Copy link"
              />
            </Stack>
          )}
          onSubmit={(values) => {
            const programId = formText(values.programId);
            return Promise.resolve({
              title:
                pages.find((item) => item.programId === programId)
                  ?.programTitle ?? '',
              url: sharedProgramLink(
                applicationUrl(`/public/programs/${programId}`),
                {
                  source: formText(values.source),
                  campaign: formText(values.campaign),
                },
              ),
            });
          }}
        />
      ) : (
        <EmptyState
          title="No program page is live"
          description="Put a program’s page live from the program first."
          kind="records"
        />
      )}
    </Panel>
  );
}

const nameLength = (value: unknown) =>
  formText(value).trim().length > 60 ? 'Use 60 letters or fewer.' : undefined;
