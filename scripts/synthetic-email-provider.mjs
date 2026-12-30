import { appendFileSync } from 'node:fs';
import process from 'node:process';

// Preloaded into a disposable API: email goes to a local file, never to the
// provider, so a browser journey can read the code a person was sent.
const outbox = process.env.BECOMUNA_SYNTHETIC_OUTBOX;
if (process.env.NODE_ENV !== 'test' || !outbox)
  throw new Error('The synthetic email provider is for disposable tests only.');
const { fetch } = globalThis;
globalThis.fetch = async (input, init) => {
  if (String(input) !== 'https://api.resend.com/emails')
    return fetch(input, init);
  appendFileSync(outbox, String(init?.body) + '\n');
  return globalThis.Response.json({ id: 'synthetic' });
};
