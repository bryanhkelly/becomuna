import {
  Field,
  FormSection,
  Grid,
  Input,
  Notice,
  RepeatingFields,
  Select,
  Stack,
} from '@becomuna/brentwood';
import {
  assignKind,
  gradeCategoriesProblem,
  gradeCategoryDrafts,
  gradingMethods,
  totalWeight,
  workKinds,
  type GradeCategoryDraft,
} from '../lib/grade-categories.js';
import type { GradingSettingsView } from '../lib/grading.js';
import { formText, type OperationField } from '../lib/operation-draft.js';

const MOST_CATEGORIES = 20;

function GradeCategoryEditor({
  id,
  drafts,
  weighted,
  disabled,
  onChange,
}: {
  id: string;
  drafts: readonly GradeCategoryDraft[];
  weighted: boolean;
  disabled: boolean;
  onChange: (drafts: GradeCategoryDraft[]) => void;
}) {
  const change = (
    draft: GradeCategoryDraft,
    part: Partial<GradeCategoryDraft>,
  ) =>
    onChange(
      drafts.map((row) => (row.id === draft.id ? { ...row, ...part } : row)),
    );
  return (
    <div id={id}>
      <Stack>
        <RepeatingFields
          label="Grade categories"
          items={drafts}
          addLabel="Add category"
          maxItems={MOST_CATEGORIES}
          disabled={disabled}
          onAdd={() =>
            onChange([
              ...drafts,
              {
                id: crypto.randomUUID(),
                name: '',
                weight: '',
                dropLowest: '0',
                kinds: [],
              },
            ])
          }
          onRemove={(removed) =>
            onChange(drafts.filter((draft) => draft.id !== removed))
          }
          renderItem={(draft, index) => (
            <Grid columns={weighted ? 3 : 2}>
              <Field label={`Category ${index + 1} name`} required>
                <Input
                  value={draft.name}
                  maxLength={80}
                  disabled={disabled}
                  onChange={(event) =>
                    change(draft, { name: event.target.value })
                  }
                />
              </Field>
              {weighted ? (
                <Field label={`Category ${index + 1} weight (%)`} required>
                  <Input
                    inputMode="decimal"
                    value={draft.weight}
                    disabled={disabled}
                    onChange={(event) =>
                      change(draft, { weight: event.target.value })
                    }
                  />
                </Field>
              ) : null}
              <Field label={`Category ${index + 1} lowest scores to drop`}>
                <Input
                  inputMode="numeric"
                  value={draft.dropLowest}
                  disabled={disabled}
                  onChange={(event) =>
                    change(draft, { dropLowest: event.target.value })
                  }
                />
              </Field>
            </Grid>
          )}
        />
        {weighted && drafts.length ? (
          <Notice tone={totalWeight(drafts) === 100 ? 'success' : 'attention'}>
            Weights add up to {totalWeight(drafts)}%.
          </Notice>
        ) : null}
        {drafts.length ? (
          <FormSection
            title="Where work goes"
            description="The category each kind of work counts in. You can move any piece of work in the gradebook."
            disabled={disabled}
          >
            <Grid columns={3}>
              {workKinds.map((kind) => (
                <Field key={kind.value} label={kind.label}>
                  <Select
                    value={
                      drafts.find((draft) => draft.kinds.includes(kind.value))
                        ?.id ?? ''
                    }
                    disabled={disabled}
                    onChange={(event) =>
                      onChange(
                        assignKind(drafts, kind.value, event.target.value),
                      )
                    }
                  >
                    <option value="">Choose for each piece of work</option>
                    {drafts.map((draft, index) => (
                      <option key={draft.id} value={draft.id}>
                        {draft.name.trim() || `Category ${index + 1}`}
                      </option>
                    ))}
                  </Select>
                </Field>
              ))}
            </Grid>
          </FormSection>
        ) : null}
      </Stack>
    </div>
  );
}

/** Fields for how a grade is added up, beside the other grading settings. */
export function gradeCategoryFields(
  initial: GradingSettingsView,
): OperationField[] {
  const draftsOf = (value: unknown) =>
    (Array.isArray(value) ? value : []) as readonly GradeCategoryDraft[];
  return [
    {
      name: 'method',
      label: 'How the grade adds up',
      type: 'select',
      required: true,
      options: gradingMethods,
      initialValue: initial.method,
      description:
        'With weights, a category with nothing graded yet leaves its weight to the others.',
    },
    {
      name: 'gradeCategories',
      label: 'How work is grouped',
      wide: true,
      description:
        'Such as Homework and Tests. With total points they are optional, and only group work so its lowest scores can be dropped.',
      initialValue: gradeCategoryDrafts(initial.categories),
      validate: (value, values) =>
        gradeCategoriesProblem(draftsOf(value), values['method']),
      renderControl: ({ id, value, values, onChange, disabled }) => (
        <GradeCategoryEditor
          id={id}
          drafts={draftsOf(value)}
          weighted={formText(values['method']) === 'weighted_categories'}
          disabled={disabled}
          onChange={onChange}
        />
      ),
    },
  ];
}
