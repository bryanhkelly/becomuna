import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { compactVerify, decodeProtectedHeader, importJWK } from 'jose';
import { badgeSigning } from '../../src/modules/files/open-badge.js';
import {
  accountMailbox,
  createAccount,
  fileStore,
  grantAndAcceptRoles,
  offerProgram,
  openClass,
  uploadDocument,
} from './support/builders.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';

const organizationId = 'f1000000-0000-4000-8000-000000000001';
const operationId = 'f1000000-0000-4000-8000-000000000006';

void test(
  'a learner finishes a class, holds a certificate anyone can check, and decides whether it names them',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const files = fileStore();
    // Private storage as the browser and the API reach it over signed links.
    const stored = new Map<string, { bytes: Uint8Array; type: string }>();
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (!url.hostname.endsWith('.r2.cloudflarestorage.com'))
        return realFetch(input, init);
      if (init?.method === 'PUT') {
        const bytes = new Uint8Array(
          await new Response(init.body).arrayBuffer(),
        );
        const type = new Headers(init.headers).get('content-type') ?? '';
        stored.set(url.pathname, { bytes, type });
        files.serve(bytes, type);
        return new Response(null, { status: 200 });
      }
      const held = stored.get(url.pathname);
      return held
        ? new Response(new Uint8Array(held.bytes), {
            headers: {
              'Content-Length': String(held.bytes.length),
              'Content-Type': held.type,
            },
          })
        : new Response(null, { status: 404 });
    };
    const signing = await badgeSigning({
      BECOMUNA_API_ORIGIN: 'https://api.example.test',
      BECOMUNA_BADGE_SIGNING_KEYS: generateKeyPairSync('rsa', {
        modulusLength: 2048,
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      }).privateKey,
    });
    const api = await startDisposableApi({
      database: 'becomuna_test_credential_check',
      app: {
        ...mailbox.options,
        ...files.options,
        ...(signing ? { badgeSigning: signing } : {}),
      },
    });
    try {
      const { client } = api;
      const as = (session: { credential?: string | null }) =>
        api.credentials.replace(session.credential ?? '');
      const person = (givenName: string) =>
        createAccount(api, mailbox, {
          email: `${givenName.toLowerCase()}@example.test`,
          purpose: 'personal',
          givenName,
          familyName: 'Quill',
        });
      const learner = await person('Lena');
      const author = await person('Ari');
      const issuer = await person('Ivan');

      await api.signIn('staff-a');
      const { deploymentId } = await offerProgram(api, {
        operationId,
        title: 'Listening',
        key: 'listening',
      });
      const { classId } = await openClass(api, {
        deploymentId,
        title: 'Listening in the evening',
        key: 'listening-class',
      });
      const evidence = await uploadDocument(api, files, {
        organizationId,
        operationId,
        title: 'Credential duties',
        bytes: Buffer.from('Who may issue and withdraw awards'),
        key: 'credential-duties',
      });

      // Separate people write, approve and issue the award.
      const issuing = randomUUID();
      const withdrawing = randomUUID();
      const people = { author, issuer };
      const give = (
        name: keyof typeof people,
        roles: readonly (readonly [
          string,
          (
            | 'credential_author'
            | 'credential_approver'
            | 'credential_issuer'
            | 'credential_revoker'
          ),
        ])[],
      ) =>
        grantAndAcceptRoles(
          {
            client,
            signIn: (subject) =>
              subject === name
                ? Promise.resolve(as(people[name]) as never)
                : api.signIn(subject),
          },
          {
            organizationId,
            operationId,
            grantor: 'staff-a',
            grantee: name,
            personId: people[name].personId,
            grants: roles.map(([assignmentId, roleCode]) => ({
              assignmentId,
              roleCode,
              scopeKind: 'operation' as const,
              scopeId: operationId,
            })),
          },
        );
      await give('author', [[randomUUID(), 'credential_author']]);
      await give('issuer', [
        [randomUUID(), 'credential_approver'],
        [issuing, 'credential_issuer'],
        [withdrawing, 'credential_revoker'],
      ]);

      // The learner joins and the school records the completion.
      as(learner);
      const joined = await client.POST('/api/v1/class-enrollments', {
        body: {
          personId: learner.personId,
          classId,
          creditMode: 'noncredit',
          idempotencyKey: 'lena-listening',
        },
      });
      assert.equal(joined.response.status, 200, JSON.stringify(joined.error));
      const classEnrollmentId = joined.data?.classEnrollmentId ?? '';
      await api.signIn('staff-a');
      const policy = await client.POST('/api/v1/completion-policies', {
        body: {
          ownerId: organizationId,
          code: 'listening-open',
          revision: 1,
          requiresCourseCompletion: false,
          requiresVerifiedTime: false,
          rules: { recognition: 'noncredit' },
          idempotencyKey: 'listening-policy',
        },
      });
      const policyId = policy.data?.policyId ?? '';
      const adopted = await client.POST(
        '/api/v1/classes/{classId}/completion-policy-adoptions',
        {
          params: { path: { classId } },
          body: { policyId, idempotencyKey: 'listening-adoption' },
        },
      );
      assert.equal(adopted.response.status, 200, JSON.stringify(adopted.error));
      const completed = await client.POST(
        '/api/v1/class-enrollments/{classEnrollmentId}/completion',
        {
          params: { path: { classEnrollmentId } },
          body: {
            policyId,
            result: { status: 'completed' },
            idempotencyKey: 'listening-completion',
          },
        },
      );
      assert.equal(
        completed.response.status,
        200,
        JSON.stringify(completed.error),
      );
      const outcomeId = completed.data?.outcomeId ?? '';
      for (const [roleAssignmentId, permission] of [
        [issuing, 'issue_learning_credential'],
        [withdrawing, 'revoke_learning_credential'],
      ] as const) {
        const granted = await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/learner-credential-grants',
          {
            params: { path: { organizationId, operationId } },
            body: {
              classEnrollmentId,
              granteeId: issuer.personId,
              roleAssignmentId,
              permission,
              evidenceVersionId: evidence.versionId,
              validTo: new Date(Date.now() + 30 * 86_400_000).toISOString(),
              attestation: 'Appointed to issue and withdraw class awards.',
              idempotencyKey: `lena-${permission}`,
            },
          },
        );
        assert.equal(
          granted.response.status,
          200,
          JSON.stringify(granted.error),
        );
      }

      // The award states what it shows, who signs it and how long it lasts.
      const terms = {
        summary: 'Listens with attention and without judgement.',
        criteria: 'Finished every evening and a practice conversation.',
        skills: [' Listening ', 'Prayer', 'Listening'],
        validMonths: 24,
        signatoryName: 'Miriam Cole',
        signatoryTitle: 'Director of learning',
      };
      const draft = (
        idempotencyKey: string,
        extra: Partial<typeof terms> & { expiresOn?: string } = terms,
      ) =>
        client.POST('/api/v1/classes/{classId}/credential-versions', {
          params: { path: { classId } },
          body: {
            revision: 1,
            title: 'Foundations of listening',
            kind: 'completion_certificate',
            idempotencyKey,
            ...extra,
          },
        });
      as(issuer);
      assert.equal((await draft('not-the-author')).response.status, 404);
      as(author);
      const twoEnds = await draft('two-ends', {
        validMonths: 12,
        expiresOn: '2030-01-01',
      });
      assert.equal(twoEnds.response.status, 400);
      assert.equal(
        (await draft('unsigned', { signatoryTitle: 'Director' })).response
          .status,
        400,
      );
      const drafted = await draft('listening-award');
      assert.equal(drafted.response.status, 201, JSON.stringify(drafted.error));
      assert.deepEqual((await draft('listening-award')).data, drafted.data);
      assert.equal(
        (await draft('listening-award', { ...terms, summary: 'Other words' }))
          .response.status,
        409,
      );
      const versionId = drafted.data?.versionId ?? '';
      const listed = await client.GET(
        '/api/v1/classes/{classId}/credential-versions',
        {
          params: {
            path: { classId },
            query: { permission: 'author_learning_credential' },
          },
        },
      );
      const version = listed.data?.items.find((item) => item.id === versionId);
      assert.deepEqual(version?.skills, ['Listening', 'Prayer']);
      assert.equal(version?.validMonths, 24);
      assert.equal(version?.expiresOn, null);

      // The school adds its logo; new awards carry it.
      const logoPath = '/api/v1/organizations/{organizationId}/logo' as const;
      const headers = { 'x-becomuna-organization': organizationId };
      const params = { path: { organizationId } };
      const picture = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        'base64',
      );
      const reserveLogo = (idempotencyKey: string, bytes: Uint8Array) =>
        client.POST(`${logoPath}/uploads`, {
          headers,
          params,
          body: {
            idempotencyKey,
            fileName: 'logo.png',
            contentType: 'image/png',
            size: bytes.length,
            sha256: createHash('sha256').update(bytes).digest('hex'),
          },
        });
      const sendLogo = async (idempotencyKey: string, bytes: Uint8Array) => {
        const reserved = await reserveLogo(idempotencyKey, bytes);
        assert.equal(
          reserved.response.status,
          200,
          JSON.stringify(reserved.error),
        );
        const target = reserved.data?.upload;
        assert.ok(target);
        await fetch(target.url, {
          method: 'PUT',
          headers: target.headers,
          body: Buffer.from(bytes),
        });
        return client.POST(`${logoPath}/uploads/{uploadId}/finish`, {
          headers,
          params: {
            path: { organizationId, uploadId: reserved.data?.uploadId ?? '' },
          },
        });
      };
      const currentLogo = () => client.GET(logoPath, { headers, params });
      const finishUnknownLogo = () =>
        client.POST(`${logoPath}/uploads/{uploadId}/finish`, {
          headers,
          params: { path: { organizationId, uploadId: randomUUID() } },
        });
      // Without signing in, nobody can start or finish an upload.
      api.credentials.replace('');
      assert.equal(
        (await reserveLogo('signed-out-logo', picture)).response.status,
        401,
      );
      assert.equal((await finishUnknownLogo()).response.status, 401);
      as(learner);
      assert.equal((await currentLogo()).response.ok, false);
      assert.equal(
        (await reserveLogo('learner-logo', picture)).response.ok,
        false,
      );
      assert.equal((await finishUnknownLogo()).response.ok, false);
      assert.equal(
        (await client.DELETE(logoPath, { headers, params })).response.ok,
        false,
      );
      await api.signIn('staff-a');
      assert.equal((await currentLogo()).data?.logo, null);
      assert.equal(
        (await sendLogo('not-a-picture', Buffer.from('<svg onload="x"/>')))
          .response.status,
        422,
      );
      assert.equal((await currentLogo()).data?.logo, null);
      const first = await sendLogo('school-logo', picture);
      assert.equal(first.response.status, 200, JSON.stringify(first.error));
      assert.equal(first.data?.logo?.name, 'logo.png');

      as(issuer);
      const approved = await client.POST(
        '/api/v1/classes/{classId}/credential-versions/{versionId}/transition',
        {
          params: { path: { classId, versionId } },
          body: { state: 'published' },
        },
      );
      assert.equal(
        approved.response.status,
        200,
        JSON.stringify(approved.error),
      );
      // She finished before it was published, so publishing gave it to her.
      const again = await client.POST(
        '/api/v1/classes/{classId}/credential-issuances',
        {
          params: { path: { classId } },
          body: { versionId, outcomeId, idempotencyKey: 'lena-award' },
        },
      );
      assert.equal(again.response.status, 409, JSON.stringify(again.error));
      as(learner);
      const awards = (
        await client.GET('/api/v1/my-learning/credentials', {
          params: { query: {} },
        })
      ).data?.items;
      assert.equal(awards?.length, 1);
      const issuanceId = awards[0]?.id ?? '';

      const wallet = async () =>
        (
          await client.GET('/api/v1/my-learning/credentials', {
            params: { query: {} },
          })
        ).data?.items.find((item) => item.id === issuanceId);
      const check = (code: string) =>
        client.GET('/api/v1/public/credentials/{code}', {
          params: { path: { code } },
        });
      const choose = (showsName: boolean) =>
        client.PUT('/api/v1/my-learning/credentials/{issuanceId}/name-choice', {
          params: { path: { issuanceId } },
          body: { showsName },
        });

      as(learner);
      const held = await wallet();
      assert.equal(held?.status, 'current');
      assert.equal(held?.showsName, false);
      assert.equal(held?.mayChooseName, true);
      const code = held?.verificationCode ?? '';

      // Staff who may list the award open its file, before the learner has and
      // after. Its author, who holds no grant for the learner, does not.
      const staffFile = (id = issuanceId) =>
        client.GET('/api/v1/credential-issuances/{issuanceId}/file', {
          params: { path: { issuanceId: id } },
        });
      const listedFor = async (
        query: { personId: string } | { classId: string },
      ) =>
        (
          await client.GET('/api/v1/me/documents', {
            headers,
            params: { query },
          })
        ).data?.items
          .filter((item) => item.source === 'issued-credential')
          .map((item) => [item.documentId, item.title]);
      const award = [[issuanceId, 'Foundations of listening']];
      const { personId } = learner;
      as(issuer);
      const early = await staffFile();
      assert.equal(early.response.status, 200, JSON.stringify(early.error));
      assert.equal(early.data?.contentType, 'application/pdf');
      assert.match(
        Buffer.from(early.data?.contentBase64 ?? '', 'base64').toString(
          'latin1',
        ),
        /^%PDF[^]*\/Subtype\s*\/Image/,
      );
      assert.equal(early.response.headers.get('cache-control'), 'no-store');
      assert.deepEqual(await listedFor({ personId }), award);
      assert.deepEqual(await listedFor({ classId }), award);
      for (const other of [author, learner]) {
        as(other);
        assert.equal((await staffFile()).response.status, 404);
      }
      as(author);
      assert.deepEqual(await listedFor({ classId }), []);
      api.credentials.replace('');
      assert.equal((await staffFile()).response.status, 401);
      as(learner);

      // The certificate keeps the logo it was issued with after the school
      // removes it.
      await api.signIn('staff-a');
      const removed = await client.DELETE(logoPath, { headers, params });
      assert.equal(removed.response.status, 200, JSON.stringify(removed.error));
      assert.equal((await currentLogo()).data?.logo, null);
      as(learner);
      const file = await client.GET(
        '/api/v1/issuers/{issuerId}/credentials/{issuanceId}/artifact',
        { params: { path: { issuerId: organizationId, issuanceId } } },
      );
      assert.equal(file.response.status, 200, JSON.stringify(file.error));
      const pdf = Buffer.from(
        file.data?.contentBase64 ?? '',
        'base64',
      ).toString('latin1');
      assert.match(pdf, /^%PDF/);
      assert.match(pdf, /\/Subtype\s*\/Image/);
      as(issuer);
      assert.equal((await staffFile()).data?.sha256, file.data?.sha256);

      // Signed out, the code answers without naming the learner, and nothing
      // else about them is there.
      api.credentials.replace('');
      const checked = await check(code);
      assert.equal(checked.response.status, 200);
      assert.equal(checked.response.headers.get('cache-control'), 'no-store');
      assert.equal(checked.data?.status, 'current');
      assert.equal(checked.data?.title, 'Foundations of listening');
      assert.equal(checked.data?.recipientName, null);
      assert.equal(checked.data?.summary, terms.summary);
      assert.equal(checked.data?.signatoryName, 'Miriam Cole');
      const months =
        (new Date(checked.data?.expiresAt ?? 0).getTime() -
          new Date(checked.data?.issuedAt ?? 0).getTime()) /
        (86_400_000 * 30.44);
      assert.equal(Math.round(months), 24);
      assert.doesNotMatch(
        JSON.stringify(checked.data),
        /Lena|Quill|evening cohort|Listening in the evening/,
      );
      const unknown = await check(randomUUID());
      const malformed = await check("' OR 1=1 --");
      for (const code of ['\0', '%', 'a'.repeat(90)])
        assert.equal((await check(code)).response.status, 404, code);
      assert.equal(unknown.response.status, 404);
      assert.equal(malformed.response.status, 404);
      assert.deepEqual(
        { ...unknown.error, correlationId: null },
        { ...malformed.error, correlationId: null },
      );
      assert.equal((await choose(true)).response.status, 401);

      // Only the learner decides whether their name shows.
      as(issuer);
      assert.equal((await choose(true)).response.status, 404);
      as(learner);
      assert.deepEqual((await choose(true)).data, {
        issuanceId,
        showsName: true,
      });
      assert.equal((await wallet())?.showsName, true);
      assert.equal((await check(code)).data?.recipientName, 'Lena Quill');
      assert.equal((await choose(false)).data?.showsName, false);
      assert.equal((await check(code)).data?.recipientName, null);
      await choose(true);

      // Once withdrawn, the page says so, drops the name and gives no reason.
      as(issuer);
      const withdrawn = await client.POST(
        '/api/v1/classes/{classId}/credential-issuances/{issuanceId}/revoke',
        {
          params: { path: { classId, issuanceId } },
          body: { reason: 'Private: recorded for the wrong class' },
        },
      );
      assert.equal(
        withdrawn.response.status,
        200,
        JSON.stringify(withdrawn.error),
      );
      assert.equal((await staffFile()).response.status, 404);
      assert.deepEqual(await listedFor({ personId }), []);
      const after = await check(code);
      assert.equal(after.data?.status, 'revoked');
      assert.equal(after.data?.recipientName, null);
      assert.doesNotMatch(JSON.stringify(after.data), /Private/);

      // Once a badge is approved, recording a completion issues it. The
      // withdrawn certificate stays withdrawn.
      as(author);
      const badge = await client.POST(
        '/api/v1/classes/{classId}/credential-versions',
        {
          params: { path: { classId } },
          body: {
            revision: 1,
            title: 'Good listener',
            kind: 'digital_badge',
            idempotencyKey: 'listener-badge',
          },
        },
      );
      const badgeVersionId = badge.data?.versionId ?? '';
      as(issuer);
      await client.POST(
        '/api/v1/classes/{classId}/credential-versions/{versionId}/transition',
        {
          params: { path: { classId, versionId: badgeVersionId } },
          body: { state: 'published' },
        },
      );
      await api.signIn('staff-a');
      const corrected = await client.POST(
        '/api/v1/class-enrollments/{classEnrollmentId}/completion',
        {
          params: { path: { classEnrollmentId } },
          body: {
            policyId,
            result: { status: 'completed' },
            idempotencyKey: 'listening-completion-corrected',
          },
        },
      );
      assert.equal(
        corrected.response.status,
        200,
        JSON.stringify(corrected.error),
      );
      as(learner);
      const all = await client.GET('/api/v1/my-learning/credentials', {
        params: { query: {} },
      });
      // Publishing gave her the badge; the corrected completion replaced it.
      assert.deepEqual(
        all.data?.items.map((item) => [item.title, item.status]).sort(),
        [
          ['Foundations of listening', 'revoked'],
          ['Good listener', 'current'],
          ['Good listener', 'superseded'],
        ],
      );

      // The badge image is an Open Badge. A stranger checks it with nothing
      // but the image and the public addresses inside it.
      const badgeId =
        all.data?.items.find(
          (item) => item.title === 'Good listener' && item.status === 'current',
        )?.id ?? '';
      const openBadge = async () => {
        as(learner);
        const image = await client.GET(
          '/api/v1/issuers/{issuerId}/credentials/{issuanceId}/artifact',
          {
            params: {
              path: { issuerId: organizationId, issuanceId: badgeId },
            },
          },
        );
        assert.equal(image.response.status, 200, JSON.stringify(image.error));
        const bytes = Buffer.from(image.data?.contentBase64 ?? '', 'base64');
        assert.equal(
          image.data?.sha256,
          createHash('sha256').update(bytes).digest('hex'),
        );
        api.credentials.replace('');
        const token = /<openbadges:credential verify="([^"]+)">/.exec(
          bytes.toString('utf8'),
        )?.[1];
        return checkToken(token ?? '');
      };
      const checkToken = async (token: string) => {
        const kid = decodeProtectedHeader(token).kid ?? '';
        const key = await client.GET('/api/v1/open-badges/keys/{keyId}', {
          params: { path: { keyId: kid.split('/').at(-1) ?? '' } },
        });
        assert.equal(key.data?.kid, kid);
        const { payload } = await compactVerify(
          token,
          await importJWK({ ...key.data }, 'RS256'),
        );
        return JSON.parse(Buffer.from(payload).toString('utf8')) as {
          name: string;
          issuer: { id: string; name: string };
          credentialSubject: {
            identifier?: { identityHash: string; salt?: string }[];
            encodedList?: string;
          };
          credentialStatus: { statusListCredential: string };
        };
      };
      const isWithdrawn = async (address: string) => {
        const path = new URL(address).pathname;
        const answer = await realFetch(`${api.baseUrl}${path}`);
        assert.equal(answer.status, 200);
        assert.match(
          answer.headers.get('content-type') ?? '',
          /^application\/vc\+jwt/,
        );
        const list = await checkToken(await answer.text());
        const bits = gunzipSync(
          Buffer.from(
            list.credentialSubject.encodedList?.slice(1) ?? '',
            'base64url',
          ),
        );
        return (bits[0] ?? 0) >> 7 === 1;
      };
      const unnamed = await openBadge();
      as(issuer);
      const staffBadge = await staffFile(badgeId);
      assert.equal(staffBadge.data?.contentType, 'image/svg+xml');
      assert.doesNotMatch(
        Buffer.from(staffBadge.data?.contentBase64 ?? '', 'base64').toString(),
        /openbadges:credential/,
      );
      api.credentials.replace('');
      assert.equal(unnamed.name, 'Good listener');
      assert.equal(unnamed.credentialSubject.identifier, undefined);
      assert.doesNotMatch(JSON.stringify(unnamed), /Lena|Quill|example\.test"/);
      const profile = await client.GET(
        '/api/v1/open-badges/issuers/{organizationId}',
        {
          params: {
            path: { organizationId: unnamed.issuer.id.split('/').at(-1) ?? '' },
          },
        },
      );
      assert.equal(profile.data?.id, unnamed.issuer.id);
      assert.equal(profile.data?.name, unnamed.issuer.name);
      const keys = await client.GET('/.well-known/jwks.json');
      assert.equal(keys.data?.keys.length, 1);
      const status = unnamed.credentialStatus.statusListCredential;
      assert.equal(await isWithdrawn(status), false);
      const strangers = await Promise.all([
        client.GET('/api/v1/open-badges/status/{code}', {
          params: { path: { code: randomUUID() } },
        }),
        client.GET('/api/v1/open-badges/status/{code}', {
          // A certificate's code is not a badge's.
          params: { path: { code } },
        }),
        client.GET('/api/v1/open-badges/issuers/{organizationId}', {
          params: { path: { organizationId: randomUUID() } },
        }),
        client.GET('/api/v1/open-badges/keys/{keyId}', {
          params: { path: { keyId: 'a'.repeat(43) } },
        }),
      ]);
      assert.deepEqual(
        strangers.map((answer) => answer.response.status),
        [404, 404, 404, 404],
      );

      // Allowing the name puts it, and a hash of the email, in new downloads.
      as(learner);
      await client.PUT(
        '/api/v1/my-learning/credentials/{issuanceId}/name-choice',
        {
          params: { path: { issuanceId: badgeId } },
          body: { showsName: true },
        },
      );
      const named = (await openBadge()).credentialSubject.identifier ?? [];
      assert.equal(named[0]?.identityHash, 'Lena Quill');
      assert.equal(
        named[1]?.identityHash,
        `sha256$${createHash('sha256')
          .update(`lena@example.test${named[1]?.salt ?? ''}`)
          .digest('hex')}`,
      );

      // Withdrawing it shows in the copy already downloaded.
      as(issuer);
      const taken = await client.POST(
        '/api/v1/classes/{classId}/credential-issuances/{issuanceId}/revoke',
        {
          params: { path: { classId, issuanceId: badgeId } },
          body: { reason: 'Recorded for the wrong class' },
        },
      );
      assert.equal(taken.response.status, 200, JSON.stringify(taken.error));
      api.credentials.replace('');
      assert.equal(await isWithdrawn(status), true);

      // Taken back by mistake: a person issues it again in place of that one.
      as(issuer);
      const reissued = await client.POST(
        '/api/v1/classes/{classId}/credential-issuances',
        {
          params: { path: { classId } },
          body: {
            versionId: badgeVersionId,
            outcomeId: corrected.data?.outcomeId ?? '',
            priorIssuanceId: badgeId,
            idempotencyKey: 'listener-badge-again',
          },
        },
      );
      assert.equal(
        reissued.response.status,
        201,
        JSON.stringify(reissued.error),
      );
      as(learner);
      assert.ok(
        (
          await client.GET('/api/v1/my-learning/credentials', {
            params: { query: {} },
          })
        ).data?.items.some(
          (item) =>
            item.id === reissued.data?.issuanceId && item.status === 'current',
        ),
      );
    } finally {
      globalThis.fetch = realFetch;
      await api.close();
    }
  },
);
