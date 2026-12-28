import { Notice } from '@becomuna/brentwood';
import {
  AccountAccessPage,
  GuardianDashboardPage as GuardianDashboardView,
} from '@becomuna/brentwood/pages';
import { hasWorkspaceExperience } from '@becomuna/sdk';
import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { AddChild } from '../components/family/add-child.js';
import { publicDocumentLinks } from '../content/public-documents.js';
import { problemText } from '../lib/api-error.js';
import {
  confirmationChecklist,
  newPasswordErrors,
  passwordChecklist,
  type NewPasswordErrors,
} from '../lib/new-password.js';
import { useAuthentication, useSession } from '../lib/session.js';

/**
 * Where a family starts. Without an account, an adult confirms their email
 * with a code and chooses a password. Signed in, they add their first child;
 * someone already here as a family goes to My Family.
 */
export function FamilyStartPage() {
  const { session, reload } = useSession();
  if (!session) return <FamilySignupForm />;
  if (hasWorkspaceExperience(session.workspace, 'family'))
    return <Navigate to="/family" replace />;
  return (
    <GuardianDashboardView
      frameId="main-content"
      heading="My Family"
      directory
      quickActions={<AddChild open onAdded={reload} />}
      state={{ kind: 'ready', learner: { name: 'Your family', upcoming: [] } }}
      learners={[]}
    />
  );
}

function FamilySignupForm() {
  const navigate = useNavigate();
  const { requestFamilySignup, completeFamilySignup } = useAuthentication();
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
      const id = await requestFamilySignup({
        email: email.trim(),
        givenName: givenName.trim(),
        familyName: familyName.trim(),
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
      await completeFamilySignup(challengeId, {
        email: email.trim(),
        code,
        accessCode,
      });
      await navigate('/family', { replace: true });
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
      title="Create your family account"
      subtitle="For parents and guardians aged 18 or older. Next, you add your children and find a school or program. Creating an account does not enroll anyone."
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
              8-digit code. Use the newest code within 10 minutes. Already have
              an account? Sign in, then add your children in My Family.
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
                href: '/family',
              },
            ],
          })}
    />
  );
}
