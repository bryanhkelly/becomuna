import { Button, Input, Select } from '@becomuna/brentwood';
import { activityKinds } from '../lib/curriculum-input.js';
import { readableCode } from '../lib/person-record.js';

type Activity = {
  title: string;
  kind: string;
  assetId?: string;
  fromActivityId?: string;
};
type Lesson = {
  title: string;
  activities: Activity[];
  fromLessonId?: string;
};
type Unit = { title: string; lessons: Lesson[] };

const activity = (): Activity => ({ title: '', kind: 'reading' });
const lesson = (): Lesson => ({ title: '', activities: [activity()] });
const unit = (): Unit => ({ title: '', lessons: [lesson()] });

export function CurriculumStructureEditor({
  id,
  value,
  onChange,
  disabled,
  keepsFiles = false,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  /** A next version: files stay with their activities. */
  keepsFiles?: boolean;
}) {
  const units = JSON.parse(value) as Unit[];

  function edit(change: (draft: Unit[]) => void) {
    const draft = structuredClone(units);
    change(draft);
    onChange(JSON.stringify(draft));
  }

  return (
    <div id={id} className="record-stack" aria-label="Curriculum structure">
      {units.map((entry, u) => (
        <fieldset key={u} disabled={disabled} className="record-stack">
          <legend>Unit {u + 1}</legend>
          <label>
            Unit title
            <Input
              required
              value={entry.title}
              onChange={(event) =>
                edit((draft) => {
                  draft[u]!.title = event.target.value;
                })
              }
            />
          </label>
          {entry.lessons.map((item, l) => (
            <fieldset key={l} className="record-stack">
              <legend>Lesson {l + 1}</legend>
              <label>
                Lesson title
                <Input
                  required
                  value={item.title}
                  onChange={(event) =>
                    edit((draft) => {
                      draft[u]!.lessons[l]!.title = event.target.value;
                    })
                  }
                />
              </label>
              {item.activities.map((entry, a) => (
                <fieldset key={a} className="record-stack">
                  <legend>Activity {a + 1}</legend>
                  <label>
                    Activity title
                    <Input
                      required
                      value={entry.title}
                      onChange={(event) =>
                        edit((draft) => {
                          draft[u]!.lessons[l]!.activities[a]!.title =
                            event.target.value;
                        })
                      }
                    />
                  </label>
                  <label>
                    Activity kind
                    <Select
                      required
                      value={entry.kind}
                      onChange={(event) =>
                        edit((draft) => {
                          draft[u]!.lessons[l]!.activities[a]!.kind =
                            event.target.value;
                        })
                      }
                    >
                      {activityKinds.map((kind) => (
                        <option key={kind} value={kind}>
                          {readableCode(kind)}
                        </option>
                      ))}
                    </Select>
                  </label>
                  {keepsFiles ? null : (
                    <label>
                      File reference (optional)
                      <Input
                        value={entry.assetId || ''}
                        onChange={(event) =>
                          edit((draft) => {
                            const next = draft[u]!.lessons[l]!.activities[a]!;
                            if (event.target.value) {
                              next.assetId = event.target.value;
                            } else {
                              delete next.assetId;
                            }
                          })
                        }
                      />
                    </label>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    disabled={disabled || item.activities.length === 1}
                    onClick={() =>
                      edit((draft) => {
                        draft[u]!.lessons[l]!.activities.splice(a, 1);
                      })
                    }
                  >
                    Remove activity {a + 1}
                  </Button>
                </fieldset>
              ))}
              <div className="action-row">
                <Button
                  type="button"
                  variant="outline"
                  disabled={disabled}
                  onClick={() =>
                    edit((draft) => {
                      draft[u]!.lessons[l]!.activities.push(activity());
                    })
                  }
                >
                  Add activity
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={disabled || entry.lessons.length === 1}
                  onClick={() =>
                    edit((draft) => {
                      draft[u]!.lessons.splice(l, 1);
                    })
                  }
                >
                  Remove lesson {l + 1}
                </Button>
              </div>
            </fieldset>
          ))}
          <div className="action-row">
            <Button
              type="button"
              variant="outline"
              disabled={disabled}
              onClick={() =>
                edit((draft) => {
                  draft[u]!.lessons.push(lesson());
                })
              }
            >
              Add lesson
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={disabled || units.length === 1}
              onClick={() =>
                edit((draft) => {
                  draft.splice(u, 1);
                })
              }
            >
              Remove unit {u + 1}
            </Button>
          </div>
        </fieldset>
      ))}
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        onClick={() =>
          edit((draft) => {
            draft.push(unit());
          })
        }
      >
        Add unit
      </Button>
    </div>
  );
}
