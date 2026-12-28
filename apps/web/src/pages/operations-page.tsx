import {
  Button,
  DirectoryPage,
  EmptyState,
  Notice,
  PageFrame,
  Panel,
  RecordList,
  RecordRow,
  Spinner,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { requestErrorMessage } from '../lib/api-error.js';
import { useMySites, useOpenSite } from '../lib/my-sites.js';
import { operationsAreas } from '../lib/operations-areas.js';
import { queryView } from '../lib/page-state.js';
import { useSession } from '../lib/session.js';
import { siteSettingsHref } from '../lib/site-paths.js';
import { summarizeWork } from '../lib/staff-work.js';
import { useStaffWork } from '../lib/staff-work-queries.js';
import { navigationContext } from '../navigation-model.js';

/**
 * /site/settings, "Site settings": what needs attention, the person's sites,
 * then the jobs of running them in a few groups. A person with no site is
 * offered to create one.
 */
export function OperationsPage() {
  const navigate = useNavigate();
  const { session } = useSession();
  const sites = useMySites();
  const open = useOpenSite();
  const work = useStaffWork();
  const items = sites.data;
  const none = items?.length === 0;
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (none) void navigate('/site/new', { replace: true });
  }, [none, navigate]);

  if (!session || (!items && sites.error == null) || none)
    return (
      <PageFrame id="main-content" width="reading" tabIndex={-1}>
        <Spinner label="Opening Site settings." />
      </PageFrame>
    );

  const attention = summarizeWork(work.groups);
  const reading = work.reads.some(
    (read) => queryView(read, '').kind === 'loading',
  );
  const unread = work.reads.some((read) => read.error != null);
  const current = session.workspace;
  const needle = query.trim().toLowerCase();
  const areas = operationsAreas(navigationContext(session), needle);
  const own = (items ?? [])
    .filter((site) => site.siteName.toLowerCase().includes(needle))
    .sort(
      (a, b) =>
        Number(b.siteId === current.siteId) -
          Number(a.siteId === current.siteId) ||
        Number(b.organizationId === current.organizationId) -
          Number(a.organizationId === current.organizationId),
    );
  return (
    <DirectoryPage
      frameId="main-content"
      title="Site settings"
      subtitle="What needs you now, then everything for running your sites."
      query={query}
      onQueryChange={setQuery}
      searchLabel="Find a task"
      searchPlaceholder="Alerts, funding, partners"
    >
      <div className="directory-sections">
        <Stack>
          {needle ? null : (
            <Panel title="Needs attention">
              {unread ? (
                <Notice tone="attention">
                  Some of this could not be loaded, so something may be missing.
                </Notice>
              ) : null}
              {attention.length ? (
                <RecordList label="Needs attention" presentation="plain">
                  {attention.map((task) => (
                    <RecordRow
                      key={task.id}
                      title={task.title}
                      {...(task.href ? { href: task.href } : {})}
                      {...(task.description
                        ? { detail: task.description }
                        : {})}
                      {...(task.status
                        ? {
                            status: (
                              <StatusBadge tone={task.tone ?? 'neutral'}>
                                {task.status}
                              </StatusBadge>
                            ),
                          }
                        : {})}
                    />
                  ))}
                </RecordList>
              ) : reading ? (
                <Spinner label="Checking what needs you." />
              ) : unread ? null : (
                <EmptyState title="Nothing needs you right now" />
              )}
            </Panel>
          )}
          {needle && !own.length ? null : (
            <Panel
              title={own.length === 1 ? 'Your site' : 'Your sites'}
              description="Details, rooms, website, documents and launch."
            >
              {sites.error != null ? (
                <>
                  <Notice tone="danger" announcement="assertive">
                    {requestErrorMessage(
                      sites.error,
                      'Your sites could not be read.',
                    )}
                  </Notice>
                  <Button type="button" onClick={() => void sites.refetch()}>
                    Try again
                  </Button>
                </>
              ) : (
                <RecordList label="Your sites" presentation="plain">
                  {own.map((site) => (
                    <RecordRow
                      key={site.siteId}
                      title={site.siteName}
                      detail={site.organizationName}
                      actions={
                        <Button
                          type="button"
                          variant="secondary"
                          aria-label={`Open settings for ${site.siteName}`}
                          onClick={() =>
                            void open(site, siteSettingsHref(site))
                          }
                        >
                          Open settings
                        </Button>
                      }
                    />
                  ))}
                </RecordList>
              )}
            </Panel>
          )}
          {needle && !own.length && !areas.length ? (
            <EmptyState title="Nothing matches that" kind="matches" />
          ) : null}
          {areas.map((area) => (
            <Panel key={area.id} title={area.title}>
              <RecordList label={area.title} presentation="plain">
                {area.links.map((link) => (
                  <RecordRow
                    key={link.id}
                    title={link.title}
                    detail={link.detail}
                    href={link.href}
                  />
                ))}
              </RecordList>
            </Panel>
          ))}
        </Stack>
      </div>
    </DirectoryPage>
  );
}
