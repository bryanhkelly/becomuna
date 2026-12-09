import {
  transitionGenerationExecution,
  type GenerationExecution,
  type GenerationExecutionAction,
} from './generation-execution.js';

/** Transaction-local accounting. Persist the budget and execution together
 * using canonical database commands; never use this as an in-memory ledger.
 */
export interface GenerationBudget {
  limitMicros: number;
  committedMicros: number;
  reservedMicros: number;
  revision: number;
}

function validAmount(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function validBudget(budget: Readonly<GenerationBudget>): boolean {
  return [
    budget.limitMicros,
    budget.committedMicros,
    budget.reservedMicros,
    budget.revision,
    budget.revision + 1,
    budget.committedMicros + budget.reservedMicros,
  ].every(validAmount);
}

export function reserveGenerationBudget(
  budget: Readonly<GenerationBudget>,
  expectedRevision: number,
  amountMicros: number,
): GenerationBudget | null {
  if (
    !validBudget(budget) ||
    budget.revision !== expectedRevision ||
    !validAmount(amountMicros) ||
    amountMicros >
      budget.limitMicros - budget.committedMicros - budget.reservedMicros
  ) {
    return null;
  }
  return {
    ...budget,
    reservedMicros: budget.reservedMicros + amountMicros,
    revision: budget.revision + 1,
  };
}

export function reconcileGenerationBudget(
  budget: Readonly<GenerationBudget>,
  expectedBudgetRevision: number,
  execution: Readonly<GenerationExecution>,
  expectedExecutionRevision: number,
  action: Readonly<GenerationExecutionAction>,
): {
  budget: GenerationBudget;
  execution: GenerationExecution;
} | null {
  if (
    !validBudget(budget) ||
    budget.revision !== expectedBudgetRevision ||
    execution.reservedMicros > budget.reservedMicros
  ) {
    return null;
  }
  const next = transitionGenerationExecution(
    execution,
    expectedExecutionRevision,
    action,
  );
  if (!next) return null;
  if (next.actualMicros === null) {
    return { budget: { ...budget }, execution: next };
  }
  const committedMicros = budget.committedMicros + next.actualMicros;
  if (!validAmount(committedMicros)) return null;
  // Record actual charges even above budget; subsequent reservations fail.
  return {
    budget: {
      ...budget,
      committedMicros,
      reservedMicros: budget.reservedMicros - execution.reservedMicros,
      revision: budget.revision + 1,
    },
    execution: next,
  };
}
