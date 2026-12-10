// Manually authored demonstration content; no real schedules, staff or asset grants.
export const shcuWebsite = {
  schemaVersion: 'website-1.0',
  sourceReferences: ['fixture:owner-brief-shcu'],
  openQuestions: ['Confirm launch date and instructors'],
  creativeDirection: 'University editorial, purple and gold',
  specification: {
    template: 'adult-learning',
    name: 'South Hayward Community University',
    audience: 'South Hayward adult learners',
    headline: 'Learn, grow and serve together',
    about:
      'A proposed community learning experience for adults in South Hayward.',
    brand: {
      primaryColor: '#31065C',
      secondaryColor: '#F6C444',
      font: 'editorial',
    },
    programs: [
      {
        slug: 'digital-skills',
        title: 'AI and Digital Skills',
        description: 'Explore practical digital tools through guided learning.',
        audience: 'Adults building digital confidence',
        impact: 'Practice skills for everyday life.',
        icon: 'computer',
      },
      {
        slug: 'black-church',
        title: 'Black Church Studies',
        description: 'Explore the history and role of the Black church.',
        audience: 'Community and ministry learners',
        impact: 'Deepen understanding of community heritage.',
        icon: 'book',
      },
    ],
    media: [],
    community: ['Community-centered learning'],
  },
};

export const contrastingWebsite = {
  schemaVersion: 'website-1.0',
  sourceReferences: ['fixture:synthetic-harbor'],
  openQuestions: ['Confirm venue'],
  creativeDirection: 'Contemporary, practical, coastal',
  specification: {
    template: 'adult-learning',
    name: 'Harbor Skills Institute',
    audience: 'Fictional coastal community career changers',
    headline: 'Build skills for your next chapter',
    about:
      'A fictional institution for testing career-oriented adult learning.',
    brand: {
      primaryColor: '#004B50',
      secondaryColor: '#F8D6BA',
      font: 'humanist',
    },
    programs: [
      {
        slug: 'career-planning',
        title: 'Career Planning',
        description: 'Explore career options and transferable skills.',
        audience: 'Adults considering a career transition',
        impact: 'Develop a practical learning plan.',
        icon: 'briefcase',
      },
    ],
    media: [],
  },
};
