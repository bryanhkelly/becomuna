import { Button, Inline, Surface } from '@becomuna/brentwood';
import { useLocation, useNavigate } from 'react-router-dom';
import { useSession } from '../lib/session.js';
import { confirmLeave } from '../lib/unsaved-changes.js';
import { setWorkRun, useWorkRun, workRunPosition } from '../lib/work-run.js';
import { useGuardedNavigate } from './unsaved-changes-guard.js';

/**
 * Shown above an item opened from the Work queue: how far along the person is,
 * the next item, and the way back.
 */
export function WorkRunBar() {
  const { scopeKey } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const guardedNavigate = useGuardedNavigate();
  const run = useWorkRun();
  if (!run || run.scope !== scopeKey) return null;
  const position = workRunPosition(run, location);
  if (position === undefined) return null;
  const next = run.items[position + 1];
  return (
    <section aria-label="Work queue progress">
      <Surface padding="standard">
        <Inline wrap justify="between">
          <p>
            Work queue: {position + 1} of {run.items.length}
          </p>
          <Inline wrap>
            <Button variant="ghost" onClick={() => guardedNavigate('/work')}>
              Back to Work queue
            </Button>
            {next ? (
              <Button
                variant="outline"
                aria-label={`Next item: ${next.label}`}
                onClick={() =>
                  confirmLeave(() => {
                    setWorkRun({ ...run, position: position + 1 });
                    void navigate(next.href);
                    // The next item may be on the same page, which otherwise
                    // keeps the reader where the last one ended.
                    window.requestAnimationFrame(() =>
                      document
                        .querySelector<HTMLElement>('#main-content h1')
                        ?.focus(),
                    );
                  })
                }
              >
                Next item
              </Button>
            ) : null}
          </Inline>
        </Inline>
      </Surface>
    </section>
  );
}
