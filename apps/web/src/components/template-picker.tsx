import { Field, Select } from '@becomuna/brentwood';
import {
  useMessageTemplates,
  type MessageTemplate,
} from '../lib/message-templates.js';
import { useBrentwoodConfirmation } from '../lib/use-brentwood-confirmation.js';

/** Fills a title and message from a template. Shown only when there are some. */
export function TemplatePicker({
  organizationId,
  written,
  disabled,
  onPick,
}: {
  organizationId: string | undefined;
  /** Something is written already, so ask before replacing it. */
  written: boolean;
  disabled?: boolean;
  onPick: (template: Pick<MessageTemplate, 'title' | 'body'>) => void;
}) {
  const templates = useMessageTemplates(organizationId);
  const confirmation = useBrentwoodConfirmation();
  if (!templates.data?.length) return null;
  const items = templates.data;
  return (
    <Field
      label="Start from a template"
      description="You can change the text before you send it."
    >
      <Select
        value=""
        disabled={disabled}
        onChange={(event) => {
          const template = items.find(
            (item) => item.templateId === event.target.value,
          );
          if (!template) return;
          void (async () => {
            if (
              !written ||
              (await confirmation.ask(
                `Replace what you wrote with "${template.name}"?`,
              ))
            )
              onPick(template);
          })();
        }}
      >
        <option value="">Choose a template</option>
        {items.map((item) => (
          <option key={item.templateId} value={item.templateId}>
            {item.shared ? item.name : `${item.name} (yours)`}
          </option>
        ))}
      </Select>
    </Field>
  );
}
