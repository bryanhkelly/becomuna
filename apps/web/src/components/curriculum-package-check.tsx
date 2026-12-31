import { Notice, RecordList, RecordRow, Stack } from '@becomuna/brentwood';
import type { CurriculumPackage } from '../lib/curriculum-package.js';
import type { CurriculumPlanCheck } from '../lib/curriculum-plan-import.js';

export const counted = (count: number, one: string) =>
  `${count} ${count === 1 ? one : `${one}s`}`;
const megabytes = (size: number) =>
  size < 100_000 ? 'under 0.1 MB' : `${(size / 1_000_000).toFixed(1)} MB`;

function changeSummary(changes: NonNullable<CurriculumPlanCheck['changes']>) {
  return (['courses', 'modules', 'lessons', 'assets'] as const).flatMap(
    (part) => {
      const { added, changed, removed } = changes[part];
      const said = [
        added.length ? `${added.length} added` : '',
        changed.length ? `${changed.length} changed` : '',
        removed.length ? `${removed.length} removed` : '',
      ].filter(Boolean);
      const name = part === 'assets' ? 'planned files' : part;
      return said.length
        ? [`${name[0]!.toUpperCase()}${name.slice(1)}: ${said.join(', ')}.`]
        : [];
    },
  );
}

/** What importing the chosen package will do, or everything that stops it. */
export function PackageCheckResult({
  source,
  check,
}: {
  source: CurriculumPackage;
  check: CurriculumPlanCheck;
}) {
  const problemCount = check.problemCount + source.problems.length;
  const warnings = [
    ...source.warnings,
    ...check.warnings.map((warning) => `${warning.message}.`),
  ];
  const listed = check.problems.length + source.problems.length;
  return (
    <Stack>
      {problemCount ? (
        <Notice tone="danger" announcement="assertive">
          {counted(problemCount, 'problem')} to fix. Nothing was imported.
          <ul>
            {source.problems.map((problem, index) => (
              <li key={`file-${index}`}>{problem}</li>
            ))}
            {check.problems.map((problem, index) => (
              <li key={`plan-${index}`}>
                {problem.path ? `${problem.path}: ` : ''}
                {problem.message}.
              </li>
            ))}
          </ul>
          {problemCount > listed
            ? `${problemCount - listed} more are not listed.`
            : null}
        </Notice>
      ) : (
        <Notice tone="success" announcement="polite">
          {check.disposition === 'new'
            ? 'No problems found. This creates new private drafts.'
            : check.disposition === 'revise'
              ? 'No problems found. This creates a new draft version of courses you already imported. Published versions, and the classes using them, stay as they are.'
              : 'This plan is already imported. Files it still needs can be loaded from this package.'}
          {check.changes ? (
            <ul>
              {changeSummary(check.changes).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}
        </Notice>
      )}
      {warnings.length ? (
        <Notice tone="attention">
          {counted(warnings.length, 'thing')} to know. You can still import.
          <ul>
            {warnings.map((warning, index) => (
              <li key={index}>{warning}</li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {!problemCount && source.files.length ? (
        <RecordList label="Files in this package">
          {source.files.map((file) => (
            <RecordRow
              key={file.assetKey}
              title={file.title}
              detail={`${file.name} · ${megabytes(file.size)} · Rights: ${file.rights}`}
            />
          ))}
        </RecordList>
      ) : null}
    </Stack>
  );
}
