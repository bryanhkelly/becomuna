import type { FastifyTypeProvider } from 'fastify';

type Simplify<T> = { [K in keyof T]: T[K] };

type Primitive<T> = T extends 'string'
  ? string
  : T extends 'integer' | 'number'
    ? number
    : T extends 'boolean'
      ? boolean
      : T extends 'null'
        ? null
        : unknown;

type RequiredOf<S> = S extends { required: readonly (infer R)[] }
  ? string extends R
    ? never // Widened: which keys are required is not known.
    : R
  : never;

/** Keys a validated object always has: required, or filled by a default. */
type PresentKeys<S, P> =
  | Extract<keyof P, RequiredOf<S>>
  | { [K in keyof P]: P[K] extends { default: unknown } ? K : never }[keyof P];

type ObjectOf<S> = S extends { properties: infer P }
  ? Simplify<
      { -readonly [K in PresentKeys<S, P>]: FromSchema<P[K]> } & {
        -readonly [K in Exclude<keyof P, PresentKeys<S, P>>]?: FromSchema<P[K]>;
      }
    >
  : S extends { additionalProperties: infer A extends object }
    ? Record<string, FromSchema<A>>
    : Record<string, unknown>;

/**
 * An object whose `oneOf` only lists which properties go together, such as
 * an id token, or an email with an access code.
 */
type OneOfRequired<S, U> = S extends {
  oneOf: readonly (infer A)[];
  properties: infer P;
}
  ? U extends A
    ? ObjectOf<{
        required: readonly (RequiredOf<S> | RequiredOf<U>)[];
        properties: Omit<P, Exclude<RequiredOf<A>, RequiredOf<U>> & string>;
      }>
    : never
  : never;

type ArrayOf<S> = S extends { items: infer I } ? FromSchema<I>[] : unknown[];

type Typed<S, T> = T extends 'object'
  ? ObjectOf<S>
  : T extends 'array'
    ? ArrayOf<S>
    : Primitive<T>;

type Value<S> = S extends {
  type: 'object';
  properties: object;
  oneOf: readonly (infer U)[];
}
  ? OneOfRequired<S, U>
  : S extends { const: infer C }
    ? C
    : S extends { enum: readonly (infer E)[] }
      ? E
      : S extends { anyOf: readonly (infer U)[] }
        ? FromSchema<U>
        : S extends { oneOf: readonly (infer U)[] }
          ? FromSchema<U>
          : S extends { type: readonly (infer T)[] }
            ? Typed<S, T>
            : S extends { type: infer T }
              ? Typed<S, T>
              : unknown;

/**
 * The type of a value that passed a JSON schema. The schema must keep its
 * literal types (`as const`); a widened part becomes `unknown`.
 */
export type FromSchema<S> = S extends unknown
  ? S extends { nullable: true }
    ? Value<S> | null
    : Value<S>
  : never;

/**
 * Types `request.params`, `request.query` and `request.body` from the route's
 * own schema, so a handler cannot describe a request the schema does not
 * accept. Use `server.withTypeProvider<SchemaTypes>()`.
 */
export interface SchemaTypes extends FastifyTypeProvider {
  validator: FromSchema<this['schema']>;
  serializer: unknown;
}
