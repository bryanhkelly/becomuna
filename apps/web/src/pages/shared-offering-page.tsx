import { Spinner } from '@becomuna/brentwood';
import { decodeUuidPathParam } from '@becomuna/sdk';
import { useEffect, type ReactNode } from 'react';
import { Navigate, useLocation, useParams } from 'react-router-dom';
import { publicApi } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { asksToSignIn } from '../lib/sign-in-request.js';
import { visitOrigin } from '../lib/visit-origin.js';

/**
 * A link to an offering, opened by someone who is not signed in. School
 * websites and shared messages link here. The program's public page opens when
 * it has one, and sign-in when it does not, or when they chose to apply.
 */
export function SharedOfferingPage({ signIn }: { signIn: ReactNode }) {
  const { deploymentId: param = '' } = useParams();
  const deploymentId = decodeUuidPathParam(param);
  const location = useLocation();
  const applying = asksToSignIn(location.state);
  useEffect(() => {
    if (!applying) visitOrigin();
  }, [applying]);
  const program = useSdkQuery(
    `public-offering-program:${deploymentId ?? ''}:${String(applying)}`,
    async (signal) => {
      if (!deploymentId || applying) return null;
      const { data } = await publicApi().GET(
        '/api/v1/public/deployments/{deploymentId}/program',
        { params: { path: { deploymentId } }, signal, cache: 'no-store' },
      );
      return data?.programId ?? null;
    },
  );
  if (applying || !deploymentId) return signIn;
  if (program.loading && program.data === undefined)
    return <Spinner label="Opening this program." />;
  return program.data ? (
    <Navigate replace to={`/public/programs/${program.data}`} />
  ) : (
    signIn
  );
}
