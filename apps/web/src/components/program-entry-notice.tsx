import { Button, Notice } from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import { entryWaits, type ProgramAccess } from '../lib/program-access.js';
import { recordPath } from '../lib/record-routes.js';

/** What comes before registering for this program, with the way to do it. */
export function ProgramEntryNotice({
  access,
  deploymentId,
  personId,
}: {
  access: ProgramAccess | null | undefined;
  deploymentId: string;
  personId: string;
}) {
  if (!access || !entryWaits(access)) return null;
  const application = recordPath({
    kind: 'own-application',
    deploymentId,
    personId,
  });
  if (access.step === 'needs_invitation')
    return (
      <Notice tone="info">
        This program is by invitation. If the organization invited you, open the
        link in its email. If not, ask the organization to invite you.
      </Notice>
    );
  const [text, label, to] =
    access.step === 'accept_invitation' && access.invitationToken
      ? [
          'You are invited to this program. Accept the invitation first, then choose a class.',
          'Open your invitation',
          `/program-invitations/${access.invitationToken}`,
        ]
      : access.step === 'answer_offer'
        ? [
            'You have an offer for this program. Accept it first, then choose a class.',
            'Answer your offer',
            application,
          ]
        : access.step === 'wait_for_decision'
          ? [
              'The organization is looking at your request. You can choose a class once it says yes.',
              'See your request',
              application,
            ]
          : access.step === 'ask_for_place'
            ? [
                'The organization approves everyone who joins this program. Ask for a place first.',
                'Ask for a place',
                application,
              ]
            : [
                'This class is for admitted people. Apply first, then accept your offer.',
                'Go to the application',
                application,
              ];
  return (
    <Notice tone="info">
      {text}{' '}
      <Button asChild size="sm" variant="secondary">
        <Link to={to}>{label}</Link>
      </Button>
    </Notice>
  );
}
