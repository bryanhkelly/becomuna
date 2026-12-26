import { CredentialAdministrationPage } from '@becomuna/brentwood/pages';
import { decodeUuidPathParam } from '@becomuna/sdk';
import { useParams } from 'react-router-dom';
import {
  useCredentialAccess,
  useCredentialAdministrationProps,
  type CredentialAccess,
} from '../components/credential-administration.js';

export function ClassCredentialAdministrationPage() {
  const { classId: raw = '' } = useParams();
  const access = useCredentialAccess('class', decodeUuidPathParam(raw));
  if (access.kind === 'denied')
    return <CredentialAdministrationPage {...access.props} />;
  return <ClassCredentialWorkspace key={access.key} access={access} />;
}

function ClassCredentialWorkspace({
  access,
}: {
  access: Extract<CredentialAccess, { kind: 'workspace' }>;
}) {
  return (
    <CredentialAdministrationPage
      {...useCredentialAdministrationProps(access)}
    />
  );
}
