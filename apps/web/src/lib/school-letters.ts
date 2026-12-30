import type { paths } from '@becomuna/sdk';

type Listed<P extends keyof paths> = paths[P] extends {
  get: {
    responses: {
      200: {
        content: { 'application/json': { items: readonly (infer I)[] } };
      };
    };
  };
}
  ? I
  : never;

export type LetterLevel =
  Listed<'/api/v1/school-office/attendance-letter-levels'>;
export type DueLetter = Listed<'/api/v1/school-office/attendance-letters/due'>;
export type SentLetter = Listed<'/api/v1/school-office/attendance-letters'>;
export type ExitCode = Listed<'/api/v1/school-office/exit-codes'>;
export type SchoolExit = Listed<'/api/v1/school-office/exits'>;
export type ExitReason = ExitCode['standardReason'];

export const letterCounts: Record<LetterLevel['counts'], string> = {
  missed: 'Every day missed',
  unexcused: 'Unexcused days only',
};
export const letterMethods: Record<
  SentLetter['deliveries'][number]['method'],
  string
> = {
  account: 'On their account',
  mail: 'Mail',
  email: 'Email',
  in_person: 'In person',
};

/** Why a student left, the same at every school. */
export const exitReasons: Record<ExitReason, string> = {
  transfer_district: 'Moved to another school in this district',
  transfer_state: 'Moved to another public school in this state',
  transfer_other_state: 'Moved to a school in another state',
  transfer_private: 'Moved to a private school',
  home_school: 'Home school',
  left_country: 'Left the country',
  dropped_out: 'Dropped out',
  illness: 'Illness',
  expelled: 'Expelled',
  aged_out: 'Reached the age limit',
  deceased: 'Died',
  other: 'Other',
  unknown: 'Not known',
};

export const isTransfer = (reason: ExitReason) =>
  reason.startsWith('transfer_');

const codeKey = 'code:';

/**
 * What staff choose from: the school's codes, then each standard reason that
 * has no code. `kind` keeps to transfers or to the others.
 */
export function exitChoices(
  codes: readonly ExitCode[],
  kind?: 'withdrawn' | 'transferred',
): { value: string; label: string }[] {
  const fits = (reason: ExitReason) =>
    !kind || isTransfer(reason) === (kind === 'transferred');
  const coded = new Set(codes.map((item) => item.standardReason));
  return [
    ...codes
      .filter((item) => fits(item.standardReason))
      .map((item) => ({
        value: `${codeKey}${item.codeId}`,
        label: `${item.code}: ${item.name}`,
      })),
    ...(Object.keys(exitReasons) as ExitReason[])
      .filter((reason) => !coded.has(reason) && fits(reason))
      .map((reason) => ({ value: reason, label: exitReasons[reason] })),
  ];
}

/** The standard reason a choice stands for, and what to send for it. */
export function readExitChoice(
  choice: string,
  codes: readonly ExitCode[],
):
  | {
      reason: ExitReason;
      body: { standardReason: ExitReason } | { exitCodeId: string };
    }
  | undefined {
  if (choice.startsWith(codeKey)) {
    const code = codes.find((item) => `${codeKey}${item.codeId}` === choice);
    return (
      code && { reason: code.standardReason, body: { exitCodeId: code.codeId } }
    );
  }
  if (!Object.hasOwn(exitReasons, choice)) return undefined;
  const reason = choice as ExitReason;
  return { reason, body: { standardReason: reason } };
}

/** Rows for a mail merge or a printed copy of each letter. */
export function letterRows(letters: readonly SentLetter[]): string[][] {
  return [
    ['Family name', 'Given name', 'Letter', 'Date', 'Text'],
    ...letters.map((item) => [
      item.familyName,
      item.givenName,
      item.levelName,
      item.letterDate,
      item.body,
    ]),
  ];
}
