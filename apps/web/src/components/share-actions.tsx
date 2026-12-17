import {
  Button,
  CopyLinkButton,
  Inline,
  Input,
  Stack,
  Typography,
} from '@becomuna/brentwood';
import { useRef, useState } from 'react';
import {
  canShareNatively,
  copyText,
  shareNatively,
  type ShareContent,
} from '../lib/share.js';

/**
 * Hands existing content to the system share sheet when the browser offers
 * one. Rendered only where sharing is available; no access is created.
 */
export function NativeShareButton({
  content,
  label = 'Share…',
}: {
  content: ShareContent;
  label?: string;
}) {
  const [status, setStatus] = useState('');
  if (!canShareNatively(content)) return null;
  return (
    <Stack gap="compact">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          setStatus('');
          void shareNatively(content).then((outcome) =>
            setStatus(
              outcome === 'failed'
                ? 'Sharing is unavailable. Copy instead.'
                : '',
            ),
          );
        }}
      >
        {label}
      </Button>
      <Typography as="p" variant="caption" tone="muted" role="status">
        {status}
      </Typography>
    </Stack>
  );
}

/** Copy a non-URL value such as an invitation code or prepared message. */
export function CopyTextButton({
  text,
  label,
  copiedLabel = 'Copied',
  manualLabel,
}: {
  text: string;
  label: string;
  copiedLabel?: string;
  /** Accessible name of the read-only fallback when the clipboard fails. */
  manualLabel: string;
}) {
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle');
  const busy = useRef(false);
  return (
    <Stack gap="compact">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          if (busy.current) return;
          busy.current = true;
          void copyText(text)
            .then((copied) => setState(copied ? 'copied' : 'manual'))
            .finally(() => {
              busy.current = false;
            });
        }}
      >
        {state === 'copied' ? copiedLabel : label}
      </Button>
      <Typography as="p" variant="caption" tone="muted" role="status">
        {state === 'copied'
          ? `${copiedLabel}.`
          : state === 'manual'
            ? 'Clipboard unavailable. Copy it manually.'
            : ''}
      </Typography>
      {state === 'manual' ? (
        <Input
          aria-label={manualLabel}
          readOnly
          value={text}
          onFocus={(event) => event.currentTarget.select()}
        />
      ) : null}
    </Stack>
  );
}

/** Copy and share one public or managed in-application link. */
export function ShareLinkActions({
  url,
  title,
  text,
  copyLabel = 'Copy link',
}: {
  url: string;
  title: string;
  text?: string;
  copyLabel?: string;
}) {
  return (
    <Inline gap="compact" wrap>
      <CopyLinkButton url={url} allowed label={copyLabel} />
      <NativeShareButton content={{ title, url, ...(text ? { text } : {}) }} />
    </Inline>
  );
}
