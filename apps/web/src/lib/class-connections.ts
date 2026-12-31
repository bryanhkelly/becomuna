import { hasWorkspaceExperience } from '@becomuna/sdk';

export interface ClassConnection {
  href: string;
  label: string;
}

export interface ClassConnectionContext {
  roles: readonly string[];
  capabilities: readonly string[];
}

/** Links to existing class, learning and instructional routes. */
export function classConnections(
  surface: 'learner' | 'teaching' | 'record',
  classId: string,
  workspace: ClassConnectionContext,
): ClassConnection[] {
  const learner = hasWorkspaceExperience(workspace, 'learner');
  const teacher = hasWorkspaceExperience(workspace, 'teacher');
  const instructional = hasWorkspaceExperience(workspace, 'instructional');
  const programs =
    workspace.capabilities.includes('write_catalog') ||
    workspace.capabilities.includes('write_enrollment');
  const items: ClassConnection[] = [];
  if (surface !== 'learner' && learner) {
    items.push({
      href: `/learning/classes/${classId}`,
      label: 'Learner workspace',
    });
  }
  if (surface !== 'teaching' && teacher) {
    items.push({
      href: `/teaching/classes/${classId}`,
      label: 'Teaching workspace',
    });
  }
  if (surface === 'learner') {
    items.push(
      {
        href: '/learning/classroom-connect',
        label: 'Classroom Connect',
      },
      { href: '/learning/attendance', label: 'Attendance' },
      {
        href: '/learning/credentials',
        label: 'Certificates and badges',
      },
      { href: '/learning/support', label: 'Support and wellbeing' },
    );
  }
  if (surface !== 'learner' && instructional) {
    items.push({
      href: '/facilitation',
      label: 'Sessions and room duties',
    });
  }
  if (surface === 'record' && programs) {
    items.push({
      href: `/enrollments?classId=${encodeURIComponent(classId)}`,
      label: 'Admissions and capacity',
    });
  }
  return items;
}
