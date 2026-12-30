// A Brentwood archive is either verified by a named CI run, or accepted as a
// recorded exception that names who allowed it, when and why. An exception
// belongs to one exact archive, so it never carries over to the next one.
const isRunId = (value) => /^[1-9]\d*$/.test(String(value ?? ''));
const isText = (value) => typeof value === 'string' && value.trim() !== '';

/** What is wrong with a pin's verification evidence; empty when it is sound. */
export function verificationFailures(pin) {
  const failures = [];
  const exception = pin.exception;
  if (isRunId(pin.ciRunId)) {
    if (exception)
      failures.push('Brentwood pin names both a CI run and an exception');
    return failures;
  }
  if (pin.ciRunId !== null)
    failures.push('Brentwood pin has an invalid CI run id');
  if (!exception) {
    failures.push(
      'Brentwood archive is not verified: name its CI run, or record an exception',
    );
    return failures;
  }
  for (const key of ['approvedBy', 'reason'])
    if (!isText(exception[key]))
      failures.push('Brentwood exception is missing ' + key);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(exception.approvedOn ?? ''))
    failures.push('Brentwood exception needs an approvedOn date');
  if (
    exception.sha256 !== pin.sha256 ||
    exception.sourceRevision !== pin.sourceRevision
  )
    failures.push('Brentwood exception is for a different archive');
  return failures;
}

/** What is wrong with the CI run a pin names, as GitHub reports that run. */
export function runFailures(pin, run) {
  const failures = [];
  if (String(run.id) !== String(pin.ciRunId))
    failures.push('GitHub returned a different run');
  if (run.head_sha !== pin.sourceRevision)
    failures.push('CI run checked a different Brentwood revision');
  if (run.status !== 'completed' || run.conclusion !== 'success')
    failures.push('CI run did not succeed: ' + (run.conclusion ?? run.status));
  return failures;
}
