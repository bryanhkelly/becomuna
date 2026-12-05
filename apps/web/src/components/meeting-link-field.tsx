import { Input, WorkspaceNotice } from '@becomuna/brentwood';
import { detectMeetingProvider } from '../lib/meeting-navigation.js';

export function MeetingLinkField({
  id,
  value,
  onChange,
  disabled,
}: {
  id: string;
  value: string;
  onChange: (next: string) => void;
  disabled: boolean;
}) {
  const detected = detectMeetingProvider(value);
  return (
    <div className="page-stack">
      <Input
        id={id}
        type="url"
        value={value}
        disabled={disabled}
        placeholder="https://zoom.us/j/12345678901"
        onChange={(event) => onChange(event.target.value)}
      />
      {detected ? (
        <WorkspaceNotice tone="info">
          {detected.label} meeting link recognized. The provider has not been
          contacted, and joining remains subject to provider and Class
          authorization.
        </WorkspaceNotice>
      ) : value.trim().length > 12 ? (
        <WorkspaceNotice tone="attention">
          This is not a supported Zoom, Teams or Google Meet joining link.
        </WorkspaceNotice>
      ) : null}
    </div>
  );
}
