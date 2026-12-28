import type { Sql } from '../../foundation/database.js';
import type { LaunchTarget } from './contracts.js';
import type { LaunchCommand } from './repository.js';
import type {
  BriefChanges,
  BriefField,
  Finding,
  ProposalGenerator,
  WorkstreamKey,
  WorkstreamState,
} from './workspace-contracts.js';

export type { LaunchTarget } from './contracts.js';

export interface WorkspaceCommand extends LaunchCommand {
  launchId: string;
}

export interface Page {
  limit: number;
  after: string | null;
}

export interface WorkstreamRow {
  id: string;
  key: WorkstreamKey;
  state: WorkstreamState;
  revision: number;
  brief_revision: number;
  blocker: string | null;
  updated_at: Date;
  fields: Record<string, BriefField>;
  decided_paths: string[];
  open_proposals: number;
}

export interface InputRow {
  id: string;
  workstream: WorkstreamKey | null;
  kind: string;
  label: string;
  content: string | null;
  source_uri: string | null;
  document_version_id: string | null;
  digest: string;
  observed_at: Date | null;
  rights_basis: string;
  created_by: string;
  created_at: Date;
  redacted_at: Date | null;
}

export interface BriefRevisionRow {
  id: string;
  revision: number;
  schema: string;
  content: { fields: Record<string, BriefField> };
  changes: BriefChanges;
  digest: string;
  proposal_id: string | null;
  created_by: string;
  created_at: Date;
}

export interface DecisionRow {
  id: string;
  path: string;
  field: BriefField;
  brief_revision: number;
  state: string;
  decided_by: string;
  decided_at: Date;
  reconsidered_by: string | null;
  reconsidered_at: Date | null;
  reason: string | null;
}

export interface ProposalRow {
  id: string;
  base_brief_revision: number;
  origin: string;
  changes: BriefChanges;
  findings: Finding[];
  generator: ProposalGenerator | null;
  state: string;
  created_by: string;
  created_at: Date;
  decided_by: string | null;
  decided_at: Date | null;
  decision_note: string | null;
  applied_brief_revision: number | null;
}

export interface OutputRow {
  id: string;
  kind: string;
  output_id: string;
  brief_revision: number;
  created_by: string;
  created_at: Date;
}

const target = (scope: LaunchTarget) => [
  scope.organizationId,
  scope.operationId,
  scope.siteId,
  scope.launchId,
];
const command = (input: WorkspaceCommand) => [
  input.sessionId,
  input.digest,
  ...target(input),
];

export function openWorkspace(sql: Sql, input: WorkspaceCommand) {
  return sql.query(
    'SELECT becomuna_auth.launch_open_workspace($1,$2,$3,$4,$5,$6)',
    command(input),
  );
}

/** The site's saved facts behind the "Your site" and "Delivery" briefs. */
export interface SiteFacts {
  name: string;
  kind: 'physical' | 'virtual';
  delivery: 'in_person' | 'hybrid' | 'online';
  address: Record<string, string> | null;
  mailingAddress: Record<string, string> | null;
  description: string | null;
  communityServed: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  websiteUrl: string | null;
}

export async function readSiteFacts(sql: Sql, scope: LaunchTarget) {
  const { rows } = await sql.query<{ facts: SiteFacts }>(
    'SELECT becomuna_auth.launch_site_facts($1,$2,$3,$4) AS facts',
    target(scope),
  );
  return rows[0]?.facts ?? null;
}

/** The assistant's delivery mode for each site delivery. */
const briefDeliveryMode = {
  in_person: 'physical',
  hybrid: 'both',
  online: 'digital',
} as const;

/**
 * Brief paths whose value is the site's own record. A person who saves the
 * site details in a form sees the same values in the assistant's brief, and
 * the assistant works from them. Decided paths keep their approved value.
 */
export function siteFactFields(
  key: WorkstreamKey,
  facts: SiteFacts,
): Record<string, string | null> {
  if (key === 'site_identity') {
    return {
      'site.name': facts.name,
      'site.description': facts.description,
      'community.served': facts.communityServed,
      'contact.email': facts.contactEmail,
      'contact.phone': facts.contactPhone,
    };
  }
  if (key === 'delivery') {
    return { 'delivery.mode': briefDeliveryMode[facts.delivery] };
  }
  return {};
}

function withSiteFacts(row: WorkstreamRow, facts: SiteFacts | null) {
  if (!facts) return row;
  const fields = { ...row.fields };
  for (const [path, value] of Object.entries(siteFactFields(row.key, facts))) {
    if (row.decided_paths.includes(path)) continue;
    const current = fields[path];
    if (value === null) continue;
    if (current?.state === 'known' && current.value === value) continue;
    fields[path] = { state: 'known', value, basis: 'user_confirmed' };
  }
  return { ...row, fields };
}

export async function readWorkspace(sql: Sql, scope: LaunchTarget) {
  const { rows } = await sql.query<WorkstreamRow>(
    'SELECT * FROM becomuna_auth.launch_read_workspace($1,$2,$3,$4)',
    target(scope),
  );
  const facts = rows.some(
    (row) => row.key === 'site_identity' || row.key === 'delivery',
  )
    ? await readSiteFacts(sql, scope)
    : null;
  return { rows: rows.map((row) => withSiteFacts(row, facts)) };
}

/**
 * What the site still needs before it opens: a description, a public
 * contact and its address. Empty when the site details are complete.
 */
export function siteDetailsMissing(facts: SiteFacts | null) {
  if (!facts) return [];
  return [
    ...(facts.description ? [] : ['description']),
    ...(facts.contactEmail || facts.contactPhone ? [] : ['contact']),
    // A site teaching in person needs its address; an online site needs
    // somewhere to receive mail.
    ...(facts.delivery !== 'online' && !facts.address ? ['address'] : []),
    ...(facts.delivery === 'online' && !facts.mailingAddress
      ? ['mailing_address']
      : []),
  ];
}

export function setupProgress(sql: Sql, scope: LaunchTarget) {
  return sql.query<{
    progress: {
      websites: number;
      publishedWebsites: number;
      invitationsSent: number;
      invitationsAccepted: number;
      programs: number;
      classes: number;
    };
  }>(
    'SELECT becomuna_auth.launch_setup_progress($1,$2,$3,$4) AS progress',
    target(scope),
  );
}

export function appendInput(
  sql: Sql,
  input: WorkspaceCommand,
  item: {
    id: string;
    workstream: string | null;
    kind: string;
    label: string;
    content: string | null;
    sourceUri: string | null;
    documentVersionId: string | null;
    observedAt: string | null;
    rightsBasis: string;
  },
) {
  return sql.query(
    'SELECT becomuna_auth.launch_append_input($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)',
    [
      ...command(input),
      item.id,
      item.workstream,
      item.kind,
      item.label,
      item.content,
      item.sourceUri,
      item.documentVersionId,
      item.observedAt,
      item.rightsBasis,
    ],
  );
}

export function redactInput(
  sql: Sql,
  input: WorkspaceCommand,
  inputId: string,
  reason: string,
) {
  return sql.query(
    'SELECT becomuna_auth.launch_redact_input($1,$2,$3,$4,$5,$6,$7,$8)',
    [...command(input), inputId, reason],
  );
}

export function listInputs(
  sql: Sql,
  scope: LaunchTarget,
  inputId: string | null,
  page: Page,
) {
  return sql.query<InputRow>(
    'SELECT * FROM becomuna_auth.launch_list_inputs($1,$2,$3,$4,$5,$6,$7)',
    [...target(scope), inputId, page.limit, page.after],
  );
}

export function reviseBrief(
  sql: Sql,
  input: WorkspaceCommand,
  workstream: string,
  id: string,
  expectedRevision: number,
  changes: BriefChanges,
) {
  return sql.query(
    'SELECT becomuna_auth.launch_revise_brief($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)',
    [
      ...command(input),
      workstream,
      id,
      expectedRevision,
      JSON.stringify(changes),
    ],
  );
}

export function listBriefRevisions(
  sql: Sql,
  scope: LaunchTarget,
  workstream: string,
  revision: number | null,
  page: Page,
) {
  return sql.query<BriefRevisionRow>(
    'SELECT * FROM becomuna_auth.launch_list_brief_revisions($1,$2,$3,$4,$5,$6,$7,$8)',
    [...target(scope), workstream, revision, page.limit, page.after],
  );
}

export function approveDecisions(
  sql: Sql,
  input: WorkspaceCommand,
  workstream: string,
  expectedRevision: number,
  ids: string[],
  paths: string[],
) {
  return sql.query(
    'SELECT becomuna_auth.launch_approve_decisions($1,$2,$3,$4,$5,$6,$7,$8,$9::uuid[],$10::text[])',
    [...command(input), workstream, expectedRevision, ids, paths],
  );
}

export function reconsiderDecision(
  sql: Sql,
  input: WorkspaceCommand,
  workstream: string,
  decisionId: string,
  expectedRevision: number,
  reason: string,
) {
  return sql.query(
    'SELECT becomuna_auth.launch_reconsider_decision($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [...command(input), workstream, decisionId, expectedRevision, reason],
  );
}

export function listDecisions(
  sql: Sql,
  scope: LaunchTarget,
  workstream: string,
  page: Page,
) {
  return sql.query<DecisionRow>(
    'SELECT * FROM becomuna_auth.launch_list_decisions($1,$2,$3,$4,$5,$6,$7)',
    [...target(scope), workstream, page.limit, page.after],
  );
}

export function submitProposal(
  sql: Sql,
  input: WorkspaceCommand,
  workstream: string,
  proposal: {
    id: string;
    baseBriefRevision: number;
    origin: 'person' | 'assistant';
    changes: BriefChanges;
    findings: Finding[];
    generator: ProposalGenerator | null;
  },
) {
  return sql.query(
    'SELECT becomuna_auth.launch_submit_proposal($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13::jsonb)',
    [
      ...command(input),
      workstream,
      proposal.id,
      proposal.baseBriefRevision,
      proposal.origin,
      JSON.stringify(proposal.changes),
      JSON.stringify(proposal.findings),
      proposal.generator ? JSON.stringify(proposal.generator) : null,
    ],
  );
}

export function decideProposal(
  sql: Sql,
  input: WorkspaceCommand,
  workstream: string,
  decision: {
    proposalId: string;
    expectedRevision: number;
    decision: 'applied' | 'rejected';
    note: string | null;
    briefRevisionId: string;
  },
) {
  return sql.query(
    'SELECT becomuna_auth.launch_decide_proposal($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
    [
      ...command(input),
      workstream,
      decision.proposalId,
      decision.expectedRevision,
      decision.decision,
      decision.note,
      decision.briefRevisionId,
    ],
  );
}

export function listProposals(
  sql: Sql,
  scope: LaunchTarget,
  workstream: string,
  proposalId: string | null,
  page: Page,
) {
  return sql.query<ProposalRow>(
    'SELECT * FROM becomuna_auth.launch_list_proposals($1,$2,$3,$4,$5,$6,$7,$8)',
    [...target(scope), workstream, proposalId, page.limit, page.after],
  );
}

/** Several proposals of one workstream by id, in one round trip. */
export function readProposals(
  sql: Sql,
  scope: LaunchTarget,
  workstream: string,
  proposalIds: readonly string[],
) {
  return sql.query<ProposalRow>(
    `SELECT proposal.* FROM unnest($6::uuid[]) AS wanted(id)
     CROSS JOIN LATERAL becomuna_auth.launch_list_proposals(
       $1,$2,$3,$4,$5,wanted.id,1,NULL) AS proposal`,
    [...target(scope), workstream, proposalIds],
  );
}

export function transitionWorkstream(
  sql: Sql,
  input: WorkspaceCommand,
  workstream: string,
  expectedRevision: number,
  state: WorkstreamState,
  blocker: string | null,
) {
  return sql.query(
    'SELECT becomuna_auth.launch_transition_workstream($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [...command(input), workstream, expectedRevision, state, blocker],
  );
}

export function linkOutput(
  sql: Sql,
  input: WorkspaceCommand,
  workstream: string,
  id: string,
  briefRevision: number,
  kind: string,
  outputId: string,
) {
  return sql.query(
    'SELECT becomuna_auth.launch_link_output($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
    [...command(input), workstream, id, briefRevision, kind, outputId],
  );
}

export function listOutputs(
  sql: Sql,
  scope: LaunchTarget,
  workstream: string,
  page: Page,
) {
  return sql.query<OutputRow>(
    'SELECT * FROM becomuna_auth.launch_list_outputs($1,$2,$3,$4,$5,$6,$7)',
    [...target(scope), workstream, page.limit, page.after],
  );
}
