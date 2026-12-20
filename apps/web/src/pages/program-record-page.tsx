import {
  Button,
  ProgramProfilePage,
  type ProgramProfilePageProps,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { requestErrorMessage } from '../lib/api-error.js';
import { useOrganizationPrograms } from '../lib/programs.js';

/** One of the organization's programs and its offering versions. */
export function ProgramRecordPage() {
  const { programId = '' } = useParams();
  const programs = useOrganizationPrograms();
  const [tab, setTab] = useState('overview');
  const program = programs.data?.items.find(
    (item) => item.id.toLowerCase() === programId.toLowerCase(),
  );

  const state: ProgramProfilePageProps['state'] = program
    ? {
        kind: 'ready',
        record: {
          name: program.title,
          subtitle: 'Program',
          status: { label: program.status, tone: 'neutral' },
          facts: [
            { label: 'Status', value: program.status },
            { label: 'Offerings', value: String(program.offerings.length) },
          ],
          offerings: {
            rows: program.offerings.map((offering) => ({
              id: offering.offeringVersionId,
              name: offering.title,
              status: { label: offering.versionState, tone: 'neutral' },
              version: String(offering.revision),
              participation: offering.creditEligible
                ? 'Credit eligible'
                : 'Noncredit',
              openAllowed: true,
              href: '/catalog',
            })),
            description: "The program's offering versions.",
          },
        },
      }
    : programs.error != null && programs.data === undefined
      ? {
          kind: 'error',
          message: requestErrorMessage(
            programs.error,
            'The program could not be loaded.',
          ),
        }
      : programs.data
        ? {
            kind: 'restricted',
            message: 'This program is not one of your organization’s programs.',
          }
        : { kind: 'loading', message: 'Loading the program.' };

  return (
    <ProgramProfilePage
      frameId="main-content"
      state={state}
      selectedTab={tab}
      onTabChange={setTab}
      onRetry={() => void programs.refetch()}
      breadcrumbs={
        <>
          <Link to="/programs">Programs</Link>
          <span aria-hidden="true"> / </span>
          <span aria-current="page">{program?.title ?? 'Program'}</span>
        </>
      }
      actions={
        <Button asChild variant="outline">
          <Link to="/deployments">Deploy</Link>
        </Button>
      }
    />
  );
}
