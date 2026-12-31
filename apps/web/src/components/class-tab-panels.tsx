import { Spinner } from '@becomuna/brentwood';
import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';

// The larger tabs of the staff class page load when they are first shown.
const Gradebook = lazy(() =>
  import('./class-gradebook.js').then((module) => ({
    default: module.ClassGradebook,
  })),
);
const PeriodGrades = lazy(() =>
  import('./teacher-period-grades.js').then((module) => ({
    default: module.TeacherPeriodGrades,
  })),
);
const Assessments = lazy(() =>
  import('./class-assessments-tab.js').then((module) => ({
    default: module.ClassAssessmentsTab,
  })),
);
const LessonGuides = lazy(() =>
  import('./lesson-content.js').then((module) => ({
    default: module.ClassLessonGuides,
  })),
);

function whenShown<Props extends object>(
  Panel: ComponentType<Props>,
  label: string,
) {
  return function TabPanel(props: Props): ReactNode {
    return (
      <Suspense fallback={<Spinner label={label} />}>
        <Panel {...props} />
      </Suspense>
    );
  };
}

export const ClassGradebook = whenShown(Gradebook, 'Loading the gradebook…');
export const TeacherPeriodGrades = whenShown(
  PeriodGrades,
  'Loading period grades…',
);
export const ClassAssessmentsTab = whenShown(
  Assessments,
  'Loading assessments…',
);
export const ClassLessonGuides = whenShown(
  LessonGuides,
  'Loading lesson guides…',
);
