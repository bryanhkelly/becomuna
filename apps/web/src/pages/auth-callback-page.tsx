import { Button, PageFrame, Notice, Spinner } from '@becomuna/brentwood';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { finishOidcSignIn } from '../lib/oidc.js';
import { useExternalAuthentication } from '../lib/session.js';

export function AuthCallbackPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { completeExternalSignIn } = useExternalAuthentication();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let active = true;
    const code = params.get('code');
    const state = params.get('state');
    const providerError =
      params.get('error_description') || params.get('error');
    window.history.replaceState({}, document.title, '/auth/callback');
    if (providerError || !code || !state) {
      setError(
        providerError || 'The sign-in response was incomplete. Start again.',
      );
      return;
    }
    void finishOidcSignIn(code, state)
      .then(async ({ idToken, returnTo }) => {
        if (!active) return;
        await completeExternalSignIn(idToken);
        await navigate(returnTo, { replace: true });
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(
            cause instanceof Error
              ? cause.message
              : 'Sign-in could not be completed.',
          );
        }
      });
    return () => {
      active = false;
    };
  }, [completeExternalSignIn, navigate, params]);

  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <h1 tabIndex={-1}>
        {error ? 'Sign-in was not completed' : 'Completing sign-in'}
      </h1>
      {error ? (
        <>
          <Notice tone="danger" announcement="assertive">
            {error}
          </Notice>
          <Button
            type="button"
            onClick={() => void navigate('/', { replace: true })}
          >
            Return to sign in
          </Button>
        </>
      ) : (
        <Spinner label="Your identity and authorized workspace are being confirmed." />
      )}
    </PageFrame>
  );
}
