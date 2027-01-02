import assert from 'node:assert/strict';

type Proposal = { kind: string } & Record<string, unknown>;

interface Sent {
  taskDigest: string;
  schema: string;
  question: string;
  earlier: { question: string; answer: string }[];
  read?: {
    source: string;
    state: string;
    facts?: Record<string, string>;
    partial?: boolean;
    records?: { key: string; title: string }[];
  }[];
}

const keysOf = ({ read = [] }: Sent, titles: string[]) =>
  read.flatMap(({ records = [] }) =>
    records.flatMap(({ key, title }) => (titles.includes(title) ? [key] : [])),
  );

/** Stands in for the providers' servers: plans what the test says to read. */
export function scriptedProviders() {
  const calls: {
    host: string;
    model: string;
    /** The text given to the model. */
    raw: string;
    /** Everything that left: the address, the headers and the whole body. */
    wire: string;
    sent: Sent;
  }[] = [];
  const script: {
    read: unknown[];
    status: number;
    text?: string;
    /** What the answer proposes to do. */
    action?: Proposal;
    /** The titles of the records that proposal is about. */
    about?: string[];
    /** The action the plan names, when it is not the one proposed. */
    skill?: string;
  } = {
    read: [],
    status: 200,
  };
  const request: typeof fetch = (url, init) => {
    assert.ok(typeof url === 'string' && typeof init?.body === 'string');
    const body = JSON.parse(init.body) as {
      model?: string;
      input?: string;
      contents?: { parts: { text: string }[] }[];
    };
    const gemini = body.contents !== undefined;
    const raw = gemini
      ? (body.contents?.[0]?.parts[0]?.text ?? '')
      : (body.input ?? '');
    const sent = JSON.parse(raw) as Sent;
    const model = gemini
      ? decodeURIComponent(/models\/([^:]+):/.exec(url)?.[1] ?? '')
      : (body.model ?? '');
    calls.push({
      host: new URL(url).host,
      model,
      raw,
      wire: JSON.stringify([
        url,
        [...new Headers(init.headers).entries()],
        init.body,
      ]),
      sent,
    });
    if (script.status !== 200)
      return Promise.resolve(new Response('no', { status: script.status }));
    const { schema, taskDigest } = sent;
    const text = JSON.stringify(
      schema === 'ask-plan/v1'
        ? {
            schema,
            taskDigest,
            read: script.read,
            skill: script.skill ?? script.action?.kind ?? null,
          }
        : {
            schema,
            taskDigest,
            ...(script.action
              ? {
                  action: {
                    ...script.action,
                    ...(script.about
                      ? { records: keysOf(sent, script.about) }
                      : {}),
                  },
                }
              : {}),
            blocks: [
              {
                kind: 'paragraph',
                text: script.text ?? 'Here is what I found.',
                records: (sent.read ?? [])
                  .flatMap((item) => (item.records ?? []).map(({ key }) => key))
                  .slice(0, 20),
              },
            ],
          },
    );
    return Promise.resolve(
      Response.json(
        gemini
          ? {
              responseId: 'fixture',
              modelVersion: model,
              candidates: [
                { finishReason: 'STOP', content: { parts: [{ text }] } },
              ],
              usageMetadata: {
                promptTokenCount: 90,
                candidatesTokenCount: 10,
                totalTokenCount: 100,
              },
            }
          : {
              id: 'fixture',
              model,
              status: 'completed',
              output: [
                { type: 'message', content: [{ type: 'output_text', text }] },
              ],
              usage: { input_tokens: 90, output_tokens: 10, total_tokens: 100 },
            },
      ),
    );
  };
  return { calls, script, request };
}
