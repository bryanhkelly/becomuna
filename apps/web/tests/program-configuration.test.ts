import assert from 'node:assert/strict';
import { test } from 'node:test';
import type {
  ProgramAdmissionDraft,
  ProgramAudienceDraft,
  ProgramCalendarDraft,
  ProgramPricingDraft,
  ProgramRulesDraft,
  ProgramWebsiteDraft,
} from '@becomuna/brentwood/pages';
import {
  admissionBody,
  admissionCheck,
  answeredAudience,
  audienceBody,
  audienceErrors,
  blueprintAudience,
  calendarBody,
  calendarCheck,
  calendarRules,
  credentialBody,
  outcomesCheck,
  pageBody,
  pageCheck,
  pricingBody,
  pricingCheck,
  rulesBody,
  rulesCheck,
  reviewCheck,
  reviewSections,
  rulesFor,
  savedCalendar,
  savedPage,
  savedOutcomes,
  savedPricing,
  savedRules,
  type Blueprint,
  type Options,
} from '../src/lib/program-configuration.js';

const draft: ProgramAudienceDraft = {
  audience: 'minors',
  minorBasis: 'grade',
  minorBands: ['grade_6_8'],
  adultBands: [],
  customMinAge: '',
  customMaxAge: '',
  ageMeasuredOn: 'program_start',
  ageCutoffDate: '',
  familyParticipation: 'none',
  ageExceptionsAllowed: false,
};

const fields: Blueprint['fields'] = {
  audience: { kind: 'locked', value: 'minors' },
  minorBasis: { kind: 'defaulted', value: 'grade' },
  minorBands: { kind: 'defaulted', value: ['grade_k_2', 'grade_3_5'] },
  ageMeasuredOn: { kind: 'defaulted', value: 'program_start' },
  familyParticipation: { kind: 'open' },
  isCredit: { kind: 'defaulted', value: false },
  isCertificate: { kind: 'defaulted', value: true },
  credentialTypes: { kind: 'defaulted', value: ['completion_certificate'] },
};

const type = (
  key: string,
  outcome: 'credit' | 'certificate',
  needs: Partial<Options['credentialTypes'][number]> = {},
) =>
  ({
    key,
    outcome,
    label: key,
    requiresIssuer: false,
    requiresUnits: false,
    requiresContactHours: false,
    requiresCertifyingBody: false,
    requiresExamName: false,
    requiresCompletionRule: false,
    requiresCredit: false,
    ...needs,
  }) as Options['credentialTypes'][number];

const options = {
  bands: [],
  unitTypes: ['carnegie_unit', 'ceu'],
  ageMeasuredOn: ['program_start', 'cutoff_date', 'enrollment_date'],
  familyParticipation: ['none', 'guardian_may_attend', 'guardian_must_attend'],
  attendanceStyles: ['per_session', 'daily_sign_in_out'],
  eligibilityKinds: [{ key: 'residency', label: 'Where they live' }],
  eligibilityVerifications: [
    { key: 'document', label: 'A document is uploaded' },
  ],
  credentialTypes: [
    type('high_school', 'credit', {
      requiresIssuer: true,
      requiresUnits: true,
    }),
    type('ceu', 'credit', { requiresIssuer: true, requiresContactHours: true }),
    type('completion_certificate', 'certificate', {
      requiresCompletionRule: true,
    }),
  ],
} as unknown as Options;

void test('a blueprint fills in its answers and leaves open fields at their defaults', () => {
  const filled = blueprintAudience(fields);
  assert.equal(filled.audience, 'minors');
  assert.deepEqual(filled.minorBands, ['grade_k_2', 'grade_3_5']);
  assert.equal(filled.familyParticipation, 'none');
  assert.deepEqual(
    rulesFor(
      fields,
      ['audience', 'minorBands', 'familyParticipation'],
      'Enrichment',
    ),
    {
      audience: { kind: 'locked', source: 'Enrichment' },
      minorBands: { kind: 'defaulted', source: 'Enrichment' },
    },
  );
  // Family participation is open, so the step is not answered completely.
  assert.equal(answeredAudience(fields), false);
  assert.equal(
    answeredAudience({
      ...fields,
      familyParticipation: { kind: 'defaulted', value: 'none' },
    }),
    true,
  );
});

void test('the audience body sends only the chosen audiences and a cutoff date only when used', () => {
  const both = audienceBody({
    ...draft,
    audience: 'adults',
    adultBands: ['adult_core'],
    ageCutoffDate: '2027-09-01',
  });
  assert.equal(both.minorBasis, null);
  assert.deepEqual(both.minorBands, []);
  assert.deepEqual(both.adultBands, ['adult_core']);
  assert.equal(both.ageCutoffDate, null);
  const custom = audienceBody({
    ...draft,
    customMinAge: '9',
    customMaxAge: '',
    ageMeasuredOn: 'cutoff_date',
    ageCutoffDate: '2027-09-01',
  });
  assert.equal(custom.customMinAge, 9);
  assert.equal(custom.customMaxAge, null);
  assert.equal(custom.ageCutoffDate, '2027-09-01');
});

void test('audience checks explain bands, custom ranges and the cutoff date', () => {
  assert.deepEqual(audienceErrors(draft), {});
  assert.match(
    audienceErrors({ ...draft, minorBands: [] }).minorBands ?? '',
    /at least one grade or age band/,
  );
  // A custom range can stand in for bands.
  assert.deepEqual(
    audienceErrors({
      ...draft,
      minorBands: [],
      customMinAge: '9',
      customMaxAge: '12',
    }),
    {},
  );
  assert.match(
    audienceErrors({ ...draft, customMinAge: '9', customMaxAge: '19' })
      .customMaxAge ?? '',
    /17 or younger/,
  );
  assert.match(
    audienceErrors({
      ...draft,
      audience: 'adults',
      adultBands: [],
      customMinAge: '16',
    }).customMinAge ?? '',
    /18 or older/,
  );
  assert.match(
    audienceErrors({ ...draft, ageMeasuredOn: 'cutoff_date' }).ageCutoffDate ??
      '',
    /cutoff date/,
  );
});

void test('outcome checks need an answer, a kind for each yes and each kind its details', () => {
  const none = outcomesCheck(
    { isCredit: null, isCertificate: null, credentials: [] },
    options,
  );
  assert.ok(none.errors.isCredit);
  assert.ok(none.errors.isCertificate);
  const empty = outcomesCheck(
    { isCredit: true, isCertificate: false, credentials: [] },
    options,
  );
  assert.match(empty.errors.isCredit ?? '', /at least one kind of credit/);
  const blank = {
    type: 'high_school',
    issuerName: '',
    unitType: '',
    unitAmount: '',
    contactHours: '',
    certifyingBody: '',
    examName: '',
    completionRule: '',
  };
  const details = outcomesCheck(
    { isCredit: true, isCertificate: false, credentials: [blank] },
    options,
  );
  assert.ok(details.errors.credentials);
  assert.deepEqual(Object.keys(details.credentialErrors['high_school'] ?? {}), [
    'issuerName',
    'unitType',
    'unitAmount',
  ]);
  const complete = outcomesCheck(
    {
      isCredit: true,
      isCertificate: false,
      credentials: [
        {
          ...blank,
          issuerName: 'Riverbend High School',
          unitType: 'carnegie_unit',
          unitAmount: '0.5',
        },
      ],
    },
    options,
  );
  assert.deepEqual(complete.errors, {});
  assert.deepEqual(
    credentialBody({
      ...blank,
      issuerName: ' Riverbend High School ',
      unitType: 'carnegie_unit',
      unitAmount: '0.5',
    }),
    {
      type: 'high_school',
      issuerOrganizationId: null,
      issuerName: 'Riverbend High School',
      unitType: 'carnegie_unit',
      unitAmount: '0.5',
      contactHours: null,
      certifyingBody: null,
      examName: null,
      completionRule: null,
    },
  );
});

void test('unanswered outcomes start from the blueprint, saved ones from the settings', () => {
  const suggested = savedOutcomes(null, fields);
  assert.equal(suggested.isCredit, false);
  assert.equal(suggested.isCertificate, true);
  assert.deepEqual(
    suggested.credentials.map((item) => item.type),
    ['completion_certificate'],
  );
  assert.deepEqual(savedOutcomes(null, undefined), {
    isCredit: null,
    isCertificate: null,
    credentials: [],
  });
});

void test('a listed issuer organization replaces the typed name, and units keep the API limits', () => {
  const base = {
    type: 'high_school',
    issuerName: 'Prairie High School',
    unitType: 'carnegie_unit',
    unitAmount: '0.5',
    contactHours: '',
    certifyingBody: '',
    examName: '',
    completionRule: '',
  };
  const listed = credentialBody({
    ...base,
    issuerOrganizationId: '5b0f7c1e-0000-4000-8000-000000000001',
  });
  assert.equal(
    listed.issuerOrganizationId,
    '5b0f7c1e-0000-4000-8000-000000000001',
  );
  assert.equal(listed.issuerName, null);
  const named = credentialBody({ ...base, issuerOrganizationId: '' });
  assert.equal(named.issuerOrganizationId, null);
  assert.equal(named.issuerName, 'Prairie High School');

  const options = {
    credentialTypes: [
      {
        key: 'high_school',
        outcome: 'credit',
        label: 'High school credit',
        requiresIssuer: true,
        requiresUnits: true,
        requiresContactHours: false,
        requiresCertifyingBody: false,
        requiresExamName: false,
        requiresCompletionRule: false,
        requiresCredit: false,
      },
    ],
  } as unknown as Options;
  const check = (item: typeof base & { issuerOrganizationId?: string }) =>
    outcomesCheck(
      { isCredit: true, isCertificate: false, credentials: [item] },
      options,
    ).credentialErrors['high_school'] ?? {};
  assert.equal(
    check({ ...base, issuerName: '', issuerOrganizationId: 'org' }).issuerName,
    undefined,
  );
  assert.ok(check({ ...base, issuerName: '' }).issuerName);
  assert.ok(check({ ...base, unitAmount: '0.125' }).unitAmount);
  assert.ok(check({ ...base, unitAmount: '5000' }).unitAmount);
  assert.equal(check(base).unitAmount, undefined);
});

const rulesDraft: ProgramRulesDraft = {
  attendanceStyle: 'per_session',
  minimumAttendancePercent: '',
  minimumSeatHours: '',
  assessmentRequired: false,
  eligibility: [],
  learnersPerAdult: '',
  curriculumApprovalRequired: false,
};

void test('rules need an attendance method and keep numbers within their limits', () => {
  assert.deepEqual(rulesCheck(rulesDraft).errors, {});
  assert.match(
    rulesCheck({ ...rulesDraft, attendanceStyle: '' }).errors.attendanceStyle ??
      '',
    /how attendance is taken/,
  );
  const limits = rulesCheck({
    ...rulesDraft,
    minimumAttendancePercent: '101',
    minimumSeatHours: '0',
    learnersPerAdult: '2.5',
  }).errors;
  assert.ok(limits.minimumAttendancePercent);
  assert.ok(limits.minimumSeatHours);
  assert.ok(limits.learnersPerAdult);
  assert.deepEqual(
    rulesCheck({
      ...rulesDraft,
      minimumAttendancePercent: '80',
      minimumSeatHours: '12.5',
      learnersPerAdult: '10',
    }).errors,
    {},
  );
});

void test('each eligibility condition needs a kind, a description and how it is checked', () => {
  const check = rulesCheck({
    ...rulesDraft,
    eligibility: [
      {
        kind: 'residency',
        description: 'Lives nearby',
        verification: 'document',
      },
      { kind: '', description: '  ', verification: '' },
    ],
  });
  assert.match(check.errors.eligibility ?? '', /need more details/);
  assert.equal(check.eligibilityErrors[0], undefined);
  assert.deepEqual(Object.keys(check.eligibilityErrors[1] ?? {}), [
    'kind',
    'description',
    'verification',
  ]);
});

void test('the rules body sends numbers, trimmed text and null for empty answers', () => {
  assert.deepEqual(
    rulesBody({
      ...rulesDraft,
      attendanceStyle: 'daily_sign_in_out',
      minimumAttendancePercent: '80',
      minimumSeatHours: ' 12.5 ',
      eligibility: [
        {
          kind: 'prerequisite',
          description: ' Finished Makers I ',
          verification: 'self_attested',
        },
      ],
    }),
    {
      attendanceStyle: 'daily_sign_in_out',
      minimumAttendancePercent: 80,
      minimumSeatHours: '12.5',
      assessmentRequired: false,
      learnersPerAdult: null,
      curriculumApprovalRequired: false,
      eligibility: [
        {
          kind: 'prerequisite',
          description: 'Finished Makers I',
          verification: 'self_attested',
        },
      ],
    },
  );
});

void test('unanswered rules start from the blueprint, saved ones from the settings', () => {
  assert.deepEqual(
    savedRules(null, {
      attendanceStyle: { kind: 'locked', value: 'daily_sign_in_out' },
      learnersPerAdult: { kind: 'defaulted', value: 10 },
    }),
    {
      ...rulesDraft,
      attendanceStyle: 'daily_sign_in_out',
      learnersPerAdult: '10',
    },
  );
  assert.equal(savedRules(null, undefined).attendanceStyle, '');
});

const calendarDraft: ProgramCalendarDraft = {
  startsOn: '2027-09-07',
  endsOn: '2027-12-14',
  ongoing: false,
  reviewOn: '',
  calendarSource: 'own',
  academicYearId: '',
  dates: [],
  pattern: 'weekly',
  daysOfWeek: ['tuesday'],
  startTime: '15:30',
  endTime: '17:00',
  timezone: 'America/Chicago',
  deliveryMode: 'onsite',
  onsiteDaysPerWeek: '',
  onsiteSupervised: false,
  siteId: 'site-1',
};

void test('a calendar needs dates, a pattern with its days and times, delivery and a site', () => {
  assert.deepEqual(calendarCheck(calendarDraft).errors, {});
  const missing = calendarCheck({
    ...calendarDraft,
    endsOn: '',
    daysOfWeek: [],
    endTime: '15:00',
    deliveryMode: 'blended',
    siteId: '',
  }).errors;
  assert.match(missing.endsOn ?? '', /end date/);
  assert.ok(missing.daysOfWeek);
  assert.match(missing.endTime ?? '', /after the start/);
  assert.ok(missing.onsiteDaysPerWeek);
  assert.ok(missing.siteId);
  // Ongoing programs need a review date instead of an end.
  const ongoing = calendarCheck({
    ...calendarDraft,
    ongoing: true,
    endsOn: '',
  });
  assert.equal(ongoing.errors.endsOn, undefined);
  assert.ok(ongoing.errors.reviewOn);
  // Self-paced programs have no meeting times.
  assert.deepEqual(
    calendarCheck({
      ...calendarDraft,
      pattern: 'self_paced',
      daysOfWeek: [],
      startTime: '',
      endTime: '',
    }).errors,
    {},
  );
  const rows = calendarCheck({
    ...calendarDraft,
    dates: [{ kind: 'term', name: ' ', startsOn: '2027-09-07', endsOn: '' }],
  });
  assert.ok(rows.errors.dates);
  assert.deepEqual(Object.keys(rows.dateErrors[0] ?? {}), ['name', 'endsOn']);
});

void test('the calendar body sends only what the pattern and delivery use', () => {
  const body = calendarBody({
    ...calendarDraft,
    ongoing: true,
    reviewOn: '2028-08-01',
    pattern: 'self_paced',
    daysOfWeek: ['tuesday'],
    deliveryMode: 'blended',
    onsiteDaysPerWeek: '2',
    dates: [
      {
        kind: 'holiday',
        name: ' Labor Day ',
        startsOn: '2027-09-06',
        endsOn: '',
      },
    ],
  });
  assert.equal(body.endsOn, null);
  assert.equal(body.reviewOn, '2028-08-01');
  assert.deepEqual(body.daysOfWeek, []);
  assert.equal(body.startTime, null);
  assert.equal(body.onsiteDaysPerWeek, 2);
  assert.deepEqual(body.dates, [
    {
      kind: 'holiday',
      name: 'Labor Day',
      startsOn: '2027-09-06',
      endsOn: null,
    },
  ]);
  assert.equal(calendarBody(calendarDraft).academicYearId, null);
});

void test('an unanswered calendar starts from the blueprint and the only site', () => {
  const suggested = savedCalendar(
    null,
    {
      end: { kind: 'defaulted', value: 'ongoing' },
      calendarSource: { kind: 'defaulted', value: 'district' },
      delivery: { kind: 'locked', value: 'blended' },
    },
    {
      sites: [
        {
          siteId: 'site-1',
          name: 'Prairie Learning',
          kind: 'physical',
          timezone: 'America/Chicago',
        },
      ],
      academicYears: [],
      timezones: ['America/Chicago'],
    },
  );
  assert.equal(suggested.ongoing, true);
  assert.equal(suggested.calendarSource, 'academic_year');
  assert.equal(suggested.deliveryMode, 'blended');
  assert.equal(suggested.siteId, 'site-1');
  assert.equal(suggested.timezone, 'America/Chicago');
  assert.deepEqual(
    calendarRules({ delivery: { kind: 'locked', value: 'blended' } }, 'Camp'),
    { deliveryMode: { kind: 'locked', source: 'Camp' } },
  );
});

const admissionDraft: ProgramAdmissionDraft = {
  admission: 'direct',
  commitment: 'full_program',
  capacity: '',
  waitlist: false,
  familyEnrollment: false,
  registrationWindows: [],
};

void test('admission needs a method and commitment, and a waitlist needs a capacity', () => {
  assert.deepEqual(admissionCheck(admissionDraft).errors, {});
  const errors = admissionCheck({
    ...admissionDraft,
    admission: '',
    waitlist: true,
    registrationWindows: [
      {
        label: 'Fall',
        opensOn: '2027-07-01',
        closesOn: '2027-06-01',
        lateUntil: '',
      },
    ],
  });
  assert.ok(errors.errors.admission);
  assert.match(errors.errors.waitlist ?? '', /capacity/);
  assert.ok(errors.windowErrors[0]?.closesOn);
  assert.deepEqual(
    admissionBody({ ...admissionDraft, capacity: ' 24 ', waitlist: true }),
    {
      admission: 'direct',
      commitment: 'full_program',
      capacity: 24,
      waitlist: true,
      familyEnrollment: false,
      registrationWindows: [],
    },
  );
});

const pricingDraft: ProgramPricingDraft = {
  priceModel: 'subscription',
  amount: '45',
  currency: 'USD',
  billingInterval: 'month',
  refundPolicy: 'prorated',
  refundTerms: '',
  fundingSources: ['esa'],
};

void test('pricing keeps only what the price model uses', () => {
  assert.deepEqual(pricingCheck(pricingDraft), {});
  const errors = pricingCheck({
    ...pricingDraft,
    amount: '0',
    billingInterval: '',
    refundPolicy: 'custom',
  });
  assert.ok(errors.amount);
  assert.ok(errors.billingInterval);
  assert.ok(errors.refundTerms);
  assert.deepEqual(pricingBody({ ...pricingDraft, priceModel: 'free' }), {
    priceModel: 'free',
    amount: null,
    currency: null,
    billingInterval: null,
    refundPolicy: null,
    refundTerms: null,
    fundingSources: ['esa'],
  });
  assert.equal(
    pricingBody({ ...pricingDraft, priceModel: 'tuition' }).billingInterval,
    null,
  );
  assert.equal(savedPricing(null, undefined).currency, 'USD');
});

const pageDraft: ProgramWebsiteDraft = {
  headline: '  Build robots after school  ',
  summary: 'Weekly robotics for ages 8 to 10.',
  highlights: [' Small groups '],
  sections: [{ heading: 'What we do', body: 'Design, build and test.' }],
  questions: [{ question: 'What should they bring?', answer: 'Nothing.' }],
};

void test('the page needs a headline and summary and complete sections and questions', () => {
  assert.deepEqual(pageCheck(pageDraft).errors, {});
  const blank = pageCheck({
    ...pageDraft,
    headline: ' ',
    summary: '',
    highlights: ['x'.repeat(121)],
    sections: [{ heading: 'Only a heading', body: ' ' }],
    questions: [{ question: '', answer: 'An answer' }],
  });
  assert.equal(blank.errors.headline, 'Write the headline.');
  assert.equal(blank.errors.summary, 'Write a summary families see first.');
  assert.match(blank.errors.highlights ?? '', /120 characters/);
  assert.deepEqual(blank.sectionErrors, { 0: { body: 'Write the text.' } });
  assert.deepEqual(blank.questionErrors, {
    0: { question: 'Write the question.' },
  });
  assert.equal(
    pageCheck({ ...pageDraft, highlights: Array(7).fill('Yes') }).errors
      .highlights,
    'Add at most 6 highlights.',
  );
});

void test('the page body is trimmed, and a new page starts from the program', () => {
  assert.deepEqual(pageBody(pageDraft), {
    headline: 'Build robots after school',
    summary: 'Weekly robotics for ages 8 to 10.',
    highlights: ['Small groups'],
    sections: [{ heading: 'What we do', body: 'Design, build and test.' }],
    questions: [{ question: 'What should they bring?', answer: 'Nothing.' }],
  });
  assert.deepEqual(
    savedPage(null, { title: 'Robotics Club', description: 'Build robots.' }),
    {
      headline: 'Robotics Club',
      summary: 'Build robots.',
      highlights: [],
      sections: [],
      questions: [],
    },
  );
});

void test('the review needs every earlier step and a confirmation', () => {
  assert.equal(
    reviewCheck({ jurisdictionId: '', confirmed: true }, [
      'Calendar',
      'Website',
    ]).confirmed,
    'Finish Calendar, Website first.',
  );
  assert.match(
    reviewCheck({ jurisdictionId: '', confirmed: false }, []).confirmed ?? '',
    /^Confirm you have reviewed/,
  );
  assert.deepEqual(
    reviewCheck({ jurisdictionId: '', confirmed: true }, []),
    {},
  );
});

void test('review sections list each answered step with its facts', () => {
  const sections = reviewSections(
    [
      ['start', 'Start from', ''],
      ['audience', "Who it's for", ''],
      ['pricing', 'Pricing', ''],
      ['website', 'Website', ''],
      ['review', 'Review', ''],
    ],
    ['audience'],
    [
      { step: 'audience', label: 'Ages', value: '8 to 10' },
      { step: 'pricing', label: 'Price', value: '$240.00' },
    ],
    null,
  );
  assert.deepEqual(sections, [
    {
      step: 'audience',
      title: "Who it's for",
      complete: true,
      answers: [{ label: 'Ages', value: '8 to 10' }],
    },
    {
      step: 'pricing',
      title: 'Pricing',
      complete: false,
      answers: [{ label: 'Price', value: '$240.00' }],
    },
    { step: 'website', title: 'Website', complete: false, answers: [] },
  ]);
});
