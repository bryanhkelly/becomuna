import { AssistantWorkspacePage } from '@becomuna/brentwood/pages';
import { useAskView } from '../components/ask/use-ask-view.js';

/** Ask on its own page: the same conversation as the side panel. */
export function AskPage() {
  return (
    <AssistantWorkspacePage
      frameId="main-content"
      conversation={useAskView({ mode: 'workspace' })}
    />
  );
}
