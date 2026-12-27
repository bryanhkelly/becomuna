import {
  DashboardPanel,
  Panel,
  RecordList,
  RecordRow,
} from '@becomuna/brentwood';
import {
  tutoringProgress,
  useMyTutoring,
  type MyTutoring as Item,
} from '../lib/tutoring.js';

function Rows({ items, named }: { items: readonly Item[]; named?: boolean }) {
  return (
    <RecordList label="Tutoring" presentation="plain">
      {items.map((item) => (
        <RecordRow
          key={item.entitlementId}
          title={item.title}
          detail={`${named && item.forName ? `For ${item.forName} · ` : ''}${tutoringProgress(item)}`}
        />
      ))}
    </RecordList>
  );
}

/** Tutoring the person bought or was bought, shown once there is some. */
export function MyTutoring() {
  const items = useMyTutoring().data?.items ?? [];
  return items.length ? (
    <Panel
      title="Tutoring"
      description="Each session is in your calendar once it has a time."
    >
      <Rows items={items} named />
    </Panel>
  ) : null;
}

/** One child's tutoring, for the guardian who bought it. */
export function ChildTutoring({ learnerId }: { learnerId: string }) {
  const items = (useMyTutoring().data?.items ?? []).filter(
    (item) => item.learnerId === learnerId,
  );
  return items.length ? (
    <DashboardPanel title="Tutoring">
      <Rows items={items} />
    </DashboardPanel>
  ) : null;
}
