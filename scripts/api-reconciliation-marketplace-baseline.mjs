// Transient Stage 0 source characterization. Observed=true confirms the pinned baseline,
// including its known limitations; it is NOT a security acceptance pass.
// Run on Becomuna baseline a133052343d1aa98ce0ce8b66469cb55fd83eabf.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const paths = {
  "sql": "packages/database/schema/forward/0016-phase02-closure.sql",
  "adopt": "packages/database/schema/forward/0007-programs-integrity.sql",
  "model": "packages/database/model/logical-model.json",
  "api": "packages/contracts/openapi/openapi.json",
  "dependencies": "docs/application/PROFESSIONAL-SERVICES-DEPENDENCIES.md"
};
function characterize(s) {
  const extract=(source,name)=>{const start=source.indexOf("CREATE OR REPLACE FUNCTION becomuna_auth."+name+"(");if(start<0)throw Error("Missing function "+name);const end=source.indexOf("\nEND $$;",start);if(end<0)throw Error("Missing function end "+name);return source.slice(start,end)};
  const match=extract(s.sql,"match_professional_engagement"),complete=extract(s.sql,"complete_professional_engagement"),license=extract(s.sql,"issue_content_license"),adopt=extract(s.adopt,"adopt_curriculum");
  const model=JSON.parse(s.model).tables,api=JSON.parse(s.api);const operations=Object.values(api.paths).flatMap(v=>Object.values(v)).filter(x=>x.operationId);const ids=new Set(operations.map(x=>x.operationId));const licenseReplay=license.slice(license.indexOf("IF FOUND THEN"),license.indexOf("INSERT INTO content_licenses"));
  const adoptionInsert=adopt.match(/INSERT INTO course_adoptions\s*\(([^)]+)\)/i)?.[1]||"";
  const checks=[
    ["Existing service and licensing commands registered",["requestProfessionalService","matchProfessionalEngagement","completeProfessionalEngagement","issueContentLicense","adoptCurriculum"].every(x=>ids.has(x))],
    ["Matching inserts synthetic verified qualification",/INSERT INTO professional_qualifications[\s\S]*?'synthetic-test'[\s\S]*?'verified'/.test(match)],
    ["Matching inserts service and compensation terms",/INSERT INTO professional_service_offerings/.test(match)&&/INSERT INTO professional_compensation_terms/.test(match)],
    ["Completion uses supplied amount and quantity in earning insert",/INSERT INTO professional_service_earnings[\s\S]*?p_quantity,\s*p_amount/.test(complete)],
    ["License issuance invokes licensee-scoped finance gate",/require_finance_actor\(p_session,\s*p_digest,\s*p_licensee\)/.test(license)],
    ["License replay comparison omits validity timestamps",licenseReplay.includes("existing.course_version_id")&&licenseReplay.includes("existing.licensee_id")&&!/existing\.valid_(from|to)\s+IS DISTINCT FROM/.test(licenseReplay)],
    ["Native adoption has license_id but reviewed insert does not set it",model.course_adoptions.columns.some(x=>x.name==="license_id")&&!!adoptionInsert&&!/\blicense_id\b/.test(adoptionInsert)],
    ["Adoption still checks published state and asset rights",/version_row.state IS DISTINCT FROM 'published'/.test(adopt)&&/asset_rights_grants applicable/.test(adopt)],
    ["Existing UI dependency explicitly prohibits enabling matching/completion",/Do not enable provider matching or completion/.test(s.dependencies)]
  ];
  return checks.map(([name,observed])=>({name,observed:!!observed}));
}
const source = Object.fromEntries(Object.entries(paths).map(([key,path]) => [key,readFileSync(new URL('../'+path,import.meta.url),'utf8')]));
const results = characterize(source);
for (const {name,observed} of results) {
  console.log((observed ? 'OBSERVED' : 'CHANGED') + ': ' + name);
  assert.ok(observed, 'Baseline changed; re-reconcile: ' + name);
}
console.log(results.length + ' baseline observations; no runtime authorization or persistence verified.');
