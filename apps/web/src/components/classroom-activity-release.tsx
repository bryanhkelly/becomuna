import { Button, Field, Input, Select, Textarea, WorkspacePanel } from '@becomuna/brentwood';
import { useId } from 'react';

interface ActivityReleaseProps {
  running: boolean;
  pending: string | undefined;
  retryRelease: boolean;
  promptKind: 'reflection' | 'poll';
  promptTitle: string;
  promptBody: string;
  pollOptions: string;
  pollValid: boolean;
  setPromptKind: (value: 'reflection' | 'poll') => void;
  setPromptTitle: (value: string) => void;
  setPromptBody: (value: string) => void;
  setPollOptions: (value: string) => void;
  onRelease: () => void;
}

/** Display-only release controls; the parent owns the canonical command and retry receipt. */
export function ClassroomActivityRelease({
  running, pending, retryRelease, promptKind, promptTitle, promptBody,
  pollOptions, pollValid, setPromptKind, setPromptTitle, setPromptBody,
  setPollOptions, onRelease,
}: ActivityReleaseProps) {
  const formId = useId();
  return (
    <WorkspacePanel
              title="Release instructional activity"
              description="The prompt is submitted as an explicit, accepted release. Learner responses remain a separate record type."
            >
              <div className="form-stack">
                <Field label="Activity type" required>
                  <Select
                    id={formId + '-kind'}
                    disabled={Boolean(pending) || retryRelease}
                    value={promptKind}
                    onChange={(event) =>
                      setPromptKind(
                        event.target.value === 'poll' ? 'poll' : 'reflection',
                      )
                    }
                  >
                    <option value="reflection">Written response</option>
                    <option value="poll">Single-choice poll</option>
                  </Select>
                </Field>
                <Field label="Prompt title" required>
                  <Input
                    id={formId + '-title'}
                    disabled={Boolean(pending) || retryRelease}
                    value={promptTitle}
                    onChange={(event) => setPromptTitle(event.target.value)}
                  />
                </Field>
                <Field label="Prompt" required>
                  <Textarea
                    id={formId + '-body'}
                    disabled={Boolean(pending) || retryRelease}
                    value={promptBody}
                    onChange={(event) => setPromptBody(event.target.value)}
                  />
                </Field>
                {promptKind === 'poll' && (
                  <Field
                    label="Options (2–8 unique choices, one per line)"
                    required
                  >
                    <Textarea
                      id={formId + '-options'}
                      disabled={Boolean(pending) || retryRelease}
                      value={pollOptions}
                      onChange={(event) => setPollOptions(event.target.value)}
                      rows={5}
                    />
                  </Field>
                )}
                <div>
                  <Button
                    type="button"
                    onClick={onRelease}
                    loading={pending === 'release'}
                    disabled={
                      !running ||
                      Boolean(pending) ||
                      !promptTitle.trim() ||
                      !promptBody.trim() ||
                      (promptKind === 'poll' && !pollValid)
                    }
                  >
                    {retryRelease
                      ? 'Retry activity release'
                      : 'Release activity'}
                  </Button>
                </div>
              </div>
            </WorkspacePanel>
  );
}
