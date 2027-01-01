/**
 * Something wrong with an optional service's settings. The message names
 * settings and never repeats a value, so it may be logged.
 */
export class ServiceSettingsError extends Error {}

/** Only some of the settings a service needs are set. */
export class IncompleteServiceSettings extends ServiceSettingsError {
  constructor(
    service: string,
    readonly missing: readonly string[],
  ) {
    super(
      `${service} configuration is incomplete: set ${missing.join(', ')}, or remove the rest`,
    );
  }
}

/** The settings that hold something. A setting left blank counts as not set. */
export function filledSettings(
  environment: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(environment).filter(([, value]) => value?.trim()),
  );
}

/** Each needed setting's value, or an error naming every one that is absent. */
export function requiredSettings<Name extends string>(
  service: string,
  environment: NodeJS.ProcessEnv,
  names: readonly Name[],
): Record<Name, string> {
  const missing = names.filter((name) => !environment[name]?.trim());
  if (missing.length) throw new IncompleteServiceSettings(service, missing);
  return Object.fromEntries(
    names.map((name) => [name, environment[name]]),
  ) as Record<Name, string>;
}

export type ServiceState = 'configured' | 'not_configured' | 'unavailable';
