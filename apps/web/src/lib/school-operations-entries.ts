/** School administration a site leader opens from Operations. */
export function schoolOperationsItems(capabilities: readonly string[]) {
  const can = (...names: string[]) =>
    names.some((name) => capabilities.includes(name));
  const enrolls = can('write_enrollment');
  const records = can(
    'read_academic_record',
    'write_academic_record',
    'issue_academic_record',
  );
  return [
    {
      id: 'enrollment',
      allowed: enrolls,
      title: 'Enrollment',
      description:
        'Inquiries, applications, places, waitlists and class changes.',
      action: { label: 'Open enrollment', href: '/enrollments' },
    },
    {
      id: 'student-records',
      allowed: records,
      title: 'Student records',
      description:
        'Report cards, transcripts, credits, graduation and official attendance.',
      action: { label: 'Open student records', href: '/registrar' },
    },
    {
      id: 'school-year',
      allowed: records,
      title: 'School year',
      description: 'Terms, grading periods and the days school is open.',
      action: {
        label: 'Set up the school year',
        href: '/registrar/school-year',
      },
    },
    {
      id: 'field-trips',
      allowed: enrolls || can('write_academic_record'),
      title: 'Field trips',
      description: 'Trips, permissions and who came.',
      action: { label: 'Open field trips', href: '/field-trips' },
    },
    {
      id: 'student-services',
      allowed: can(
        'read_student_support',
        'write_student_support',
        'read_student_health',
        'write_student_health',
        'read_custody_status',
        'write_custody_status',
      ),
      title: 'Student services',
      description: 'Support plans, health, pickup and custody records.',
      action: { label: 'Open student services', href: '/student-services' },
    },
  ].flatMap(({ allowed, ...item }) => (allowed ? [item] : []));
}
