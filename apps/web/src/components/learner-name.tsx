import { Link } from 'react-router-dom';
import { usePersonHref } from '../lib/person-names.js';

/** A learner's name, opening their record, or People for everyone else. */
export function LearnerName({ id, name }: { id: string; name: string }) {
  const href = usePersonHref()(id);
  return href ? <Link to={href}>{name}</Link> : name;
}
