/** Pure execution state contract. A restricted durable transaction must
 * compare the complete prior snapshot and reserve/reconcile funds atomically.
 * This module neither authorizes a provider nor performs network requests.
 */
export interface GenerationExecution {
  operationKey: string;
  requestDigest: string;
  configurationRevision: string;
  currency: 'USD';
  reservedMicros: number;
  state: 'reserved' | 'submitted' | 'uncertain' | 'settled' | 'cancelled';
  revision: number;
  actualMicros: number | null;
}

export type GenerationExecutionAction =
  | { kind: 'submit' }
  | { kind: 'uncertain' }
  | { kind: 'settle'; actualMicros: number }
  | { kind: 'cancel_before_submission' };

function money(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

export function transitionGenerationExecution(
  prior: Readonly<GenerationExecution>,
  expectedRevision: number,
  action: Readonly<GenerationExecutionAction>,
): GenerationExecution | null {
  if (
    !prior.operationKey ||
    !/^[a-f0-9]{64}$/.test(prior.requestDigest) ||
    !prior.configurationRevision ||
    prior.currency !== 'USD' ||
    !money(prior.reservedMicros) ||
    !money(prior.revision) ||
    !Number.isSafeInteger(prior.revision + 1) ||
    prior.revision !== expectedRevision ||
    prior.actualMicros !== null ||
    !['reserved', 'submitted', 'uncertain'].includes(prior.state)
  ) {
    return null;
  }
  const next = { ...prior, revision: prior.revision + 1 };
  switch (action.kind) {
    case 'submit':
      return prior.state === 'reserved'
        ? { ...next, state: 'submitted' }
        : null;
    case 'uncertain':
      return prior.state === 'submitted'
        ? { ...next, state: 'uncertain' }
        : null;
    case 'settle':
      return (
        (prior.state === 'submitted' || prior.state === 'uncertain') &&
        money(action.actualMicros)
      )
        ? { ...next, state: 'settled', actualMicros: action.actualMicros }
        : null;
    case 'cancel_before_submission':
      return prior.state === 'reserved'
        ? { ...next, state: 'cancelled', actualMicros: 0 }
        : null;
    default:
      return null;
  }
}
