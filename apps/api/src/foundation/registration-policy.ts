import type { Sql } from './database.js';
import { hasDatabaseFunction } from './installed-function.js';

/** The ways an organization can let people into a program it offers. */
export const registrationPolicies = [
  'open',
  'admission',
  'approval',
  'invitation',
] as const;
export type RegistrationPolicy = (typeof registrationPolicies)[number];
export const registrationPolicySchema = {
  type: 'string',
  enum: registrationPolicies,
} as const;

/** What someone can do next to get into a program. */
export const nextSteps = [
  'register',
  'join_waitlist',
  'purchase',
  'apply',
  'ask_for_place',
  'answer_offer',
  'wait_for_decision',
  'accept_invitation',
  'needs_invitation',
  'wait_until_open',
  'wait_for_class',
  'closed',
] as const;
export type NextStep = (typeof nextSteps)[number];
export const nextStepSchema = { type: 'string', enum: nextSteps } as const;

/** The steps a website shows, in the words of the button. Where nobody can enter
 * today the program stays listed, and its button only opens its details. */
export const entrySteps = [
  'register',
  'join_waitlist',
  'purchase',
  'apply',
  'ask_for_place',
  'wait_until_open',
  'wait_for_class',
  'closed',
] as const satisfies readonly NextStep[];
const entryLabels: Readonly<Record<(typeof entrySteps)[number], string>> = {
  register: 'Register',
  join_waitlist: 'Join the waitlist',
  purchase: 'Buy',
  apply: 'Apply',
  ask_for_place: 'Ask for a place',
  wait_until_open: 'See details',
  wait_for_class: 'See details',
  closed: 'See details',
};

/** How a visitor gets into a listed program, or that nobody can today: decided
 * here, only shown there. The fallback serves registration without a class,
 * which has no step of its own. */
export function publicEntry(
  step: PublicStep | undefined,
  fallback: 'purchase' | 'register',
) {
  const next = entrySteps.find((item) => item === step?.step) ?? fallback;
  return {
    policy: step?.policy ?? null,
    step: next,
    label: entryLabels[next],
    opensAt: step?.opensAt?.toISOString() ?? null,
    closesAt: step?.closesAt?.toISOString() ?? null,
  };
}

export interface PublicStep {
  policy: RegistrationPolicy | null;
  step: NextStep;
  opensAt: Date | null;
  closesAt: Date | null;
}

/** What anyone can do next in each offered program that the public may read.
 * Empty on a database without the registration policies migration. */
export async function publicProgramSteps(
  sql: Sql,
  deploymentIds: string[],
): Promise<Map<string, PublicStep>> {
  if (
    deploymentIds.length === 0 ||
    !(await hasDatabaseFunction(
      sql,
      'becomuna_auth.public_program_steps(uuid[])',
    ))
  )
    return new Map();
  const { rows } = await sql.query<{
    deployment_id: string;
    policy: RegistrationPolicy | null;
    step: NextStep;
    opens_at: Date | null;
    closes_at: Date | null;
  }>('SELECT * FROM becomuna_auth.public_program_steps($1::uuid[])', [
    deploymentIds,
  ]);
  return new Map(
    rows.map((row) => [
      row.deployment_id,
      {
        policy: row.policy,
        step: row.step,
        opensAt: row.opens_at,
        closesAt: row.closes_at,
      },
    ]),
  );
}
