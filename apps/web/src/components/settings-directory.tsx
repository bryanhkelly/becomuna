import {
  DirectoryTable,
  Panel,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import type {
  SettingsDestination,
  SettingsGroup,
} from '../lib/settings-catalog.js';

const columns: DirectoryColumn<SettingsDestination>[] = [
  {
    id: 'destination',
    title: 'Destination',
    render: (item) => <Link to={item.href}>{item.label}</Link>,
  },
  {
    id: 'uses',
    title: 'Uses',
    render: (item) => item.description,
  },
];

export function SettingsDirectory({ groups }: { groups: SettingsGroup[] }) {
  if (!groups.length) return null;
  return (
    <>
      {groups.map((group) => (
        <div id={group.id} key={group.id} tabIndex={-1}>
          <Panel title={group.title} description={group.description}>
            <DirectoryTable
              label={group.title}
              caption={group.description}
              rows={group.destinations}
              columns={columns}
              rowKey={(item) => item.id}
            />
          </Panel>
        </div>
      ))}
    </>
  );
}
