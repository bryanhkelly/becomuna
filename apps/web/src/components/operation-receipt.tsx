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
    <dl>
      {fields.map(([name, value]) => (
        <div key={name}>
          <dt>{name.replace(/([a-z])([A-Z])/g, '$1 $2')}</dt>
          <dd>{String(value)}</dd>
        </div>
      ))}
    </dl>
  ) : null;
}
