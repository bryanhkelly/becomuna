import {
  Grid,
  Inline,
  PersonMark,
  Stack,
  Surface,
  Typography,
  WorkspacePanel,
} from '@becomuna/brentwood';
import {
  featuredRoleLabel,
  type FeaturedPerson,
} from '../lib/featured-people.js';

/**
 * Shared composition for approved faculty, instructors and contributors.
 * The caller must provide a consent-filtered projection from the canonical API.
 * Portraits are deliberately omitted until the media release contract is active.
 */
export function FeaturedPeople({
  people,
  heading = 'Featured faculty and contributors',
}: {
  people: readonly FeaturedPerson[];
  heading?: string;
}) {
  if (!people.length) return null;
  return (
    <WorkspacePanel title={heading}>
      <Grid columns={3} role="list" aria-label={heading}>
        {people.map((person, index) => (
          <Surface
            key={`${person.displayName}:${person.role}:${index}`}
            tone="panel"
            padding="standard"
            role="listitem"
          >
            <Stack gap="standard">
              <Inline align="start" wrap={false}>
                <PersonMark name={person.displayName} />
                <Stack gap="compact">
                  <Typography as="h3" variant="subheading">
                    {person.displayName}
                  </Typography>
                  <Typography as="p">{person.title}</Typography>
                  <Typography as="p" variant="caption" tone="muted">
                    {featuredRoleLabel(person.role)}
                  </Typography>
                </Stack>
              </Inline>
              {person.biography ? (
                <Typography as="p" variant="reading">
                  {person.biography}
                </Typography>
              ) : null}
              {person.expertise.length ? (
                <Stack gap="compact">
                  <Typography as="h4" variant="caption">
                    Areas of expertise
                  </Typography>
                  <ul>
                    {person.expertise.map((topic, topicIndex) => (
                      <li key={`${topic}:${topicIndex}`}>
                        <Typography as="span">{topic}</Typography>
                      </li>
                    ))}
                  </ul>
                </Stack>
              ) : null}
            </Stack>
          </Surface>
        ))}
      </Grid>
    </WorkspacePanel>
  );
}
