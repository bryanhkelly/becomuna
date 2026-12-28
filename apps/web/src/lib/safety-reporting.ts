export type SafetyReportingProgram = {
  enabled: boolean;
  teamSize: number;
  reviewerName: string | null;
  reviewerRole: string | null;
  reviewedOn: string | null;
};

function team(size: number) {
  return size === 1
    ? '1 person is on the safeguarding team'
    : `${size === 0 ? 'No' : size} people are on the safeguarding team`;
}

/** Whether a program takes safety reports now, and what it still needs. */
export function safetyReportingNotice(
  program: SafetyReportingProgram,
  date: (value: string) => string,
): { tone: 'success' | 'info' | 'attention'; text: string } {
  const { enabled, teamSize } = program;
  if (enabled && teamSize < 2)
    return {
      tone: 'attention',
      text: `Safety reporting is on, but nobody can send a report: ${team(teamSize).replace(/^No/, 'no')}, and it needs two.`,
    };
  if (enabled)
    return {
      tone: 'success',
      text: `Safety reporting is on. ${team(teamSize)}.${
        program.reviewerName && program.reviewedOn
          ? ` Reviewed by ${program.reviewerName}, ${program.reviewerRole ?? ''}, on ${date(program.reviewedOn)}.`
          : ''
      }`,
    };
  if (teamSize < 2)
    return {
      tone: 'info',
      text: `Safety reporting is off. ${team(teamSize)}, and it needs two who can sign in.`,
    };
  return {
    tone: 'attention',
    text: 'Safety reporting is off. Before you turn it on, have someone qualified review your reporting duties and emergency procedures.',
  };
}
