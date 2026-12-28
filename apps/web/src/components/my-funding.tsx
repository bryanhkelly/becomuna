import {
  DashboardPanel,
  Panel,
  RecordList,
  RecordRow,
} from '@becomuna/brentwood';
import { fundingDetail, type MyFunding as Item } from '../lib/funding.js';
import { useMyFunding } from '../lib/use-my-funding.js';

function Rows({ items, named }: { items: readonly Item[]; named?: boolean }) {
  return (
    <RecordList label="Funding" presentation="plain">
      {items.map((item) => (
        <RecordRow
          key={item.id}
          title={`From ${item.sponsorName}`}
          detail={`${named && item.forName ? `For ${item.forName} · ` : ''}${fundingDetail(item)}`}
        />
      ))}
    </RecordList>
  );
}

/** Funding the person or their child was given, shown once there is some. */
export function MyFunding() {
  const items = useMyFunding().data?.items ?? [];
  return items.length ? (
    <Panel
      title="Funding"
      description="What a sponsor gave you. It cannot be used at checkout yet; ask your school to apply it."
    >
      <Rows items={items} named />
    </Panel>
  ) : null;
}

/** One child's funding, for the guardian. */
export function ChildFunding({ learnerId }: { learnerId: string }) {
  const items = (useMyFunding().data?.items ?? []).filter(
    (item) => item.learnerId === learnerId,
  );
  return items.length ? (
    <DashboardPanel title="Funding">
      <Rows items={items} />
    </DashboardPanel>
  ) : null;
}
