import type { paths } from '@becomuna/sdk';

type Checklist =
  paths['/api/v1/applications/{applicationId}/checklist']['get']['responses'][200]['content']['application/json'];
export type ChecklistLine = Checklist['items'][number];

const labels: Record<ChecklistLine['item'], string> = {
  birth_date: 'Birth date given',
  signature: 'Application details signed',
  documents: 'Documents checked',
  submission: 'Application submitted',
  information: 'Questions from the school answered',
  decision: 'Decision made',
  conditions: 'Conditions of the offer met',
  offer: 'Offer accepted',
  class: 'Class chosen',
};

export const checklistStatus: Record<
  ChecklistLine['status'],
  { label: string; tone: 'success' | 'attention' | 'neutral' }
> = {
  done: { label: 'Done', tone: 'success' },
  todo: { label: 'To do', tone: 'attention' },
  waiting: { label: 'With the school', tone: 'neutral' },
};

export function checklistLabel(line: ChecklistLine): string {
  return line.openCount > 0
    ? `${labels[line.item]} (${line.openCount} open)`
    : labels[line.item];
}
