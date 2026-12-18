export type PersonRecordLink = {
  href: string;
  label: string;
};

export function personRecordLinks(input: {
  personId: string;
  classId?: string;
  /** Present when the viewer reads this organization's people directory. */
  organizationId?: string;
}): PersonRecordLink[] {
  const personId = encodeURIComponent(input.personId);
  const links: PersonRecordLink[] = [
    {
      href: `/attendance?learnerId=${personId}`,
      label: 'Attendance',
    },
  ];
  if (input.organizationId)
    links.unshift({
      href: `/organizations/${encodeURIComponent(input.organizationId)}/people/${personId}`,
      label: 'Person record',
    });
  if (input.classId) {
    const classId = encodeURIComponent(input.classId);
    links.unshift({
      href: `/teaching/classes/${classId}?view=curriculum`,
      label: 'Class curriculum',
    });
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

/** Links already present on a site session attendance row. */
export function siteSessionRecordLinks(input: {
  learnerId: string;
  classId: string;
  occurrenceId: string;
  teacher: boolean;
  instructional: boolean;
}): PersonRecordLink[] {
  const personId = encodeURIComponent(input.learnerId);
  const classId = encodeURIComponent(input.classId);
  const occurrenceId = encodeURIComponent(input.occurrenceId);
  const links: PersonRecordLink[] = [
    { href: `/classes/${classId}`, label: 'Class' },
  ];
  if (input.teacher) {
    links.push({
      href: `/teaching/classes/${classId}?view=curriculum`,
      label: 'Class curriculum',
    });
  }
  links.push({
    href: `/attendance?learnerId=${personId}`,
    label: 'Official daily attendance',
  });
  if (input.instructional) {
    links.push(
      { href: `/sessions/${occurrenceId}`, label: 'Session' },
      {
        href: `/sessions/${occurrenceId}/support/${personId}`,
        label: 'Support and safety',
      },
    );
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
}): PersonRecordLink[] {
  const personId = encodeURIComponent(input.personId);
  const classId = encodeURIComponent(input.classId);
  const links: PersonRecordLink[] = [];
  if (input.teacher) {
    links.push({
      href: `/teaching/classes/${classId}?view=curriculum`,
      label: 'Class curriculum',
    });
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

/** The facilitator session for a class schedule occurrence. */
export function classOccurrenceLink(occurrenceId: string): PersonRecordLink {
  return {
    href: `/sessions/${encodeURIComponent(occurrenceId)}`,
    label: 'Session',
  };
}

/** The deployment record already named by an enrollment placement. */
export function deploymentRecordLink(deploymentId: string): PersonRecordLink {
  return {
    href: `/deployments/${encodeURIComponent(deploymentId)}`,
    label: 'Deployment',
  };
}

/** The class record already named by a staff credential grant. */
export function classRecordLink(classId: string): PersonRecordLink {
  return {
    href: `/classes/${encodeURIComponent(classId)}`,
    label: 'Class',
  };
}

/** The class a learner or guardian already sees on a grade or credential. */
export function classExperienceLink(
  classId: string,
  family: boolean,
): PersonRecordLink {
  const id = encodeURIComponent(classId);
  return family
    ? {
        href: `/family/classes/${id}/grades`,
        label: 'Released grades',
      }
    : { href: `/learning/classes/${id}`, label: 'Class' };
}

/** The organization record already named by a publisher or assignment. */
export function organizationRecordLink(
  organizationId: string,
): PersonRecordLink {
  return {
    href: `/organizations/${encodeURIComponent(organizationId)}`,
    label: 'Organization',
  };
}

/**
 * The record page for an institutional assignment scope.
 * Operation and network scopes have no record route, so they stay text.
 */
export function institutionalScopeLink(input: {
  organizationId: string;
  scopeKind: string;
  scopeId: string;
}): PersonRecordLink | null {
  const scopeId = encodeURIComponent(input.scopeId);
  const organizationId = encodeURIComponent(input.organizationId);
  if (input.scopeKind === 'organization') {
    return organizationRecordLink(input.scopeId);
  }
  if (input.scopeKind === 'class') {
    return { href: `/classes/${scopeId}`, label: 'Class' };
  }
  if (input.scopeKind === 'site') {
    return {
      href: `/organizations/${organizationId}/sites/${scopeId}/settings`,
      label: 'Site',
    };
  }
  return null;
}
