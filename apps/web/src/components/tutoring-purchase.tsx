import { Drawer } from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { materialBuyers } from '../lib/materials.js';
import { tutoringSize, type Tutoring } from '../lib/tutoring.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { FamilyPurchase } from './family-purchase.js';

/** Buys a number of tutoring sessions, for the person or for their child. */
export function TutoringPurchaseDrawer({
  tutoring,
  onClose,
  refresh,
}: {
  tutoring: Tutoring | undefined;
  onClose: () => void;
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  return (
    <Drawer
      title={tutoring?.title ?? 'Tutoring'}
      open={tutoring !== undefined}
      onClose={onClose}
    >
      {tutoring ? (
        <FamilyPurchase
          key={tutoring.packageId}
          id={`${tutoring.packageId}:${tutoring.priceId}`}
          amount={tutoring.amount}
          currency={tutoring.currency}
          buyers={materialBuyers({ ...tutoring, owned: false })}
          buyerHelp="The sessions go on their calendar, and on yours."
          refresh={refresh}
          bought={
            <>
              {tutoring.sellerName} assigns a tutor and times, and you see them
              in your calendar. Follow it in{' '}
              <Link to="/me/settings/purchases">your purchases</Link>.
            </>
          }
          order={async (command) =>
            unwrap(
              await client.POST('/api/v1/tutoring/{packageId}/purchases', {
                headers,
                params: { path: { packageId: tutoring.packageId } },
                body: { priceId: tutoring.priceId, ...command },
              }),
            )
          }
        >
          <p>{tutoring.description}</p>
          <p>
            {tutoringSize(tutoring)}, sold by {tutoring.sellerName}. They choose
            a verified tutor and agree the times with you.
          </p>
        </FamilyPurchase>
      ) : null}
    </Drawer>
  );
}
