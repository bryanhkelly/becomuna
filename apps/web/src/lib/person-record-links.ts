import {
  recordLink,
  scopedRecordPath,
  type RecordLink,
} from './record-routes.js';

export type PersonRecordLink = RecordLink;

export function personRecordLinks(input: {
  personId: string;
  classId?: string;
  /** Present when the viewer can open this person's page there. */
  organizationId?: string | undefined;
}): PersonRecordLink[] {
  // Their page holds attendance, issued records and support, so it is the one
  // place to go for anyone who may open it.
  if (input.organizationId)
    return [personPageLink(input.organizationId, input.personId)];
  const personId = encodeURIComponent(input.personId);
  const links: PersonRecordLink[] = [
    {
      href: `/attendance?learnerId=${personId}`,
      label: 'Attendance',
    },
  ];
  if (input.classId) {
    const classId = encodeURIComponent(input.classId);
    links.unshift(classCurriculumLink(input.classId));
    links.push({
      href: `/teaching/classes/${classId}/support/${personId}`,
      label: 'Support and safety',
    });
  }
  links.push({
    href: `/registrar?learnerId=${personId}`,
    label: 'Issued records',
  });
  return links;
}

/** The one page about a person, whichever list named them. */
function personPageLink(
  organizationId: string,
  personId: string,
): PersonRecordLink {
  return recordLink({ kind: 'person', organizationId, personId });
}

/** Links already present on a site session attendance row. */
export function siteSessionRecordLinks(input: {
  learnerId: string;
  classId: string;
  occurrenceId: string;
  teacher: boolean;
  instructional: boolean;
  organizationId?: string | undefined;
}): PersonRecordLink[] {
  if (input.organizationId)
    return [
      classRecordLink(input.classId),
      personPageLink(input.organizationId, input.learnerId),
    ];
  const personId = encodeURIComponent(input.learnerId);
  const occurrenceId = encodeURIComponent(input.occurrenceId);
  const links: PersonRecordLink[] = [classRecordLink(input.classId)];
  if (input.teacher) {
    links.push(classCurriculumLink(input.classId));
  }
  links.push({
    href: `/attendance?learnerId=${personId}`,
    label: 'Official daily attendance',
  });
  if (input.instructional) {
    links.push(classOccurrenceLink(input.occurrenceId), {
      href: `/sessions/${occurrenceId}/support/${personId}`,
      label: 'Support and safety',
    });
  }
  links.push({
    href: `/registrar?learnerId=${personId}`,
    label: 'Issued records',
  });
  return links;
}

export function matchingLearner<T extends { learnerId: string }>(
  items: readonly T[],
  learnerId: string | null,
): T[] {
  if (!learnerId) return items.slice();
  return items.filter((item) => item.learnerId === learnerId);
}

/** Links for a learner already shown on a class record. */
export function classRosterRecordLinks(input: {
  personId: string;
  classId: string;
  teacher: boolean;
  instructional: boolean;
  organizationId?: string | undefined;
}): PersonRecordLink[] {
  if (input.organizationId)
    return [personPageLink(input.organizationId, input.personId)];
  const personId = encodeURIComponent(input.personId);
  const classId = encodeURIComponent(input.classId);
  const links: PersonRecordLink[] = [];
  if (input.teacher) {
    links.push(classCurriculumLink(input.classId));
  }
  links.push({
    href: `/attendance?learnerId=${personId}`,
    label: 'Attendance',
  });
  if (input.instructional) {
    links.push({
      href: `/teaching/classes/${classId}/support/${personId}`,
      label: 'Support and safety',
    });
  }
  links.push({
    href: `/registrar?learnerId=${personId}`,
    label: 'Issued records',
  });
  return links;
}

/** The teaching view of a class, opened on its curriculum. */
function classCurriculumLink(classId: string): PersonRecordLink {
  return recordLink(
    { kind: 'class', classId, view: { as: 'teaching', tab: 'curriculum' } },
    'Class curriculum',
  );
}

/** The facilitator session for a class schedule occurrence. */
export function classOccurrenceLink(occurrenceId: string): PersonRecordLink {
  return recordLink({ kind: 'session', occurrenceId });
}

/** The deployment record already named by an enrollment placement. */
export function deploymentRecordLink(deploymentId: string): PersonRecordLink {
  return recordLink({ kind: 'deployment', deploymentId });
}

/** The class record already named by a staff credential grant. */
export function classRecordLink(classId: string): PersonRecordLink {
  return recordLink({ kind: 'class', classId });
}

/** The organization record already named by a publisher or assignment. */
export function organizationRecordLink(
  organizationId: string,
): PersonRecordLink {
  return recordLink({ kind: 'organization', organizationId });
}

const scopeLabels: Record<string, string> = {
  organization: 'Organization',
  class: 'Class',
  site: 'Site',
};

/**
 * The record page for an institutional assignment scope.
 * Operation and network scopes have no record route, so they stay text.
 */
export function institutionalScopeLink(input: {
  organizationId: string;
  scopeKind: string;
  scopeId: string;
}): PersonRecordLink | null {
  const label = scopeLabels[input.scopeKind];
  const href =
    label &&
    scopedRecordPath({
      organizationId: input.organizationId,
      kind: input.scopeKind,
      id: input.scopeId,
    });
  return href && label ? { href, label } : null;
}
