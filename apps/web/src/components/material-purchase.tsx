import { Drawer } from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { materialBuyers, type Material } from '../lib/materials.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { FamilyPurchase } from './family-purchase.js';

const purchases = '/me/settings/purchases';

function MaterialPurchase({
  material,
  refresh,
}: {
  material: Material;
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  return (
    <FamilyPurchase
      id={`${material.materialId}:${material.priceId}`}
      amount={material.amount}
      currency={material.currency}
      buyers={materialBuyers(material)}
      buyerHelp="A child you choose can download it, and so can you."
      refresh={refresh}
      {...(material.owned
        ? {
            owned: (
              <>
                You already have this. Download it from{' '}
                <Link to={purchases}>your purchases</Link>.
              </>
            ),
          }
        : {})}
      bought={
        <>
          It is ready to download from{' '}
          <Link to={purchases}>your purchases</Link>.
        </>
      }
      order={async (command) =>
        unwrap(
          await client.POST('/api/v1/materials/{materialId}/purchases', {
            headers,
            params: { path: { materialId: material.materialId } },
            body: { priceId: material.priceId, ...command },
          }),
        )
      }
    >
      <p>{material.description}</p>
      <p>
        Sold by {material.sellerName}. It is a file to download, for personal
        use.
      </p>
    </FamilyPurchase>
  );
}

export function MaterialPurchaseDrawer({
  material,
  onClose,
  refresh,
}: {
  material: Material | undefined;
  onClose: () => void;
  refresh: () => Promise<void>;
}) {
  return (
    <Drawer
      title={material?.title ?? 'Material'}
      open={material !== undefined}
      onClose={onClose}
    >
      {material ? (
        <MaterialPurchase
          key={material.materialId}
          material={material}
          refresh={refresh}
        />
      ) : null}
    </Drawer>
  );
}
