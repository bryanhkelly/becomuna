import { Notice } from '@becomuna/brentwood';
import {
  AccountAccessPage,
  GuardianDashboardPage as GuardianDashboardView,
} from '@becomuna/brentwood/pages';
import { hasWorkspaceExperience } from '@becomuna/sdk';
import { useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { AddChild } from '../components/family/add-child.js';
import { publicDocumentLinks } from '../content/public-documents.js';
import { accountStartHref, programPath } from '../lib/account-start.js';
import { problemText } from '../lib/api-error.js';
import {
  confirmationChecklist,
  newPasswordErrors,
  passwordChecklist,
  type NewPasswordErrors,
} from '../lib/new-password.js';
import { useAuthentication, useSession } from '../lib/session.js';

type Purpose = 'personal' | 'family';

const copy: Record<Purpose, { title: string; subtitle: string; have: string }> =
  {
    personal: {
      title: 'Create your account',
      subtitle:
        'For adults aged 18 or older. One account works at every school, church and organization here. Creating an account does not enroll you.',
      have: 'Already have an account? Sign in instead.',
    },
    family: {
      title: 'Create your family account',
      subtitle:
        'For parents and guardians aged 18 or older. Next, you add your children and find a school or program. Creating an account does not enroll anyone.',
      have: 'Already have an account? Sign in, then add your children in My Family.',
    },
  };

/**
 * Where an adult starts without an invitation: they confirm their email with a
 * code, choose a password and return to the program they came from.
 */
export function AccountStartPage() {
  const { session } = useSession();
  const [params] = useSearchParams();
  if (!session) return <AccountSignupForm purpose="personal" />;
  return <Navigate to={programPath(params.get('next')) ?? '/'} replace />;
}

/**
 * Where a family starts. Signed in, they add their first child, then go to
 * the program they came from. Someone already here as a family who came from
 * no program goes to My Family.
 */
export function FamilyStartPage() {
  const { session, reload } = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = programPath(params.get('next'));
  if (!session) return <AccountSignupForm purpose="family" />;
  if (!next && hasWorkspaceExperience(session.workspace, 'family'))
    return <Navigate to="/family" replace />;
  return (
    <GuardianDashboardView
      frameId="main-content"
      heading="My Family"
      directory
      quickActions={
        <AddChild
          open
          onAdded={async () => {
            await reload();
            if (next) await navigate(next, { replace: true });
          }}
        />
      }
      state={{ kind: 'ready', learner: { name: 'Your family', upcoming: [] } }}
      learners={[]}
    />
  );
}

function AccountSignupForm({ purpose }: { purpose: Purpose }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = programPath(params.get('next'));
  const { requestAccountSignup, completeAccountSignup } = useAuthentication();
  const [givenName, setGivenName] = useState('');
  const [familyName, setFamilyName] = useState('');
  const [email, setEmail] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [code, setCode] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState('');
  const [nameErrors, setNameErrors] = useState<{
    firstNameError?: string;
    lastNameError?: string;
  }>({});
  const [passwordErrors, setPasswordErrors] = useState<NewPasswordErrors>({});

  async function sendCode() {
    setProblem('');
    const missing = {
      ...(givenName.trim() ? {} : { firstNameError: 'Enter your first name.' }),
      ...(familyName.trim() ? {} : { lastNameError: 'Enter your last name.' }),
    };
    setNameErrors(missing);
    if (Object.keys(missing).length) return;
    setPending(true);
    try {
      const id = await requestAccountSignup({
        email: email.trim(),
        givenName: givenName.trim(),
        familyName: familyName.trim(),
        purpose,
      });
      setCode('');
      setChallengeId(id);
    } catch (cause) {
      setProblem(problemText(cause, 'Could not send a code. Try again.'));
    } finally {
      setPending(false);
    }
  }

  async function submit() {
    if (pending) return;
    if (!challengeId) return sendCode();
    const invalid = newPasswordErrors(accessCode, confirmation);
    setPasswordErrors(invalid);
    if (invalid.error || invalid.confirmationError) return;
    setProblem('');
    setPending(true);
    try {
      await completeAccountSignup(challengeId, {
        email: email.trim(),
        code,
        accessCode,
      });
      await navigate(
        purpose === 'family'
          ? next
            ? accountStartHref('family', next)
            : '/family'
          : (next ?? '/'),
        { replace: true },
      );
    } catch (cause) {
      setProblem(
        problemText(cause, 'Your account was not created. Try again.'),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <AccountAccessPage
      footerLinks={publicDocumentLinks}
      frameId="main-content"
      title={copy[purpose].title}
      subtitle={copy[purpose].subtitle}
      method="site-registration"
      submitLabel={challengeId ? 'Create account' : 'Email me a code'}
      pendingLabel={challengeId ? 'Creating account' : 'Sending a code'}
      registration={{
        firstName: givenName,
        lastName: familyName,
        onFirstNameChange: setGivenName,
        onLastNameChange: setFamilyName,
        ...nameErrors,
      }}
      email={email}
      onEmailChange={setEmail}
      {...(challengeId
        ? {
            oneTimeCode: { value: code, onChange: setCode },
            newPassword: {
              value: accessCode,
              confirmation,
              onChange: (value) => {
                setAccessCode(value);
                setPasswordErrors({});
              },
              onConfirmationChange: (value) => {
                setConfirmation(value);
                setPasswordErrors({});
              },
              requirements: passwordChecklist(accessCode),
              confirmationRequirements: confirmationChecklist(
                accessCode,
                confirmation,
              ),
              ...passwordErrors,
            },
          }
        : {})}
      onSubmit={() => void submit()}
      pending={pending}
      feedback={
        <>
          {challengeId && (
            <Notice tone="info" announcement="polite">
              If {email.trim()} can be used for a new account, we sent it an
              8-digit code. Use the newest code within 10 minutes.{' '}
              {copy[purpose].have}
            </Notice>
          )}
          {problem && (
            <Notice tone="danger" announcement="assertive">
              {problem}
            </Notice>
          )}
        </>
      }
      {...(challengeId
        ? {
            alternatives: [
              { label: 'Send a new code', onSelect: () => void sendCode() },
              {
                label: 'Change details',
                onSelect: () => {
                  setChallengeId('');
                  setProblem('');
                },
              },
            ],
          }
        : {
            entryPoints: [
              {
                id: 'sign-in',
                prompt: 'Already have an account?',
                label: 'Sign in',
                href: next ?? (purpose === 'family' ? '/family' : '/'),
              },
            ],
          })}
    />
  );
}
