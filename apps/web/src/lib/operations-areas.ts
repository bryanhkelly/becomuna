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
    /** `or` names another destination whose readers may open the page too. */
    page?: { id: string; title: string; href: string; or?: string },
  ][];
}[] = [
  {
    id: 'students',
    title: 'Students',
    links: [
      ['enrollments', 'Inquiries, applications, waitlists and class changes.'],
      ['registrar', 'Report cards, transcripts, credits and graduation.'],
      [
        'registrar',
        'Terms, grading periods and the days school is open.',
        {
          id: 'school-year',
          title: 'School year',
          href: '/registrar/school-year',
        },
      ],
      ['attendance', 'Mark each day and answer absence requests.'],
      ['learning-hours', 'Confirm the time learners spent in class.'],
      ['student-services', 'Support plans, care and safeguarding.'],
      [
        'registrar',
        'Trips, permission forms and who is going.',
        {
          id: 'field-trips',
          title: 'Field trips',
          href: '/field-trips',
          or: 'enrollments',
        },
      ],
    ],
  },
  {
    id: 'communications',
    title: 'Communications',
    links: [
      [
        'organization-announcements',
        'Tell a site, a program, a class or your staff something.',
      ],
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
      ['marketplace', 'Curriculum you buy, and what you sell.'],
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
        const other = destinationDefinitions.find(
          (item) => item.id === page?.or,
        );
        if (
          !destination ||
          !(destination.visible(context) || other?.visible(context))
        )
          return [];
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
