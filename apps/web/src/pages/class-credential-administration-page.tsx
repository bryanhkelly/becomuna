import { decodeUuidPathParam } from '@becomuna/sdk';
import { useParams } from 'react-router-dom';
import { CredentialAdministration } from '../components/credential-administration.js';

export function ClassCredentialAdministrationPage() {
  const { classId: raw = '' } = useParams();
  return (
    <CredentialAdministration kind="class" id={decodeUuidPathParam(raw)} />
  );
}
