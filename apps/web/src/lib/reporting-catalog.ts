/** Discovery and relevance only. The canonical API authorizes every read. */
export type Audience =
  | 'personal'
  | 'learner'
  | 'family'
  | 'teacher'
  | 'facilitator'
  | 'institution'
  | 'program'
  | 'registrar'
  | 'finance'
  | 'support'
  | 'platform';

export type ReportingContext = {
  actor: { personId: string };
  context: { grantKind: string; representedPersonId: string };
  workspace: {
    organizationId: string | null;
    operationId: string | null;
    siteId: string | null;
    siteScoped: boolean;
    roles: string[];
    capabilities: string[];
  };
};

export const reportingDomains = [
  { key: 'personal', title: 'Personal participation' },
  { key: 'family', title: 'Family learning' },
  { key: 'instruction', title: 'Instruction and facilitation' },
  { key: 'executive', title: 'Executive performance' },
  { key: 'geography', title: 'Geographic intelligence' },
  { key: 'network', title: 'Network and site performance' },
  { key: 'enrollment', title: 'Enrollment and participation' },
  { key: 'learning', title: 'Learning outcomes' },
  { key: 'support', title: 'Student support' },
  { key: 'impact', title: 'Community impact' },
  { key: 'partnerships', title: 'Partnerships and funding' },
  { key: 'finance', title: 'Financial intelligence' },
  { key: 'engagement', title: 'Engagement and outreach' },
  { key: 'quality', title: 'Reporting quality' },
] as const;

type Domain = (typeof reportingDomains)[number]['key'];
export type LiveReader =
  | 'participation'
  | 'events'
  | 'progress'
  | 'teaching'
  | 'facilitation'
  | 'dependents'
  | 'assignments'
  | 'grades'
  | 'attendance-records'
  | 'transcripts'
  | 'supervision'
  | 'calendar-period'
  | 'instructor-review'
  | 'participation-by-location'
  | 'facilitator-period';

export type ReportDefinition = {
  key: string;
  version: 1;
  title: string;
  domain: Domain;
  description: string;
  audiences: readonly Audience[];
  metrics: readonly string[];
  reader?: LiveReader;
  source?: string;
};

function definition(
  key: string,
  title: string,
  domain: Domain,
  description: string,
  audiences: readonly Audience[],
  metrics: readonly string[],
  live?: { reader: LiveReader; source: string },
): ReportDefinition {
  return {
    key,
    version: 1,
    title,
    domain,
    description,
    audiences,
    metrics,
    ...live,
  };
}

export const reportCatalog: readonly ReportDefinition[] = [
  definition(
    'my-participation',
    'My Class participation',
    'personal',
    'Your own Class participation history across institutions.',
    ['personal'],
    [],
    { reader: 'participation', source: 'GET /api/v1/me/participation' },
  ),
  definition(
    'my-events',
    'My event history',
    'personal',
    'Your own registered events and event status.',
    ['personal'],
    [],
    { reader: 'events', source: 'GET /api/v1/me/events' },
  ),
  definition(
    'my-calendar-period',
    'My monthly calendar activity',
    'personal',
    'Calendar occurrences in a selected month, with an optional prior-month comparison.',
    ['personal'],
    [],
    { reader: 'calendar-period', source: 'GET /api/v1/me/calendar' },
  ),
  definition(
    'learning-progress',
    'My Class learning progress',
    'learning',
    'Completed activities and learning time for a class.',
    ['learner'],
    ['verified_minutes'],
    {
      reader: 'progress',
      source: 'GET /api/v1/classes/{classId}/learning-progress',
    },
  ),
  definition(
    'family-contexts',
    'Family learning access',
    'family',
    'See your children and their learning records.',
    ['family'],
    [],
    { reader: 'dependents', source: 'GET /api/v1/dependents' },
  ),
  definition(
    'teaching-assignments',
    'My teaching assignments',
    'instruction',
    'Classes assigned to you and their delivery status.',
    ['teacher'],
    [],
    { reader: 'teaching', source: 'GET /api/v1/teaching-classes' },
  ),
  definition(
    'facilitated-sessions',
    'My session delivery',
    'instruction',
    'Assigned sessions, scheduled times and recorded actual start and end.',
    ['facilitator'],
    [],
    { reader: 'facilitation', source: 'GET /api/v1/facilitated-sessions' },
  ),
  definition(
    'class-assignments',
    'Published Class assignments',
    'learning',
    'Published assignments and due dates for a class.',
    ['learner'],
    [],
    {
      reader: 'assignments',
      source: 'GET /api/v1/classes/{classId}/assignments',
    },
  ),
  definition(
    'released-grades',
    'Released assessment results',
    'learning',
    'Released points, maximum points and feedback for the represented learner.',
    ['learner', 'family'],
    [],
    {
      reader: 'grades',
      source: 'GET /api/v1/learners/{learnerId}/classes/{classId}/gradebook',
    },
  ),
  definition(
    'daily-attendance-records',
    'Daily attendance history',
    'learning',
    'Current daily attendance records for the represented learner in the selected operation.',
    ['learner', 'family'],
    [],
    { reader: 'attendance-records', source: 'GET /api/v1/daily-attendance' },
  ),
  definition(
    'issued-transcripts',
    'Issued academic transcripts',
    'learning',
    'Transcripts issued to the learner.',
    ['learner', 'family'],
    [],
    { reader: 'transcripts', source: 'GET /api/v1/academic-transcripts' },
  ),
  definition(
    'supervision-duties',
    'My supervision duties',
    'instruction',
    'Assigned supervision spaces, roles, duty periods and release timestamps.',
    ['facilitator'],
    [],
    { reader: 'supervision', source: 'GET /api/v1/supervision-assignments' },
  ),
  definition(
    'instructor-review',
    'Class submission review',
    'instruction',
    'Current evaluation head release evidence for an assigned teaching Class.',
    ['teacher'],
    [],
    {
      reader: 'instructor-review',
      source: 'GET /api/v1/classes/{classId}/submissions',
    },
  ),
  definition(
    'facilitator-period',
    'My monthly facilitated sessions',
    'instruction',
    'Assigned session occurrences by scheduled month and actual timestamp coverage.',
    ['facilitator'],
    [],
    {
      reader: 'facilitator-period',
      source: 'GET /api/v1/facilitated-sessions',
    },
  ),
  definition(
    'executive-scorecard',
    'Executive scorecard',
    'executive',
    'Reach, learning, funding and strategic performance in the granted scope.',
    ['institution', 'platform'],
    [
      'unique_enrolled_learners',
      'verified_minutes',
      'funding_reconciled_receipts',
    ],
  ),
  definition(
    'geographic-reach',
    'Geographic reach and opportunity',
    'geography',
    'Compare reach by area.',
    ['institution'],
    ['unique_enrolled_learners', 'sites_created_still_active'],
  ),
  definition(
    'participation-by-location',
    'Participation by location',
    'network',
    'Who joins through each location, and how many of its own members take part.',
    ['institution'],
    [],
    {
      reader: 'participation-by-location',
      source: 'Current enrollments, applications and home choices',
    },
  ),
  definition(
    'network-site-performance',
    'Network and site performance',
    'network',
    'Compare results by site and operation.',
    ['institution'],
    ['sessions_ended', 'unique_enrolled_learners'],
  ),
  definition(
    'launch-readiness',
    'Launch performance',
    'network',
    'Track launch workflow activity and readiness.',
    ['institution'],
    ['launch_workflows'],
  ),
  definition(
    'enrollment-reach',
    'Enrollment and learner reach',
    'enrollment',
    'Distinguish placements from unique learners.',
    ['institution', 'program', 'registrar'],
    ['class_enrollment_records', 'unique_enrolled_learners'],
  ),
  definition(
    'attendance',
    'Attendance and participation',
    'learning',
    'Attested attendance and comparable present-or-late rates.',
    ['institution', 'program', 'registrar', 'teacher', 'learner', 'family'],
    ['attested_attendance', 'attendance_present_or_late_rate'],
  ),
  definition(
    'learning-outcomes',
    'Learning outcomes and completion',
    'learning',
    'Verified learning time and pinned completion decisions.',
    ['institution', 'program', 'teacher', 'learner', 'family'],
    ['verified_minutes', 'completion_decisions', 'assessment_points_rate'],
  ),
  definition(
    'academic-achievement',
    'Academic achievement',
    'learning',
    'Official grade decisions and formal credit awards.',
    ['registrar', 'teacher', 'learner', 'family'],
    ['official_grade_decisions', 'academic_credits_awarded'],
  ),
  definition(
    'support-outcomes',
    'Student support outcomes',
    'support',
    'Purpose-restricted intervention effectiveness.',
    ['support'],
    [],
  ),
  definition(
    'community-impact',
    'Community impact',
    'impact',
    'Deduplicated reach, verified learning and completion evidence.',
    ['institution', 'program'],
    ['unique_enrolled_learners', 'verified_minutes', 'completion_decisions'],
  ),
  definition(
    'partnership-performance',
    'Partnership performance',
    'partnerships',
    'Formal accepted relationships and permitted outcome evidence.',
    ['institution'],
    ['accepted_relationships'],
  ),
  definition(
    'funding-performance',
    'Funding and grant performance',
    'partnerships',
    'Award commitments and separately reconciled receipts.',
    ['institution', 'finance'],
    ['funding_award_commitment', 'funding_reconciled_receipts'],
  ),
  definition(
    'financial-performance',
    'Payments and refunds',
    'finance',
    'Settled payments and refunds by currency.',
    ['finance'],
    ['settled_payment_amount', 'settled_refund_amount'],
  ),
  definition(
    'campaign-performance',
    'Campaign reach and delivery',
    'engagement',
    'Recipient records and receipt-confirmed delivery.',
    ['institution'],
    ['campaign_recipient_records', 'campaign_delivery_confirmed'],
  ),
  definition(
    'survey-outcomes',
    'Survey participation',
    'engagement',
    'Response records, not inferred unique respondents.',
    ['institution'],
    ['survey_response_records'],
  ),
  definition(
    'evidence-quality',
    'Evidence coverage and quality',
    'quality',
    'Metric coverage, verification and disclosure readiness.',
    ['institution', 'platform'],
    [],
  ),
];

export function reportingAudiences(session: ReportingContext): Set<Audience> {
  const audiences = new Set<Audience>();
  const caps = new Set(session.workspace.capabilities);
  const self =
    session.context.grantKind === 'self' &&
    session.context.representedPersonId === session.actor.personId;
  if (self) audiences.add('personal');
  if (caps.has('read_learner')) audiences.add('learner');
  if (caps.has('guardian_relationship')) audiences.add('family');
  // Delegated personal context never inherits the actor's staff relevance.
  if (!self) return audiences;
  const role = (pattern: RegExp) =>
    session.workspace.roles.some((value) => pattern.test(value));
  if (role(/teacher|instructor|educator/i)) audiences.add('teacher');
  if (role(/facilitator|supervisor/i)) audiences.add('facilitator');
  if (session.workspace.organizationId) {
    if (caps.has('manage_organization')) audiences.add('institution');
    if (caps.has('write_catalog') || caps.has('write_enrollment'))
      audiences.add('program');
    if (caps.has('read_academic_record') || caps.has('read_attendance'))
      audiences.add('registrar');
    if (caps.has('read_finance')) audiences.add('finance');
    if (
      caps.has('read_student_support') ||
      caps.has('read_safeguarding') ||
      caps.has('read_student_health')
    )
      audiences.add('support');
  }
  if (caps.has('administer_accounts')) audiences.add('platform');
  return audiences;
}

export function relevantReports(session: ReportingContext): ReportDefinition[] {
  const audiences = reportingAudiences(session);
  return reportCatalog.filter(
    (report) =>
      report.audiences.some((audience) => audiences.has(audience)) &&
      (report.reader !== 'dependents' || audiences.has('personal')),
  );
}

export function reportingLevel(session: ReportingContext): string {
  if (session.context.representedPersonId !== session.actor.personId)
    return 'Represented person';
  if (session.workspace.siteScoped) return 'Site workspace';
  if (session.workspace.operationId) return 'Operation workspace';
  if (session.workspace.organizationId) return 'Organization workspace';
  return 'Personal account';
}

/** Role relevance is not an authorization decision or hierarchical rank. */
export function primaryReportingDomains(session: ReportingContext): Domain[] {
  const audiences = reportingAudiences(session);
  const domains = new Set<Domain>();
  if (audiences.has('platform')) {
    domains.add('quality');
    domains.add('executive');
  }
  if (audiences.has('institution')) {
    domains.add('executive');
    domains.add('network');
    domains.add('impact');
    domains.add('geography');
    domains.add('partnerships');
  }
  if (audiences.has('finance')) domains.add('finance');
  if (audiences.has('program') || audiences.has('registrar'))
    domains.add('enrollment');
  if (audiences.has('teacher') || audiences.has('facilitator'))
    domains.add('instruction');
  if (audiences.has('support')) domains.add('support');
  if (audiences.has('family')) domains.add('family');
  if (audiences.has('learner') || audiences.has('family'))
    domains.add('learning');
  if (audiences.has('personal')) domains.add('personal');
  const available = new Set(
    relevantReports(session).map((report) => report.domain),
  );
  return [...domains].filter((domain) => available.has(domain));
}
