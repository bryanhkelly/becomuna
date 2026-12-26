import { CredentialAdministrationPage } from '@becomuna/brentwood/pages';
import { decodeUuidPathParam } from '@becomuna/sdk';
import { useParams } from 'react-router-dom';
import {
  useCredentialAccess,
  useCredentialAdministrationProps,
  type CredentialAccess,
} from '../components/credential-administration.js';

export function DeploymentCredentialAdministrationPage() {
  const { deploymentId: raw = '' } = useParams();
  const access = useCredentialAccess('deployment', decodeUuidPathParam(raw));
  if (access.kind === 'denied')
    return <CredentialAdministrationPage {...access.props} />;
  return <DeploymentCredentialWorkspace key={access.key} access={access} />;
}

function DeploymentCredentialWorkspace({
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
