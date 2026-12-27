import {
  destinationDefinitions,
  type NavigationContext,
} from '../navigation-model.js';

export type OperationsLink = {
  id: string;
  title: string;
  detail: string;
  href: string;
};
export type OperationsArea = {
  id: string;
  title: string;
  links: readonly OperationsLink[];
};

const areas: readonly {
  id: string;
  title: string;
  /** Destination id, or an address opened by whoever may open another. */
  links: readonly [
    id: string,
    detail: string,
    page?: { id: string; title: string; href: string },
  ][];
}[] = [
  {
    id: 'students',
    title: 'Students',
    links: [
      ['enrollments', 'Applications, places and waitlists.'],
      ['registrar', 'Academic records, transcripts and the school year.'],
      ['attendance', 'Mark each day and answer absence requests.'],
      ['student-services', 'Support plans, care and safeguarding.'],
      [
        'registrar',
        'Trips, permission forms and who is going.',
        { id: 'field-trips', title: 'Field trips', href: '/field-trips' },
      ],
    ],
  },
  {
    id: 'communications',
    title: 'Communications',
    links: [
      ['organization-alerts', 'Closures and other urgent notices.'],
      ['campaigns', 'News and outreach to people you choose.'],
      ['surveys', 'Ask people questions and read the answers.'],
    ],
  },
  {
    id: 'money',
    title: 'Money',
    links: [
      ['billing', 'Invoices and payments.'],
      ['funding', 'Grants and sponsors.'],
      ['purchasing', 'What you buy and license.'],
    ],
  },
  {
    id: 'organization',
    title: 'Organization',
    links: [
      ['organization-record', 'Sites, operations and details.'],
      ['organization-relationships', 'Partners and networks.'],
      ['organization-settings', 'Contact email and time zone.'],
    ],
  },
];

/**
 * The site leader's jobs in a few groups, holding only what they may open.
 * `needle`, in lower case, keeps the jobs whose words match.
 */
export function operationsAreas(
  context: NavigationContext,
  needle = '',
): readonly OperationsArea[] {
  return areas
    .map((area) => ({
      ...area,
      links: area.links.flatMap(([id, detail, page]) => {
        const destination = destinationDefinitions.find(
          (item) => item.id === id,
        );
        if (!destination?.visible(context)) return [];
        const title = page?.title ?? destination.label;
        return `${area.title} ${title} ${detail}`.toLowerCase().includes(needle)
          ? [
              {
                id: page?.id ?? id,
                title,
                detail,
                href: page?.href ?? destination.href(context),
              },
            ]
          : [];
      }),
    }))
    .filter((area) => area.links.length);
}
