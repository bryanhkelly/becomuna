// Stage 0 baseline observations, NOT runtime security or functional acceptance.
// Run with both pinned checkouts: node scripts/api-reconciliation-intelligence-baseline.mjs /path/to/brentwood
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const manifest = [
  {
    "key": "report",
    "repository_full_name": "bryanhkelly/becomuna",
    "ref": "a133052343d1aa98ce0ce8b66469cb55fd83eabf",
    "path": "apps/api/src/modules/reporting/service.ts",
    "blob": "7fea2a625c65fe6aebb79e03630faf21b7464a08"
  },
  {
    "key": "api",
    "repository_full_name": "bryanhkelly/becomuna",
    "ref": "a133052343d1aa98ce0ce8b66469cb55fd83eabf",
    "path": "packages/contracts/openapi/openapi.json",
    "blob": "691ac931a5e0b4a8ce77fe7c68b54bf12afceb9f"
  },
  {
    "key": "model",
    "repository_full_name": "bryanhkelly/becomuna",
    "ref": "a133052343d1aa98ce0ce8b66469cb55fd83eabf",
    "path": "packages/database/model/logical-model.json",
    "blob": "91d537bcd2c5603574ca2c65fca1d8bbecc787b4"
  },
  {
    "key": "ask",
    "repository_full_name": "bryanhkelly/brentwood",
    "ref": "2bd15a05c783225502dd8b36616753e4a1bb0fdd",
    "path": "apps/reference/ask.tsx",
    "blob": "c79ca1d6acd855d8a4133bb3f3f374cc27396947"
  },
  {
    "key": "participant",
    "repository_full_name": "bryanhkelly/brentwood",
    "ref": "2bd15a05c783225502dd8b36616753e4a1bb0fdd",
    "path": "apps/reference/participant-intelligence.ts",
    "blob": "47bf6417c3bab5c60055818dfa5217c4056e6fbc"
  },
  {
    "key": "opportunity",
    "repository_full_name": "bryanhkelly/brentwood",
    "ref": "2bd15a05c783225502dd8b36616753e4a1bb0fdd",
    "path": "apps/reference/opportunity-state.ts",
    "blob": "77f0be1b0e6ab115b217b150dfdaf4cf45dacae7"
  }
];
function inspect(s){const model=JSON.parse(s.model).tables;const api=JSON.parse(s.api);const ops=Object.values(api.paths).flatMap(Object.values).filter(x=>x.operationId);const ids=new Set(ops.map(x=>x.operationId));return [
["Reporting scorecard and observation governance registered",["getExecutiveScorecard","getReportingObservationStatus","listReportingMetricGrants","captureReportingObservation","prepareReportingReview","decideReportingReview","revokeReportingReview"].every(x=>ids.has(x))],
["Scorecard rejects non-null value outside approved internal state",/row\.value_text !== null &&\s*row\.state !== 'approved_internal_only'/.test(s.report)],
["Observation status requires withheld disclosure",/row\.disclosure_state !== 'withheld'/.test(s.report)],
["Reporting service requires organization-level selection",s.report.includes("requireOrganizationLevelSelection(principal, organizationId)")],
["Native metric observations retain version, filters, source digest and disclosure floor",["metric_version_id","capture_filters","input_digest","capture_disclosure_floor"].every(x=>model.metric_observations.columns.some(c=>c.name===x))],
["Funding award/claim/disbursement commands exist",["publishFundingOpportunity","submitFundingApplication","awardFundingApplication","submitFundingClaim","reconcileFundingDisbursement"].every(x=>ids.has(x))],
["Funding model pins eligibility and budget lineage",["funding_award_eligibility_pins","funding_budget_versions","funding_cost_reservations","funding_claim_evidence"].every(x=>model[x])],
["Reference Ask has local persisted history and manual report",s.ask.includes("askHistory: JSON.stringify(next)")&&s.ask.includes("Run it manually in My activities")],
["Reference Ask distinguishes attachment selection from upload",s.ask.includes("File contents have not been processed or uploaded.")],
["Reference Ask uses local enrollment and curriculum fixtures",s.ask.includes("registerPilotApplicant(props.state")&&s.ask.includes("createAuthoredCourse(owned")],
["Reference demand suppresses low contributor and per-topic counts",s.participant.includes("contributors.length >= 5 && count >= 5 ? count : null")],
["Reference funding award requires native method and sponsor actor",s.opportunity.includes('actor !== "sponsor"')&&s.opportunity.includes('opportunity?.method !== "native"')]
].map(([name,observed])=>({name,observed:!!observed}));}
const sources = {};
for (const item of manifest) {
  const root = item.repository_full_name.endsWith('/brentwood') ? process.argv[2] : process.cwd();
  assert.ok(root, 'Provide pinned Brentwood checkout');
  const bytes = readFileSync(resolve(root,item.path));
  // Git blob identity; use a NUL separator, not a backslash-zero string.
  const gitBlob = createHash('sha1').update(Buffer.from('blob '+bytes.length+'\0')).update(bytes).digest('hex');
  assert.equal(gitBlob,item.blob,'Pinned source drift: '+item.path);
  sources[item.key] = bytes.toString('utf8');
}
for (const {name,observed} of inspect(sources)) {
  console.log((observed?'OBSERVED':'CHANGED')+': '+name);
  assert.ok(observed,name);
}
