import { ClassroomPromptComposer } from '@becomuna/brentwood';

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

/** Brentwood release controls; the parent owns the canonical command and retry receipt. */
export function ClassroomActivityRelease({
  running,
  pending,
  retryRelease,
  promptKind,
  promptTitle,
  promptBody,
  pollOptions,
  pollValid,
  setPromptKind,
  setPromptTitle,
  setPromptBody,
  setPollOptions,
  onRelease,
}: ActivityReleaseProps) {
  return (
    <ClassroomPromptComposer
      value={{
        title: promptTitle,
        prompt: promptBody,
        kind: promptKind === 'poll' ? 'single' : 'text',
        choices: pollOptions,
      }}
      onChange={(draft) => {
        if (draft.title !== promptTitle) setPromptTitle(draft.title);
        if (draft.prompt !== promptBody) setPromptBody(draft.prompt);
        if (draft.choices !== pollOptions) setPollOptions(draft.choices);
        const kind = draft.kind === 'single' ? 'poll' : 'reflection';
        if (kind !== promptKind) setPromptKind(kind);
      }}
      command={pending === 'release' ? { kind: 'pending' } : { kind: 'idle' }}
      onRelease={onRelease}
      canRelease={running}
      valid={promptKind !== 'poll' || pollValid}
      disabled={Boolean(pending) && pending !== 'release'}
      retry={retryRelease}
    />
  );
}
