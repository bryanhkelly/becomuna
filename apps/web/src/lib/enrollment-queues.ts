export const enrollmentQueues = [
  'inquiries',
  'applications',
  'waitlists',
  'deferred',
  'recognition',
  'progress',
  'guardians',
  'course-changes',
  'health',
] as const;
export type EnrollmentQueue = (typeof enrollmentQueues)[number];

export const enrollmentQueueLabels: Readonly<Record<EnrollmentQueue, string>> =
  {
    inquiries: 'Inquiries',
    applications: 'Applications',
    waitlists: 'Waitlists',
    deferred: 'Deferred',
    recognition: 'Earlier learning',
    progress: 'From application to class',
    guardians: 'Guardians',
    'course-changes': 'Class changes',
    health: 'Health updates',
  };

/** Where one queue opens in Enrollment. */
export function enrollmentQueuePath(queue: EnrollmentQueue) {
  return `/enrollments?queue=${queue}`;
}

export function reviewsHealth(capabilities: readonly string[]) {
  return (
    capabilities.includes('read_student_health') ||
    capabilities.includes('write_student_health')
  );
}

/** The queues the person may work, by the rules the API applies to each. */
export function availableQueues(
  capabilities: readonly string[],
  operationId: string,
): readonly EnrollmentQueue[] {
  const enrolls = capabilities.includes('write_enrollment');
  return enrollmentQueues.filter((queue) =>
    queue === 'applications'
      ? true
      : !operationId
        ? false
        : queue === 'inquiries'
          ? enrolls || capabilities.includes('read_academic_record')
          : queue === 'health'
            ? reviewsHealth(capabilities)
            : enrolls,
  );
}
