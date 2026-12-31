import {
  Button,
  DirectoryPage,
  Drawer,
  Inline,
  Notice,
  Stack,
} from '@becomuna/brentwood';
import { useState } from 'react';
import {
  DocumentUploadForm,
  mayUploadDocuments,
} from '../components/document-choice.js';
import { DocumentList } from '../components/document-list.js';
import { SavedViews } from '../components/saved-views.js';
import {
  documentGroupLabels,
  documentGroups,
  type DocumentGroup,
} from '../lib/my-documents.js';
import { refreshSdkResources } from '../lib/query.js';
import { useUrlChoice } from '../lib/url-state.js';
import { useDebounced } from '../lib/use-debounced.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

type GroupChoice = DocumentGroup | '';
const longestSearch = 80;

/**
 * /documents: every file the person may already open, wherever it lives. The
 * files stay with their records, whose own downloads open them.
 */
export function DocumentsPage() {
  const { session } = useScopedSdk();
  const [group, setGroup] = useUrlChoice<GroupChoice>(
    'group',
    ['', ...documentGroups],
    '',
  );
  const [query, setQuery] = useState('');
  const search = useDebounced(query.trim());
  const [uploading, setUploading] = useState(false);
  const [added, setAdded] = useState('');
  const organizationId = session?.workspace.organizationId;
  const mayUpload = Boolean(organizationId) && mayUploadDocuments(session);
  const choices = (['', ...documentGroups] as const).filter(
    (choice) =>
      choice !== 'organization' || group === choice || Boolean(organizationId),
  );
  return (
    <DirectoryPage
      frameId="main-content"
      title="Documents"
      subtitle="Files you can open, from your classes, records, applications and purchases."
      query={query}
      onQueryChange={(value) => setQuery(value.slice(0, longestSearch))}
      searchLabel="Find a document"
      searchPlaceholder="Name, class or person"
      {...(mayUpload
        ? {
            actions: (
              <Button type="button" onClick={() => setUploading(true)}>
                Upload a document
              </Button>
            ),
          }
        : {})}
      filters={
        <Stack>
          <Inline>
            {choices.map((choice) => (
              <Button
                key={choice || 'all'}
                type="button"
                variant={group === choice ? 'secondary' : 'outline'}
                aria-pressed={group === choice}
                onClick={() => setGroup(choice)}
              >
                {choice ? documentGroupLabels[choice] : 'All'}
              </Button>
            ))}
          </Inline>
          <SavedViews list="documents" />
        </Stack>
      }
    >
      <Stack>
        {added ? (
          <Notice tone="success">{added} is in your documents.</Notice>
        ) : null}
        <DocumentList
          key={`${group}:${search}`}
          group={group}
          search={search}
        />
      </Stack>
      <Drawer
        title="Upload a document"
        description="It is kept with your organization’s documents. You can open it here and choose it wherever a form asks for a document."
        open={uploading}
        onClose={() => setUploading(false)}
      >
        {uploading && organizationId ? (
          <DocumentUploadForm
            organizationId={organizationId}
            relatedId={undefined}
            value=""
            submitLabel="Upload"
            onAdded={(record) => {
              setAdded(record.label);
              void refreshSdkResources('my-documents');
              setUploading(false);
            }}
          />
        ) : null}
      </Drawer>
    </DirectoryPage>
  );
}
