import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  createBecomunaClient,
  credentialStore,
} from '../../../../packages/sdk/src/index.js';
import type { paths } from '../../../../packages/sdk/src/generated/schema.js';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';

const adminUrl = process.env['BECOMUNA_ADMIN_URL'];
const supported = Boolean(
  adminUrl &&
  process.env['BECOMUNA_DISPOSABLE'] === '1' &&
  ['localhost', '127.0.0.1', '[::1]'].includes(new URL(adminUrl).hostname),
);
const schema = fileURLToPath(
  new URL('../../../../packages/database/schema/schema.sql', import.meta.url),
);
const PASSWORD = 'program-configuration-test';

void test(
  'Program configuration: options, blueprints, a program cannot be saved without ages, credit needs an issuer, locks, revisions, replay and isolation',
  { skip: !supported },
  async () => {
    assert.ok(adminUrl);
    const databaseName =
      'becomuna_test_program_config_' + randomBytes(6).toString('hex');
    const admin = new URL(adminUrl);
    admin.pathname = '/postgres';
    const database = new URL(admin);
    database.pathname = '/' + databaseName;
    const psql = (url: URL, sql: string) =>
      execFileSync(
        'psql',
        ['-v', 'ON_ERROR_STOP=1', '-X', '-qAt', '-d', url.toString()],
        { encoding: 'utf8', input: sql, stdio: ['pipe', 'pipe', 'pipe'] },
      ).trim();

    psql(admin, 'CREATE DATABASE ' + databaseName);
    let app: Awaited<ReturnType<typeof createApp>> | undefined;
    try {
      execFileSync(
        'psql',
        [
          '-v',
          'ON_ERROR_STOP=1',
          '-X',
          '-q',
          '-d',
          database.toString(),
          '-f',
          schema,
        ],
        { stdio: 'ignore' },
      );
      psql(
        database,
        `DO $$ BEGIN
           CREATE ROLE becomuna_api_runtime LOGIN PASSWORD '${PASSWORD}'
             NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
         EXCEPTION WHEN duplicate_object THEN
           ALTER ROLE becomuna_api_runtime PASSWORD '${PASSWORD}';
         END $$;
         GRANT becomuna_app TO becomuna_api_runtime;
         GRANT CONNECT ON DATABASE ${databaseName} TO becomuna_api_runtime;`,
      );
      const runtime = new URL(database);
      runtime.username = 'becomuna_api_runtime';
      runtime.password = PASSWORD;

      const mailbox = new Map<string, string>();
      app = await createApp(
        loadConfig({
          NODE_ENV: 'test',
          HOST: '127.0.0.1',
          PORT: '3000',
          LOG_LEVEL: 'fatal',
          DATABASE_URL: runtime.toString(),
          DATABASE_NAME: databaseName,
          DB_POOL_MAX: '2',
        }),
        {
          accountEmail: {
            from: 'access@example.test',
            key: randomUUID(),
            provider: {
              send(message) {
                const code = message.text.match(/\b[0-9]{8}\b/)?.[0];
                if (code) mailbox.set(message.deliveryId, code);
                return Promise.resolve({ state: 'accepted' });
              },
            },
          },
        },
      );
      await app.listen({ host: '127.0.0.1', port: 0 });
      const bound = app.server.address();
      assert.ok(bound && typeof bound !== 'string');
      const credentials = credentialStore();
      const client = createBecomunaClient({
        baseUrl: `http://127.0.0.1:${bound.port}`,
        accessToken: credentials.accessToken,
      });
      const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

      /** A new person signs up with a site and administers its organization. */
      const signUp = async (email: string, siteName: string) => {
        const sent = await client.POST('/api/v1/site-signups', {
          body: {
            email,
            givenName: 'Ada',
            familyName: 'Lovelace',
            siteName,
            timezone: 'America/Chicago',
            siteKind: 'physical',
          },
        });
        assert.equal(sent.response.status, 202);
        const challengeId = sent.data?.challengeId ?? '';
        await settle();
        const created = await client.POST(
          '/api/v1/site-signups/{challengeId}/completion',
          {
            params: { path: { challengeId } },
            body: {
              email,
              code: mailbox.get(challengeId) ?? '',
              accessCode: 'Program-Config-2026!',
            },
          },
        );
        assert.equal(created.response.status, 201);
        assert.ok(created.data);
        return created.data;
      };

      const outsider = await signUp('outsider@example.test', 'Other Center');
      const founder = await signUp('founder@example.test', 'Prairie Learning');
      credentials.replace(founder.credential ?? '');
      const { organizationId } = founder.site;
      const headers = { 'X-Becomuna-Organization': organizationId };
      const org = { organizationId };

      // The catalogs come from the database.
      const options = await client.GET(
        '/api/v1/organizations/{organizationId}/program-configuration-options',
        { headers, params: { path: org } },
      );
      assert.equal(options.response.status, 200);
      assert.equal(options.data?.bands.length, 14);
      assert.deepEqual(
        options.data?.bands.find((band) => band.key === 'adult_senior'),
        {
          key: 'adult_senior',
          audience: 'adults',
          basis: null,
          label: 'Senior adults (65+)',
          minAge: 65,
          maxAge: null,
        },
      );
      assert.equal(options.data?.credentialTypes.length, 10);

      const blueprints = await client.GET(
        '/api/v1/organizations/{organizationId}/program-blueprints',
        { headers, params: { path: org } },
      );
      assert.equal(blueprints.response.status, 200);
      assert.equal(blueprints.data?.items.length, 18);
      const youth = blueprints.data?.items.find(
        (item) => item.code === 'youth_enrichment',
      );
      assert.ok(youth);
      assert.equal(youth.owner, 'platform');
      assert.deepEqual(youth.fields.minorBands, { kind: 'open' });
      assert.deepEqual(youth.fields.isCredit, {
        kind: 'defaulted',
        value: false,
      });

      const minors = {
        audience: 'minors' as const,
        minorBasis: 'age' as const,
        minorBands: ['age_8_10', 'age_14_17'],
        adultBands: [],
        customMinAge: null,
        customMaxAge: null,
        ageMeasuredOn: 'program_start' as const,
        ageCutoffDate: null,
        familyParticipation: 'none' as const,
        ageExceptionsAllowed: false,
      };
      const create = (
        idempotencyKey: string,
        audience: typeof minors | Record<string, unknown>,
        blueprintVersionId: string | null = youth.blueprintVersionId,
        title = 'Young Makers',
      ) =>
        client.POST(
          '/api/v1/organizations/{organizationId}/configured-programs',
          {
            headers,
            params: { path: org },
            body: {
              blueprintVersionId,
              title,
              description: 'Hands-on making for curious kids.',
              audience: audience as typeof minors,
              idempotencyKey,
            },
          },
        );

      // A program cannot be saved without ages: no band and no custom range.
      const noBands = await create('create-no-bands-0001', {
        ...minors,
        minorBands: [],
      });
      assert.equal(noBands.response.status, 422);
      const adultsWithMinorBand = await create('create-mixed-0001', {
        ...minors,
        audience: 'adults',
        minorBasis: null,
        adultBands: [],
      });
      assert.equal(adultsWithMinorBand.response.status, 422);
      // Adults have no grade or age grouping for minors.
      const adultsByGrade = await create('create-adult-grade-0001', {
        ...minors,
        audience: 'adults',
        minorBasis: 'grade',
        minorBands: [],
        adultBands: ['adult_early'],
      });
      assert.equal(adultsByGrade.response.status, 422);
      // Missing audience is refused by the contract.
      const missing = await client.POST(
        '/api/v1/organizations/{organizationId}/configured-programs',
        {
          headers,
          params: { path: org },
          body: {
            blueprintVersionId: null,
            title: 'No audience',
            description: 'x',
            idempotencyKey: 'create-missing-0001',
          } as never,
        },
      );
      assert.equal(missing.response.status, 400);

      const created = await create('create-young-makers-0001', minors);
      assert.equal(created.response.status, 200);
      const program = created.data;
      assert.ok(program?.settings);
      assert.equal(program.status, 'draft');
      assert.equal(program.versionState, 'draft');
      assert.equal(program.blueprint?.code, 'youth_enrichment');
      assert.equal(program.settings.audience.minAge, 8);
      assert.equal(program.settings.audience.maxAge, 17);
      assert.equal(program.settings.outcomes.isCredit, null);
      assert.deepEqual(
        program.steps.map((step) => [step.id, step.complete]),
        [
          ['start', true],
          ['audience', true],
          ['outcomes', false],
          ['rules', false],
          ['calendar', false],
          ['admission', false],
          ['pricing', false],
          ['website', false],
          ['review', false],
          ['publish', false],
        ],
      );
      assert.equal(program.settings.calendar.pattern, null);
      assert.equal(program.settings.calendar.ongoing, false);
      assert.equal(program.settings.rules.attendanceStyle, null);
      assert.deepEqual(program.settings.rules.eligibility, []);
      assert.equal(program.editable, true);

      // Replay returns the program; the same key with other values conflicts.
      const replay = await create('create-young-makers-0001', minors);
      assert.equal(replay.response.status, 200);
      assert.equal(replay.data?.programId, program.programId);
      const conflict = await create(
        'create-young-makers-0001',
        minors,
        youth.blueprintVersionId,
        'Another title',
      );
      assert.equal(conflict.response.status, 409);

      const read = await client.GET(
        '/api/v1/organizations/{organizationId}/programs/{programId}/configuration',
        { headers, params: { path: { ...org, programId: program.programId } } },
      );
      assert.equal(read.response.status, 200);
      assert.deepEqual(read.data, program);

      const versionPath = {
        ...org,
        programVersionId: program.programVersionId,
      };
      const outcomes = (
        idempotencyKey: string,
        expectedRevision: number,
        isCredit: boolean,
        isCertificate: boolean,
        list: {
          type: 'high_school' | 'ceu' | 'completion_certificate' | 'diploma';
          issuerOrganizationId?: string | null;
          issuerName?: string | null;
          unitType?: 'carnegie_unit' | null;
          unitAmount?: string | null;
          contactHours?: string | null;
          completionRule?: string | null;
        }[],
      ) =>
        client.PUT(
          '/api/v1/organizations/{organizationId}/program-versions/{programVersionId}/outcomes',
          {
            headers,
            params: { path: versionPath },
            body: {
              expectedRevision,
              isCredit,
              isCertificate,
              credentials: list.map((item) => ({
                issuerOrganizationId: null,
                issuerName: null,
                unitType: null,
                unitAmount: null,
                contactHours: null,
                certifyingBody: null,
                examName: null,
                completionRule: null,
                ...item,
              })),
              idempotencyKey,
            },
          },
        );

      // Credit without an issuer is refused, with the reason.
      const noIssuer = await outcomes('outcomes-no-issuer-01', 1, true, false, [
        { type: 'high_school', unitType: 'carnegie_unit', unitAmount: '0.5' },
      ]);
      assert.equal(noIssuer.response.status, 422);
      assert.match(
        (noIssuer.error as { message?: string } | undefined)?.message ?? '',
        /issuer/,
      );
      // A yes without a type, and a diploma without credit, are refused.
      assert.equal(
        (await outcomes('outcomes-empty-yes-01', 1, true, false, [])).response
          .status,
        422,
      );
      assert.equal(
        (
          await outcomes('outcomes-diploma-01', 1, false, true, [
            { type: 'diploma', issuerName: 'Prairie School' },
          ])
        ).response.status,
        422,
      );

      const awarded = await outcomes('outcomes-credit-ceu-01', 1, true, true, [
        {
          type: 'high_school',
          issuerName: 'Prairie High School',
          unitType: 'carnegie_unit',
          unitAmount: '0.50',
        },
        { type: 'ceu', issuerName: 'State Board', contactHours: '15' },
        {
          type: 'completion_certificate',
          completionRule: 'Attend 80% of sessions',
        },
      ]);
      assert.equal(awarded.response.status, 200);
      assert.equal(awarded.data?.revision, 2);
      assert.deepEqual(
        awarded.data?.outcomes.credentials.map((item) => [
          item.type,
          item.outcome,
          item.unitType,
          item.unitAmount,
          item.contactHours,
        ]),
        [
          ['high_school', 'credit', 'carnegie_unit', '0.5', null],
          ['ceu', 'credit', 'ceu', '1.5', '15'],
          ['completion_certificate', 'certificate', null, null, null],
        ],
      );
      // Replay returns the saved settings; a stale revision conflicts.
      const awardedAgain = await outcomes(
        'outcomes-credit-ceu-01',
        1,
        true,
        true,
        [
          {
            type: 'high_school',
            issuerName: 'Prairie High School',
            unitType: 'carnegie_unit',
            unitAmount: '0.50',
          },
          { type: 'ceu', issuerName: 'State Board', contactHours: '15' },
          {
            type: 'completion_certificate',
            completionRule: 'Attend 80% of sessions',
          },
        ],
      );
      assert.equal(awardedAgain.response.status, 200);
      assert.equal(awardedAgain.data?.revision, 2);
      assert.equal(
        (await outcomes('outcomes-stale-01', 1, false, false, [])).response
          .status,
        409,
      );

      // Issuers: the organization itself, and only organizations it has a
      // relationship with; units stay within the database's limits.
      const issuers = await client.GET(
        '/api/v1/organizations/{organizationId}/program-issuers',
        { headers, params: { path: org } },
      );
      assert.equal(issuers.response.status, 200);
      assert.deepEqual(
        issuers.data?.items.map((item) => [
          item.organizationId,
          item.relationship,
        ]),
        [[organizationId, 'self']],
      );
      const strangerIssuer = await outcomes(
        'outcomes-stranger-issuer-01',
        2,
        true,
        false,
        [
          {
            type: 'high_school',
            issuerOrganizationId: outsider.site.organizationId,
            unitType: 'carnegie_unit',
            unitAmount: '1',
          },
        ],
      );
      assert.equal(strangerIssuer.response.status, 422);
      const tooManyUnits = await outcomes(
        'outcomes-too-many-units-01',
        2,
        true,
        false,
        [
          {
            type: 'high_school',
            issuerName: 'Prairie High School',
            unitType: 'carnegie_unit',
            unitAmount: '5000',
          },
        ],
      );
      assert.equal(tooManyUnits.response.status, 422);

      // The audience changes at the current revision.
      const audience = await client.PUT(
        '/api/v1/organizations/{organizationId}/program-versions/{programVersionId}/audience',
        {
          headers,
          params: { path: versionPath },
          body: {
            expectedRevision: 2,
            audience: {
              ...minors,
              audience: 'both',
              adultBands: ['adult_senior'],
              familyParticipation: 'guardian_may_attend',
            },
            idempotencyKey: 'audience-both-0001',
          },
        },
      );
      assert.equal(audience.response.status, 200);
      assert.equal(audience.data?.revision, 3);
      assert.equal(audience.data?.audience.maxAge, null);
      const afterAudience = await client.GET(
        '/api/v1/organizations/{organizationId}/programs/{programId}/configuration',
        { headers, params: { path: { ...org, programId: program.programId } } },
      );
      assert.equal(afterAudience.data?.steps[2]?.complete, true);
      assert.equal(afterAudience.data?.settings?.audience.audience, 'both');

      // Rules: attendance, completion, eligibility beyond age and staffing.
      type RulesBody = {
        attendanceStyle: 'per_session' | 'daily_sign_in_out';
        minimumAttendancePercent: number | null;
        minimumSeatHours: string | null;
        assessmentRequired: boolean;
        learnersPerAdult: number | null;
        curriculumApprovalRequired: boolean;
        eligibility: {
          kind: 'residency' | 'prerequisite';
          description: string;
          verification: 'self_attested' | 'document';
        }[];
      };
      const fullRules: RulesBody = {
        attendanceStyle: 'daily_sign_in_out',
        minimumAttendancePercent: 80,
        minimumSeatHours: '12.50',
        assessmentRequired: true,
        learnersPerAdult: 12,
        curriculumApprovalRequired: true,
        eligibility: [
          {
            kind: 'residency',
            description: 'Lives in the Prairie school district',
            verification: 'document',
          },
          {
            kind: 'prerequisite',
            description: 'Finished Makers I',
            verification: 'self_attested',
          },
        ],
      };
      const setRules = (
        idempotencyKey: string,
        expectedRevision: number,
        rules: RulesBody,
        path = versionPath,
      ) =>
        client.PUT(
          '/api/v1/organizations/{organizationId}/program-versions/{programVersionId}/rules',
          {
            headers,
            params: { path },
            body: { expectedRevision, ...rules, idempotencyKey },
          },
        );
      // A blank condition, zero hours and more than ten conditions are refused.
      const blank = await setRules('rules-blank-0001', 3, {
        ...fullRules,
        eligibility: [
          { kind: 'residency', description: '   ', verification: 'document' },
        ],
      });
      assert.equal(blank.response.status, 422);
      assert.match(
        (blank.error as { message?: string } | undefined)?.message ?? '',
        /Describe condition 1/,
      );
      assert.equal(
        (
          await setRules('rules-zero-hours-01', 3, {
            ...fullRules,
            minimumSeatHours: '0',
          })
        ).response.status,
        422,
      );
      assert.equal(
        (
          await setRules('rules-eleven-0001', 3, {
            ...fullRules,
            eligibility: Array.from({ length: 11 }, (_, index) => ({
              kind: 'residency' as const,
              description: `Condition ${index + 1}`,
              verification: 'document' as const,
            })),
          })
        ).response.status,
        400,
      );
      const savedRules = await setRules('rules-saved-0001', 3, fullRules);
      assert.equal(savedRules.response.status, 200);
      assert.equal(savedRules.data?.revision, 4);
      assert.deepEqual(savedRules.data?.rules, {
        ...fullRules,
        minimumSeatHours: '12.5',
      });
      // Replay returns the saved settings; a stale revision conflicts.
      const savedAgain = await setRules('rules-saved-0001', 3, fullRules);
      assert.equal(savedAgain.response.status, 200);
      assert.equal(savedAgain.data?.revision, 4);
      assert.equal(
        (await setRules('rules-stale-0001', 3, fullRules)).response.status,
        409,
      );
      const afterRules = await client.GET(
        '/api/v1/organizations/{organizationId}/programs/{programId}/configuration',
        { headers, params: { path: { ...org, programId: program.programId } } },
      );
      assert.equal(afterRules.data?.steps[3]?.id, 'rules');
      assert.equal(afterRules.data?.steps[3]?.complete, true);
      assert.equal(afterRules.data?.settings?.rules.eligibility.length, 2);

      // Calendar: dates, the calendar it follows, meetings, delivery and site.
      const yearId = randomUUID();
      const outsiderYearId = randomUUID();
      const calendarId = randomUUID();
      const closureId = randomUUID();
      psql(
        database,
        `INSERT INTO academic_years(id, operation_id, name, starts_on, ends_on)
           VALUES ('${yearId}', '${founder.site.operationId}', '2027-28', '2027-08-16', '2028-05-26'),
                  ('${outsiderYearId}', '${outsider.site.operationId}', '2027-28', '2027-08-16', '2028-05-26');
         INSERT INTO academic_terms(id, year_id, name, starts_on, ends_on)
           VALUES ('${randomUUID()}', '${yearId}', 'Fall', '2027-08-16', '2027-12-17');
         INSERT INTO calendars(id, operation_id, name, timezone)
           VALUES ('${calendarId}', '${founder.site.operationId}', 'School calendar', 'America/Chicago');
         INSERT INTO calendar_events(id, calendar_id, title, kind, starts_at, ends_at, state)
           VALUES ('${closureId}', '${calendarId}', 'Thanksgiving', 'other', '2027-11-25 00:00-06', '2027-11-27 00:00-06', 'scheduled');
         INSERT INTO operation_closures(id, operation_id, event_id, name, kind, starts_on, ends_on, declared_by, cancelled_sessions)
           VALUES ('${closureId}', '${founder.site.operationId}', '${closureId}', 'Thanksgiving', 'holiday', '2027-11-25', '2027-11-26',
                   (SELECT id FROM persons ORDER BY created_at LIMIT 1), 0);`,
      );
      const choices = await client.GET(
        '/api/v1/organizations/{organizationId}/program-calendar-choices',
        { headers, params: { path: org } },
      );
      assert.equal(choices.response.status, 200);
      assert.deepEqual(
        choices.data?.sites.map((site) => site.siteId),
        [founder.site.siteId],
      );
      assert.deepEqual(
        choices.data?.academicYears.map((year) => year.academicYearId),
        [yearId],
      );
      assert.ok(choices.data?.timezones.includes('America/Chicago'));
      type CalendarBody = Omit<
        paths['/api/v1/organizations/{organizationId}/program-versions/{programVersionId}/calendar']['put']['requestBody']['content']['application/json'],
        'expectedRevision' | 'idempotencyKey'
      >;
      const setCalendar = (
        idempotencyKey: string,
        expectedRevision: number,
        calendar: CalendarBody,
      ) =>
        client.PUT(
          '/api/v1/organizations/{organizationId}/program-versions/{programVersionId}/calendar',
          {
            headers,
            params: { path: versionPath },
            body: { expectedRevision, ...calendar, idempotencyKey },
          },
        );
      const weekly: CalendarBody = {
        startsOn: '2027-09-07',
        endsOn: '2027-12-14',
        ongoing: false,
        reviewOn: null,
        calendarSource: 'own',
        academicYearId: null,
        dates: [
          {
            kind: 'closure',
            name: 'Fall break',
            startsOn: '2027-10-11',
            endsOn: '2027-10-15',
          },
          {
            kind: 'orientation',
            name: 'Family night',
            startsOn: '2027-09-02',
            endsOn: null,
          },
        ],
        pattern: 'weekly',
        daysOfWeek: ['thursday', 'tuesday'],
        startTime: '15:30',
        endTime: '17:00',
        timezone: 'America/Chicago',
        deliveryMode: 'onsite',
        onsiteDaysPerWeek: null,
        onsiteSupervised: false,
        siteId: founder.site.siteId,
      };
      // The API explains answers the database would refuse.
      const explained: [string, Partial<CalendarBody>, RegExp][] = [
        ['cal-no-end-0001', { endsOn: null }, /end date, or say/],
        ['cal-backward-01', { endsOn: '2027-09-01' }, /on or after the start/],
        ['cal-no-days-001', { daysOfWeek: [] }, /days learners meet/],
        ['cal-times-0001', { endTime: '15:00' }, /end after they start/],
        [
          'cal-term-0001',
          {
            dates: [
              {
                kind: 'term',
                name: 'Fall',
                startsOn: '2027-09-07',
                endsOn: null,
              },
            ],
          },
          /a term has one/,
        ],
        [
          'cal-blended-001',
          { deliveryMode: 'blended' },
          /days each week are on site/,
        ],
      ];
      for (const [key, change, message] of explained) {
        const refused = await setCalendar(key, 4, { ...weekly, ...change });
        assert.equal(refused.response.status, 422, key);
        assert.match(JSON.stringify(refused.error), message, key);
      }
      // The database refuses another organization's site and academic year,
      // and an unknown time zone.
      const refused: [string, Partial<CalendarBody>][] = [
        ['cal-site-0001', { siteId: outsider.site.siteId }],
        [
          'cal-year-0001',
          { calendarSource: 'academic_year', academicYearId: outsiderYearId },
        ],
        ['cal-zone-0001', { timezone: 'Mars/Olympus' }],
      ];
      for (const [key, change] of refused) {
        assert.equal(
          (await setCalendar(key, 4, { ...weekly, ...change })).response.status,
          422,
          key,
        );
      }
      const savedCalendar = await setCalendar('calendar-saved-01', 4, weekly);
      assert.equal(savedCalendar.response.status, 200);
      assert.equal(savedCalendar.data?.revision, 5);
      assert.deepEqual(savedCalendar.data?.calendar, {
        ...weekly,
        // Days are kept in week order.
        daysOfWeek: ['tuesday', 'thursday'],
        adoptedDates: [],
      });
      assert.equal(
        (await setCalendar('calendar-saved-01', 4, weekly)).data?.revision,
        5,
      );
      assert.equal(
        (await setCalendar('calendar-stale-01', 4, weekly)).response.status,
        409,
      );
      // Following the academic year shows its terms and its operation's
      // closures; an ongoing self-paced program keeps no meeting times.
      const following = await setCalendar('calendar-year-001', 5, {
        ...weekly,
        endsOn: null,
        ongoing: true,
        reviewOn: '2028-08-01',
        calendarSource: 'academic_year',
        academicYearId: yearId,
        dates: [],
        pattern: 'self_paced',
        daysOfWeek: [],
        startTime: null,
        endTime: null,
        deliveryMode: 'blended',
        onsiteDaysPerWeek: 2,
        onsiteSupervised: true,
      });
      assert.equal(following.response.status, 200);
      assert.equal(following.data?.revision, 6);
      assert.deepEqual(
        following.data?.calendar.adoptedDates.map((item) => [
          item.kind,
          item.name,
        ]),
        [
          ['term', 'Fall'],
          ['holiday', 'Thanksgiving'],
        ],
      );
      assert.equal(following.data?.calendar.onsiteDaysPerWeek, 2);
      assert.equal(following.data?.calendar.startTime, null);
      const afterCalendar = await client.GET(
        '/api/v1/organizations/{organizationId}/programs/{programId}/configuration',
        { headers, params: { path: { ...org, programId: program.programId } } },
      );
      assert.equal(afterCalendar.data?.steps[4]?.id, 'calendar');
      assert.equal(afterCalendar.data?.steps[4]?.complete, true);

      // Admission: method, commitment, places and registration windows.
      // Both commands answer with the program's settings.
      const putStep = (
        step: 'admission' | 'pricing',
        idempotencyKey: string,
        expectedRevision: number,
        answers: object,
      ) =>
        client.PUT(
          `/api/v1/organizations/{organizationId}/program-versions/{programVersionId}/${step}` as '/api/v1/organizations/{organizationId}/program-versions/{programVersionId}/admission',
          {
            headers,
            params: { path: versionPath },
            body: { expectedRevision, ...answers, idempotencyKey } as never,
          },
        );
      const admission = {
        admission: 'application',
        commitment: 'full_program',
        capacity: 24,
        waitlist: true,
        familyEnrollment: true,
        registrationWindows: [
          {
            label: 'Fall registration',
            opensOn: '2027-07-01',
            closesOn: '2027-08-20',
            lateUntil: '2027-09-03',
          },
        ],
      };
      const noCapacity = await putStep('admission', 'admit-waitlist-01', 6, {
        ...admission,
        capacity: null,
      });
      assert.equal(noCapacity.response.status, 422);
      assert.match(
        JSON.stringify(noCapacity.error),
        /waitlist needs a capacity/,
      );
      const lateBeforeClose = await putStep('admission', 'admit-late-0001', 6, {
        ...admission,
        registrationWindows: [
          { ...admission.registrationWindows[0], lateUntil: '2027-08-20' },
        ],
      });
      assert.equal(lateBeforeClose.response.status, 422);
      const admitted = await putStep(
        'admission',
        'admit-saved-0001',
        6,
        admission,
      );
      assert.equal(admitted.response.status, 200);
      assert.equal(admitted.data?.revision, 7);
      assert.deepEqual(admitted.data?.admission, admission);
      assert.equal(
        (await putStep('admission', 'admit-saved-0001', 6, admission)).data
          ?.revision,
        7,
      );

      // Pricing: the price model decides which answers are kept.
      const tuition = {
        priceModel: 'tuition',
        amount: '450.00',
        currency: 'USD',
        billingInterval: 'month',
        refundPolicy: 'custom',
        refundTerms: '  Full refund until the second session.  ',
        fundingSources: ['esa', 'scholarship', 'esa'],
      };
      const noTerms = await putStep('pricing', 'price-terms-0001', 7, {
        ...tuition,
        fundingSources: ['esa', 'scholarship'],
        refundTerms: ' ',
      });
      assert.equal(noTerms.response.status, 422);
      assert.match(JSON.stringify(noTerms.error), /refund terms/);
      assert.equal(
        (
          await putStep('pricing', 'price-no-amount-1', 7, {
            ...tuition,
            fundingSources: ['esa', 'scholarship'],
            amount: null,
          })
        ).response.status,
        422,
      );
      // Duplicate funding sources are refused by the schema.
      assert.equal(
        (await putStep('pricing', 'price-dupe-00001', 7, tuition)).response
          .status,
        400,
      );
      const priced = await putStep('pricing', 'price-saved-0001', 7, {
        ...tuition,
        fundingSources: ['esa', 'scholarship'],
      });
      assert.equal(priced.response.status, 200);
      assert.equal(priced.data?.revision, 8);
      // Tuition keeps no billing interval; amounts lose trailing zeros.
      assert.deepEqual(priced.data?.pricing, {
        priceModel: 'tuition',
        amount: '450',
        currency: 'USD',
        billingInterval: null,
        refundPolicy: 'custom',
        refundTerms: 'Full refund until the second session.',
        fundingSources: ['esa', 'scholarship'],
      });
      const free = await putStep('pricing', 'price-free-00001', 8, {
        ...tuition,
        priceModel: 'free',
        fundingSources: [],
      });
      assert.equal(free.response.status, 200);
      assert.deepEqual(free.data?.pricing, {
        priceModel: 'free',
        amount: null,
        currency: null,
        billingInterval: null,
        refundPolicy: null,
        refundTerms: null,
        fundingSources: [],
      });
      const afterPricing = await client.GET(
        '/api/v1/organizations/{organizationId}/programs/{programId}/configuration',
        { headers, params: { path: { ...org, programId: program.programId } } },
      );
      assert.deepEqual(
        afterPricing.data?.steps
          .slice(5)
          .map((step) => [step.id, step.complete]),
        [
          ['admission', true],
          ['pricing', true],
          ['website', false],
          ['review', false],
          ['publish', false],
        ],
      );

      // Website: the page's own words. Facts come from the answers.
      const pageBody = {
        headline: 'Build robots after school',
        summary: 'Young makers design, build and test robots in small teams.',
        highlights: ['Small teams', '  Real tools  '],
        sections: [
          {
            heading: 'What learners do',
            body: 'Each week they build and test a new mechanism.',
          },
        ],
        questions: [
          { question: 'What should they bring?', answer: 'Nothing at all.' },
        ],
      };
      const setPage = (
        idempotencyKey: string,
        expectedRevision: number,
        page: typeof pageBody,
      ) =>
        client.PUT(
          '/api/v1/organizations/{organizationId}/program-versions/{programVersionId}/page',
          {
            headers,
            params: { path: versionPath },
            body: { expectedRevision, ...page, idempotencyKey },
          },
        );
      const blankHeadline = await setPage('page-blank-00001', 9, {
        ...pageBody,
        headline: '  ',
      });
      assert.equal(blankHeadline.response.status, 422);
      assert.match(JSON.stringify(blankHeadline.error), /headline/);
      const written = await setPage('page-saved-00001', 9, pageBody);
      assert.equal(written.response.status, 200);
      assert.equal(written.data?.revision, 10);
      assert.deepEqual(written.data?.page, {
        ...pageBody,
        highlights: ['Small teams', 'Real tools'],
      });

      // Review: what follows from the answers, each with its reason.
      const reviewPath = {
        headers,
        params: { path: versionPath },
      };
      const review = await client.GET(
        '/api/v1/organizations/{organizationId}/program-versions/{programVersionId}/review',
        reviewPath,
      );
      assert.equal(review.response.status, 200);
      const ids = (items: { id: string; reason: string }[] | undefined) =>
        (items ?? []).map((item) => item.id);
      assert.ok(ids(review.data?.organization).includes('staff_screening'));
      assert.ok(ids(review.data?.families).includes('birth_date'));
      assert.ok(ids(review.data?.families).includes('application'));
      assert.ok(
        ids(review.data?.acknowledgements).includes('guardian_consent'),
      );
      assert.ok(ids(review.data?.acknowledgements).includes('waitlist'));
      assert.ok(
        [
          ...(review.data?.organization ?? []),
          ...(review.data?.families ?? []),
          ...(review.data?.acknowledgements ?? []),
        ].every((item) => item.reason.startsWith('Because ')),
      );
      assert.ok(ids(review.data?.claims).includes('credit'));
      assert.equal(review.data?.current, null);
      const confirm = (
        idempotencyKey: string,
        expectedRevision: number,
        jurisdictionId: string | null,
      ) =>
        client.PUT(
          '/api/v1/organizations/{organizationId}/program-versions/{programVersionId}/review',
          {
            ...reviewPath,
            body: { expectedRevision, jurisdictionId, idempotencyKey },
          },
        );
      assert.equal(
        (await confirm('review-unknown-01', 10, randomUUID())).response.status,
        422,
      );
      const confirmed = await confirm('review-saved-0001', 10, null);
      assert.equal(confirmed.response.status, 200);
      assert.equal(confirmed.data?.revision, 11);
      assert.equal(confirmed.data?.review.current, true);
      assert.equal(confirmed.data?.review.reviewedRevision, 11);

      // A locked blueprint field refuses another value.
      psql(
        database,
        `INSERT INTO program_blueprints(id, owner_id, code, title, summary, position)
         VALUES ('${randomUUID()}', '${organizationId}', 'adults_only_series', 'Adults only series', 'Adults only.', 1);
         INSERT INTO program_blueprint_versions(id, blueprint_id, revision, state, settings, published_at)
         SELECT '${randomUUID()}', id, 1, 'published',
           '{"fields":{"audience":{"kind":"locked","value":"adults"}}}', now()
         FROM program_blueprints WHERE code = 'adults_only_series';`,
      );
      const own = (
        await client.GET(
          '/api/v1/organizations/{organizationId}/program-blueprints',
          {
            headers,
            params: { path: org },
          },
        )
      ).data?.items.find((item) => item.code === 'adults_only_series');
      assert.equal(own?.owner, 'organization');
      assert.deepEqual(own?.fields.audience, {
        kind: 'locked',
        value: 'adults',
      });
      const locked = await create(
        'create-locked-0001',
        minors,
        own?.blueprintVersionId ?? null,
      );
      assert.equal(locked.response.status, 422);
      const allowed = await create(
        'create-locked-0002',
        {
          ...minors,
          audience: 'adults',
          minorBasis: null,
          minorBands: [],
          adultBands: ['adult_early'],
        },
        own?.blueprintVersionId ?? null,
        'Adults only',
      );
      assert.equal(allowed.response.status, 200);

      // A locked rules answer refuses another value and accepts its own.
      psql(
        database,
        `UPDATE program_blueprint_versions
           SET settings = jsonb_set(settings, '{fields,attendanceStyle}', '{"kind":"locked","value":"per_session"}')
         WHERE blueprint_id = (SELECT id FROM program_blueprints WHERE code = 'adults_only_series');`,
      );
      const allowedPath = {
        ...org,
        programVersionId: allowed.data?.programVersionId ?? '',
      };
      const simpleRules: RulesBody = {
        ...fullRules,
        attendanceStyle: 'daily_sign_in_out',
        eligibility: [],
      };
      assert.equal(
        (await setRules('rules-locked-0001', 1, simpleRules, allowedPath))
          .response.status,
        422,
      );
      assert.equal(
        (
          await setRules(
            'rules-locked-0002',
            1,
            { ...simpleRules, attendanceStyle: 'per_session' },
            allowedPath,
          )
        ).response.status,
        200,
      );

      // Each command left an audit event.
      const audited = psql(
        database,
        `SELECT count(*) FROM audit_events WHERE object_type = 'program_command'
           AND action IN ('create_configured_program','set_program_outcomes','set_program_audience','set_program_rules','set_program_calendar','set_program_admission','set_program_pricing')`,
      );
      assert.equal(audited, '11');

      // Age exceptions: one learner in one class, requested with a reason
      // and decided by someone who manages the class's site or the
      // organization.
      const offeringId = randomUUID();
      const offeringVersionId = randomUUID();
      const deploymentId = randomUUID();
      const classId = randomUUID();
      const learnerId = randomUUID();
      psql(
        database,
        `INSERT INTO offerings(id, program_id, title, status)
           VALUES ('${offeringId}', '${program.programId}', 'Young Makers', 'available');
         INSERT INTO offering_versions(id, offering_id, program_version_id, revision, configuration, state)
           VALUES ('${offeringVersionId}', '${offeringId}', '${program.programVersionId}', 1, '{}', 'published');
         INSERT INTO deployments(id, operation_id, offering_version_id, name, state)
           VALUES ('${deploymentId}', '${founder.site.operationId}', '${offeringVersionId}', 'Spring', 'active');
         INSERT INTO deployment_sites(id, deployment_id, site_id)
           VALUES ('${randomUUID()}', '${deploymentId}', '${founder.site.siteId}');
         INSERT INTO classes(id, deployment_id, title, state, delivery_mode)
           VALUES ('${classId}', '${deploymentId}', 'Makers lab', 'active', 'onsite');
         INSERT INTO persons(id, given_name, family_name, status)
           VALUES ('${learnerId}', 'Grace', 'Hopper', 'active');`,
      );
      const requestException = (idempotencyKey: string, reason: string) =>
        client.POST(
          '/api/v1/organizations/{organizationId}/program-age-exceptions',
          {
            headers,
            params: { path: org },
            body: { classId, personId: learnerId, reason, idempotencyKey },
          },
        );
      // Not while the program disallows exceptions.
      assert.equal(
        (await requestException('exception-disallowed-01', 'Older sibling.'))
          .response.status,
        422,
      );
      psql(
        database,
        `UPDATE program_version_settings SET age_exceptions_allowed = true
         WHERE program_version_id = '${program.programVersionId}'`,
      );
      const requested = await requestException(
        'exception-request-0001',
        'Older sibling joins with the family.',
      );
      assert.equal(requested.response.status, 200);
      assert.equal(requested.data?.state, 'requested');
      assert.equal(requested.data?.personName, 'Grace Hopper');
      assert.equal(requested.data?.classTitle, 'Makers lab');
      assert.equal(requested.data?.mayDecide, true);
      // Replay returns the same request; a second open request conflicts.
      const requestedAgain = await requestException(
        'exception-request-0001',
        'Older sibling joins with the family.',
      );
      assert.equal(requestedAgain.data?.id, requested.data?.id);
      assert.equal(
        (await requestException('exception-request-0002', 'Again.')).response
          .status,
        409,
      );
      const exceptionId = requested.data?.id ?? '';
      const decide = (
        idempotencyKey: string,
        expectedRevision: number,
        decision: 'approve' | 'decline' | 'revoke',
      ) =>
        client.POST(
          '/api/v1/organizations/{organizationId}/program-age-exceptions/{exceptionId}/decision',
          {
            headers,
            params: { path: { ...org, exceptionId } },
            body: { expectedRevision, decision, note: null, idempotencyKey },
          },
        );
      assert.equal(
        (await decide('exception-revoke-early-01', 1, 'revoke')).response
          .status,
        422,
      );
      const approved = await decide('exception-approve-0001', 1, 'approve');
      assert.equal(approved.response.status, 200);
      assert.equal(approved.data?.state, 'approved');
      assert.equal(approved.data?.revision, 2);
      assert.equal(
        (await decide('exception-approve-stale-01', 1, 'decline')).response
          .status,
        409,
      );
      const listed = await client.GET(
        '/api/v1/organizations/{organizationId}/program-age-exceptions',
        { headers, params: { path: org, query: { classId } } },
      );
      assert.equal(listed.response.status, 200);
      assert.deepEqual(
        listed.data?.items.map((item) => [item.id, item.state]),
        [[exceptionId, 'approved']],
      );

      // Publication: three separate actions. A change after the review
      // makes it stale, so publishing waits for a new confirmation.
      const changed = await setPage('page-changed-0001', 11, {
        ...pageBody,
        summary: 'Young makers design, build and test robots together.',
      });
      assert.equal(changed.data?.review.current, false);
      const publish = (idempotencyKey: string, expectedRevision: number) =>
        client.POST(
          '/api/v1/organizations/{organizationId}/program-versions/{programVersionId}/publication',
          { ...reviewPath, body: { expectedRevision, idempotencyKey } },
        );
      const stale = await publish('publish-stale-001', 12);
      assert.equal(stale.response.status, 422);
      assert.equal(
        (await confirm('review-again-0001', 12, null)).data?.revision,
        13,
      );
      const published = await publish('publish-saved-001', 13);
      assert.equal(published.response.status, 200);
      assert.equal(published.data?.registrationOpen, false);
      assert.equal(published.data?.pageLive, false);
      assert.equal(
        (await publish('publish-saved-001', 13)).data?.offeringId,
        published.data?.offeringId,
      );
      const afterPublish = await client.GET(
        '/api/v1/organizations/{organizationId}/programs/{programId}/configuration',
        { headers, params: { path: { ...org, programId: program.programId } } },
      );
      assert.equal(afterPublish.data?.versionState, 'published');
      assert.equal(afterPublish.data?.status, 'active');
      assert.equal(afterPublish.data?.editable, false);
      assert.equal(afterPublish.data?.steps[9]?.complete, true);
      assert.equal(
        psql(
          database,
          `SELECT o.status || ':' || ov.state FROM offerings o
             JOIN offering_versions ov ON ov.offering_id = o.id
            WHERE o.id = '${published.data?.offeringId}'`,
        ),
        'available:published',
      );
      // The published answers no longer change.
      assert.equal(
        (await setPage('page-after-pub-01', 13, pageBody)).response.status,
        422,
      );
      // The page is not public until it is put live.
      const publicPage = () =>
        client.GET('/api/v1/public/programs/{programId}', {
          params: { path: { programId: program.programId } },
        });
      assert.equal((await publicPage()).response.status, 404);
      const release = (
        path: 'registration' | 'page-state',
        idempotencyKey: string,
        expectedRevision: number,
        value: boolean,
      ) =>
        client.PUT(
          `/api/v1/organizations/{organizationId}/program-versions/{programVersionId}/${path}` as '/api/v1/organizations/{organizationId}/program-versions/{programVersionId}/registration',
          {
            ...reviewPath,
            body: (path === 'registration'
              ? { expectedRevision, open: value, idempotencyKey }
              : { expectedRevision, live: value, idempotencyKey }) as never,
          },
        );
      const opened = await release(
        'registration',
        'registration-open-1',
        1,
        true,
      );
      assert.equal(opened.response.status, 200);
      assert.equal(opened.data?.registrationOpen, true);
      assert.equal(opened.data?.revision, 2);
      assert.equal(
        (await release('registration', 'registration-stale', 1, true)).response
          .status,
        409,
      );
      const live = await release('page-state', 'page-live-000001', 2, true);
      assert.equal(live.data?.pageLive, true);
      const shown = await publicPage();
      assert.equal(shown.response.status, 200);
      assert.equal(shown.data?.registrationOpen, true);
      assert.equal(
        shown.data?.settings.page.summary,
        'Young makers design, build and test robots together.',
      );
      assert.equal(shown.data?.settings.pricing.priceModel, 'free');
      // Someone reading the page joins where registration is open to anyone.
      assert.deepEqual(shown.data?.offerings, []);
      const appointment = randomUUID();
      const appointed = await client.POST(
        '/api/v1/organizations/{organizationId}/role-assignments',
        {
          headers,
          params: { path: org },
          body: {
            assignmentId: appointment,
            personId: founder.personId,
            roleCode: 'registrar',
            scopeKind: 'operation',
            scopeId: founder.site.operationId,
          },
        },
      );
      assert.equal(
        appointed.response.status,
        201,
        JSON.stringify(appointed.error),
      );
      await client.POST('/api/v1/role-assignments/{assignmentId}/acceptance', {
        headers,
        params: { path: { assignmentId: appointment } },
      });
      const joinable = await client.POST(
        '/api/v1/classes/{classId}/registration',
        {
          headers,
          params: { path: { classId } },
          body: {
            open: true,
            audience: 'open',
            idempotencyKey: 'makers-lab-open-01',
          },
        },
      );
      assert.equal(
        joinable.response.status,
        200,
        JSON.stringify(joinable.error),
      );
      const offered = (await publicPage()).data?.offerings;
      assert.equal(offered?.length, 1);
      assert.equal(offered?.[0]?.deploymentId, deploymentId);
      assert.equal(offered?.[0]?.siteNames.length, 1);
      const down = await release('page-state', 'page-down-000001', 3, false);
      assert.equal(down.data?.pageLive, false);
      assert.equal((await publicPage()).response.status, 404);

      // Another organization's admin cannot read or change the program.
      credentials.replace(outsider.credential ?? '');
      const otherHeaders = {
        'X-Becomuna-Organization': outsider.site.organizationId,
      };
      const foreign = await client.GET(
        '/api/v1/organizations/{organizationId}/programs/{programId}/configuration',
        {
          headers: otherHeaders,
          params: {
            path: {
              organizationId: outsider.site.organizationId,
              programId: program.programId,
            },
          },
        },
      );
      assert.equal(foreign.response.status, 404);
      const foreignWrite = await client.PUT(
        '/api/v1/organizations/{organizationId}/program-versions/{programVersionId}/audience',
        {
          headers: otherHeaders,
          params: {
            path: {
              organizationId: outsider.site.organizationId,
              programVersionId: program.programVersionId,
            },
          },
          body: {
            expectedRevision: 3,
            audience: minors,
            idempotencyKey: 'audience-foreign-0001',
          },
        },
      );
      assert.equal(foreignWrite.response.status, 404);
      const namedForeign = await client.GET(
        '/api/v1/organizations/{organizationId}/program-blueprints',
        { headers: otherHeaders, params: { path: org } },
      );
      assert.equal(namedForeign.response.status, 404);
      // Nor see or decide its age exceptions.
      const foreignExceptions = await client.GET(
        '/api/v1/organizations/{organizationId}/program-age-exceptions',
        { headers: otherHeaders, params: { path: org } },
      );
      assert.equal(foreignExceptions.response.status, 404);
      const foreignDecision = await client.POST(
        '/api/v1/organizations/{organizationId}/program-age-exceptions/{exceptionId}/decision',
        {
          headers: { 'X-Becomuna-Organization': organizationId },
          params: { path: { ...org, exceptionId } },
          body: {
            expectedRevision: 2,
            decision: 'revoke',
            note: null,
            idempotencyKey: 'exception-foreign-0001',
          },
        },
      );
      assert.ok([403, 404].includes(foreignDecision.response.status));
    } finally {
      await app?.close();
      psql(admin, `DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
    }
  },
);
