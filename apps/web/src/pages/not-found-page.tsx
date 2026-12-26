import { NotFoundPage as NotFoundView } from '@becomuna/brentwood/pages';
import { useNavigate } from 'react-router-dom';

export function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <NotFoundView
      frameId="main-content"
      width="reading"
      title="Page not found"
      subtitle="This route is not part of the current application manifest."
      message="No application content was loaded for this address."
      returnLabel="Return to workspace"
      onReturn={() => void navigate('/')}
    />
  );
}
