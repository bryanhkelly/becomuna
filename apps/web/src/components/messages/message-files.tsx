import {
  Button,
  DocumentUploadField,
  RecordList,
  RecordRow,
  Stack,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { fileLabel } from '../../lib/file-label.js';
import {
  maximumMessageFiles,
  messageFileError,
  shortFileName,
  type ChosenFile,
  type MessageFile,
} from '../../lib/message-files.js';

/** The files of one message, as buttons that open them. */
export function MessageFileButtons({
  files,
  onOpen,
}: {
  files: readonly MessageFile[];
  onOpen: (file: MessageFile) => void;
}) {
  return (
    <>
      {files.map((file) => (
        <Button
          key={file.fileId}
          type="button"
          size="sm"
          variant="outline"
          aria-label={`Open ${file.name}, ${fileLabel(file.contentType, file.size)}`}
          onClick={() => onOpen(file)}
        >
          {shortFileName(file.name)}
        </Button>
      ))}
    </>
  );
}

/** Files that go with the next message. Nothing leaves the device until Send. */
export function MessageFileChoice({
  files,
  onChange,
  disabled,
}: {
  files: readonly ChosenFile[];
  onChange: (files: readonly ChosenFile[]) => void;
  disabled: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<string>();
  const full = files.length >= maximumMessageFiles;
  return (
    <Stack gap="compact">
      {files.length > 0 ? (
        <RecordList label="Files to send" presentation="plain">
          {files.map(({ key, file }) => (
            <RecordRow
              key={key}
              title={shortFileName(file.name)}
              detail={`${fileLabel(file.type, file.size)}. Goes with your next message.`}
              actions={
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label={`Remove ${file.name}`}
                  disabled={disabled}
                  onClick={() =>
                    onChange(files.filter((item) => item.key !== key))
                  }
                >
                  Remove
                </Button>
              }
            />
          ))}
        </RecordList>
      ) : null}
      {adding && !full ? (
        <DocumentUploadField
          label="Choose a file"
          file={null}
          onFileChange={(file) => {
            if (!file) return;
            const error = messageFileError(file);
            setProblem(error);
            if (error) return;
            onChange([...files, { key: crypto.randomUUID(), file }]);
            setAdding(false);
          }}
          accept="application/pdf,image/png,image/jpeg,image/webp"
          fileDescription="PDF, PNG, JPEG or WebP, up to 25 MB. It is checked for malware when you send. Only the two of you can open it."
          {...(problem ? { fileError: problem } : {})}
          disabled={disabled}
        />
      ) : (
        <div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled || full}
            onClick={() => {
              setProblem(undefined);
              setAdding(true);
            }}
          >
            {full
              ? `Up to ${maximumMessageFiles} files a message`
              : files.length > 0
                ? 'Add another file'
                : 'Add a file'}
          </Button>
        </div>
      )}
    </Stack>
  );
}
