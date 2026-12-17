import { Link } from 'react-router-dom';
import {
  classConnections,
  type ClassConnectionContext,
} from '../lib/class-connections.js';

export function ClassConnections({
  classId,
  surface,
  workspace,
}: {
  classId: string;
  surface: 'learner' | 'teaching' | 'record';
  workspace: ClassConnectionContext | undefined;
}) {
  if (!workspace) return null;
  const items = classConnections(surface, classId, workspace);
  if (!items.length) return null;
  return (
    <nav
      className="institutional-navigation"
      aria-label="Related class records"
    >
      {items.map((item) => (
        <Link key={item.href} to={item.href}>
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
