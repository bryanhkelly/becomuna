import { decodeUuidPathParam } from '@becomuna/sdk';
import { useParams } from 'react-router-dom';
import { CredentialAdministration } from '../components/credential-administration.js';

export function DeploymentCredentialAdministrationPage() {
  const { deploymentId: raw = '' } = useParams();
  return (
    <CredentialAdministration kind="deployment" id={decodeUuidPathParam(raw)} />
  );
}
