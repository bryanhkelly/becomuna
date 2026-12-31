import { Button, ProductIcon } from '@becomuna/brentwood';
import { AssistantWorkspacePage } from '@becomuna/brentwood/pages';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { useAsk } from '../../lib/ask-context.js';
import { useGuardedNavigate } from '../unsaved-changes-guard.js';
import { useAskView } from './use-ask-view.js';

const askButtonId = 'ask-button';

/** Closing the panel returns the person to the button that opened it. */
function useCloseAsk() {
  const { setOpen } = useAsk();
  return () => {
    setOpen(false);
    document.getElementById(askButtonId)?.focus();
  };
}

/** Opens Ask beside any page. /ask already shows the whole conversation. */
export function AskButton() {
  const { offered, open, setOpen } = useAsk();
  const close = useCloseAsk();
  const { pathname } = useLocation();
  if (!offered || pathname === '/ask') return null;
  return (
    <Button
      id={askButtonId}
      type="button"
      variant="ghost"
      size="sm"
      aria-expanded={open}
      onClick={() => (open ? close() : setOpen(true))}
    >
      <ProductIcon name="ai" />
      Ask
    </Button>
  );
}

function OpenPanel() {
  const { setOpen } = useAsk();
  const navigate = useGuardedNavigate();
  return (
    <AssistantWorkspacePage
      conversation={useAskView({
        mode: 'panel',
        onClose: useCloseAsk(),
        onExpand: () => {
          setOpen(false);
          navigate('/ask');
        },
      })}
    />
  );
}

/** The side panel, placed in the shell's own dock. */
export function AskPanel({ dock }: { dock: HTMLElement | null }) {
  const { offered, open } = useAsk();
  const { pathname } = useLocation();
  return offered && open && dock && pathname !== '/ask'
    ? createPortal(<OpenPanel />, dock)
    : null;
}
