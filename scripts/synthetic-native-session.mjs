import assert from 'node:assert/strict';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  createBecomunaClient,
  credentialStore,
} from '../packages/sdk/dist/index.js';
import {
  syntheticNativeEmail,
  syntheticNativePersonas,
} from './synthetic-native-personas.mjs';

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

export async function openSyntheticNativeSession({
  personaKey,
  baseUrl = process.env.BECOMUNA_SYNTHETIC_API_URL,
  accessCode,
  organizationId,
}) {
  if (!baseUrl) throw new Error('BECOMUNA_SYNTHETIC_API_URL is required.');
  const persona = syntheticNativePersonas.find(
    (item) => item.key === personaKey,
  );
  if (!persona) {
    throw new Error(`Unknown synthetic persona: ${personaKey}`);
  }
  const code = accessCode || process.env.BECOMUNA_SYNTHETIC_ACCESS_CODE;
  if (!code)
    throw new Error(`No shared access code is configured for ${personaKey}.`);

  const credentials = credentialStore();
  const client = createBecomunaClient({
    baseUrl,
    accessToken: credentials.accessToken,
  });
  const selectedOrganization = organizationId || persona.organizationId;
  const result = await client.POST('/api/v1/auth/sessions', {
    headers: { 'x-becomuna-organization': selectedOrganization },
    body: {
      email: syntheticNativeEmail(persona.personId),
      accessCode: code,
    },
  });
  assert.equal(result.response.status, 201, `Unable to sign in ${personaKey}.`);
  assert.ok(
    result.data?.credential,
    `Missing session credential for ${personaKey}.`,
  );
  assert.equal(result.data.personId, persona.personId);
  credentials.replace(result.data.credential);

  return {
    client,
    credentials,
    persona,
    session: result.data,
    async logout() {
      if (!credentials.accessToken()) return;
      const revoked = await client.DELETE('/api/v1/auth/sessions/current');
      assert.equal(revoked.response.status, 204);
      credentials.replace('');
    },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const personaKey = process.argv[2];
  if (!personaKey) {
    throw new Error('Pass a synthetic persona key.');
  }
  const opened = await openSyntheticNativeSession({
    personaKey,
    baseUrl: required('BECOMUNA_SYNTHETIC_API_URL'),
  });
  try {
    process.stdout.write(
      `${JSON.stringify({
        persona: opened.persona.key,
        personId: opened.session.personId,
        sessionId: opened.session.sessionId,
        organizationId: opened.session.workspace.organizationId,
        operationId: opened.session.workspace.operationId,
        roles: opened.session.workspace.roles,
        capabilities: opened.session.workspace.capabilities,
      })}\n`,
    );
  } finally {
    await opened.logout();
  }
}
