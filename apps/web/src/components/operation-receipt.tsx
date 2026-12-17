import { RecordFacts } from '@becomuna/brentwood';

export function OperationReceipt({ result }: { result: unknown }) {
  if (!result || typeof result !== 'object' || Array.isArray(result))
    return null;
  const fields = Object.entries(result).filter(
    ([name, value]) =>
      /^(?:id|[a-zA-Z]+Id|url|[a-zA-Z]+Url|code|[a-zA-Z]+Code|state|status|revision|count|[a-zA-Z]+Count)$/.test(
        name,
      ) &&
      (typeof value === 'string' || typeof value === 'number'),
  );
  return fields.length > 0 ? (
    <RecordFacts
      columns={1}
      items={fields.map(([name, value]) => ({
        id: name,
        label: receiptLabel(name),
        value: String(value),
      }))}
    />
  ) : null;
}

/** "assignmentId" reads as "Assignment reference"; "state" as "State". */
function receiptLabel(name: string): string {
  const words = name
    .replace(/Id$/, 'Reference')
    .replace(/^id$/, 'reference')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
