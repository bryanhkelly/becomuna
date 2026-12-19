/** Presentation helpers for the People page of learners, guardians and
 * instructors: the circles the API returned, gathered by person. */

export type CircleKind = 'class' | 'study_group' | 'teaching' | 'dependent';

export type SharedContacts = {
  sharedBy: 'self' | 'guardian';
  name: string;
  contacts: { kind: 'email' | 'phone'; value: string }[];
};

export type CirclePerson = {
  personId: string;
  givenName: string;
  familyName: string;
  preferredName: string | null;
  relationship: string;
  context: string | null;
  messageClassId: string | null;
  shared: SharedContacts | null;
};

export type Circle = {
  kind: CircleKind;
  id: string;
  label: string;
  people: CirclePerson[];
};

/** The person as the rest of the page shows them, gathered across circles. */
export type Person = {
  personId: string;
  name: string;
  connections: { circle: Circle; person: CirclePerson }[];
};

const relationshipLabels: Record<string, string> = {
  classmate: 'Classmate',
  study_group_member: 'Study group member',
  learner: 'Learner',
  guardian: 'Guardian',
  teacher: 'Teacher',
  registrar: 'Registrar',
};

export function relationshipLabel(code: string) {
  const known = relationshipLabels[code];
  if (known) return known;
  const words = code.replace(/[_-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function personName(person: CirclePerson) {
  return `${person.preferredName ?? person.givenName} ${person.familyName}`;
}

/** Collects a person's connections across the given circles, in order. */
export function gatherPeople(circles: readonly Circle[]) {
  const people = new Map<string, Person>();
  for (const circle of circles) {
    for (const person of circle.people) {
      const existing = people.get(person.personId);
      if (existing) existing.connections.push({ circle, person });
      else
        people.set(person.personId, {
          personId: person.personId,
          name: personName(person),
          connections: [{ circle, person }],
        });
    }
  }
  return [...people.values()];
}

export const circleView = (circle: Pick<Circle, 'kind' | 'id'>) =>
  `${circle.kind}:${circle.id}`;
