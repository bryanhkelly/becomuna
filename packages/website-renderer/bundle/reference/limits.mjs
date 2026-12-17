export const LIMITS = Object.freeze({
  maxDepth: 12,
  maxNodes: 400,
  maxCollectionItems: 48,
  maxStringLength: 8_192,
});

export function createBudget() {
  return { depth: 0, nodes: 0, errors: [] };
}

export function enterNode(budget, depth = 1) {
  const nextDepth = budget.depth + depth;
  const nextNodes = budget.nodes + 1;
  const error = nextDepth > LIMITS.maxDepth ? 'max-depth-exceeded'
    : nextNodes > LIMITS.maxNodes ? 'max-nodes-exceeded' : null;
  if (error) {
    budget.errors.push(error);
    throw new RangeError(error);
  }
  budget.depth = nextDepth;
  budget.nodes = nextNodes;
}

export function leaveNode(budget, depth = 1) {
  budget.depth -= depth;
}
