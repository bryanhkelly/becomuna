import { Button, DashboardPanel, EmptyState } from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import {
  clearRecentDestinations,
  recentDestinationKindLabels,
  useRecentDestinations,
} from '../lib/recent-destinations.js';
import { useRecentDestinationScope } from '../lib/recent-destination-scope.js';

/**
 * Destinations this account opened in the current workspace on this device.
 * Each link reopens through the page's ordinary authorized read.
 */
export function RecentDestinationsPanel() {
  const scope = useRecentDestinationScope();
  const items = useRecentDestinations(scope);
  return (
    <DashboardPanel
      title="Recently viewed"
      description="Kept only on this device for this workspace."
      action={
        items.length ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => clearRecentDestinations(scope)}
          >
            Clear
          </Button>
        ) : undefined
      }
    >
      {items.length ? (
        <ul className="workspace-list" aria-label="Recently viewed">
          {items.map((item) => (
            <li key={item.path}>
              <Link to={item.path}>
                <strong>{item.label}</strong>
              </Link>
              <small>{recentDestinationKindLabels[item.kind]}</small>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          title="Nothing viewed yet"
          description="Classes, events and administration pages you open will appear here."
          presentation="region"
        />
      )}
    </DashboardPanel>
  );
}
