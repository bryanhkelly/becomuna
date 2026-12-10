// Transient Stage 0 source observations, not HTTP/database acceptance.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const manifest = [
  {
    "path": "packages/contracts/openapi/openapi.json",
    "blob": "691ac931a5e0b4a8ce77fe7c68b54bf12afceb9f"
  },
  {
    "path": "packages/database/model/logical-model.json",
    "blob": "91d537bcd2c5603574ca2c65fca1d8bbecc787b4"
  },
  {
    "path": "apps/api/tests/integration/instruction-delivery.test.ts",
    "blob": "aecb107b57257e1df3cf3583b6f45d1d45218d40"
  },
  {
    "path": "apps/api/tests/integration/learning-journeys.test.ts",
    "blob": "204bfb9e14b0594546a782496667771ac81748fa"
  },
  {
    "path": "apps/api/tests/integration/reference-workflows.test.ts",
    "blob": "a91f6da4b93c351a15b809ace862842bb365bbd8"
  }
];
function inspect(s){const ops=Object.values(JSON.parse(s[0]).paths).flatMap(Object.values).filter(o=>o.operationId);const get=id=>ops.find(o=>o.operationId===id);const body=id=>Object.keys(get(id)?.requestBody?.content?.["application/json"]?.schema?.properties||{});const m=JSON.parse(s[1]).tables;return [
["Assignment lifecycle registered",["createClassAssignment","updateDraftAssignment","publishClassAssignment","createAssignmentSubmission","listClassSubmissions","recordSubmissionGrade","releaseGradeRevision"].every(get)],
["Rubric version and criterion scores exist",["rubric_versions","rubric_criteria","rubric_scores"].every(k=>m[k])],
["Grade command omits criterion score fields",body("recordSubmissionGrade").includes("points")&&!body("recordSubmissionGrade").some(k=>/rubric|criterion/i.test(k))],
["Submission command carries file IDs and retry key",["uploadIds","idempotencyKey"].every(k=>body("createAssignmentSubmission").includes(k))],
["Room duty handoff and pickup registered",["acceptRoomHandoff","recordSupervisionDuty","checkInRoomPresence","checkOutRoomPresence","authorizeLearnerCheckout"].every(get)],
["Physical presence separate from duty and pickup",["physical_presence","supervision_duty_events","pickup_events","daily_attendance_presence_pins"].every(k=>m[k])],
["Attendance correction pins predecessor and presence",["priorAttendanceId","presenceIds"].every(k=>body("recordDailyAttendance").includes(k))],
["Guardian authority and released grade projection registered",["listGuardianAuthorities","revokeGuardianAuthority","listDependents","listAuthorizedLearnerGradebook"].every(get)],
["Existing instruction integration includes handoff and pickup",s[2].includes("/api/v1/supervision-blocks/{blockId}/handoff")&&s[2].includes("/api/v1/room-presence/{presenceId}/authorized-checkout")&&s[2].includes("FROM physical_presence")],
["Existing learning integration exercises grade release and guardian read",s[3].includes("guardianView.response.status, 200")&&s[3].includes("gradebook.data?.items[0]?.points")&&s[3].includes("FROM submission_revisions")],
["Existing reference integration exercises safeguarding and academic issuance",s[4].includes("CARE-01 authenticated safeguarding receipt, triage and closure")&&s[4].includes("transcriptCorrection")&&s[4].includes("guardianWorkspace")],
["No explicitly named assignment revision request or rubric authoring operation in reviewed contract",!ops.some(o=>/requestAssignmentRevision|createRubric|recordRubricScore/i.test(o.operationId))]
].map(([name,observed])=>({name,observed:!!observed}))}
const sources=manifest.map(({path,blob})=>{
  const bytes=readFileSync(new URL('../'+path,import.meta.url));
  assert.equal(createHash('sha1').update(Buffer.from('blob '+bytes.length+'\0')).update(bytes).digest('hex'),blob,'Baseline changed: '+path);
  return bytes.toString('utf8');
});
for(const {name,observed} of inspect(sources)){
  console.log((observed?'OBSERVED':'CHANGED')+': '+name);
  assert.ok(observed,name);
}
