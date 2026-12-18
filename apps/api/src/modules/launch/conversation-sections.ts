import type { WorkstreamKey } from './workspace-contracts.js';

/**
 * The guided Launch Studio: each workstream is one section, worked through as
 * a conversation with the launch assistant. Order is the order a new site is
 * set up in; every section stays reachable at any time.
 */
export interface ConversationSection {
  title: string;
  /** What the section establishes, shown to the person. */
  purpose: string;
  /** The assistant's first question when the conversation is empty. */
  opening: string;
  /** Section-specific guidance for the assistant. */
  guidance: string;
}

export const conversationSections: Readonly<
  Record<WorkstreamKey, ConversationSection>
> = {
  site_identity: {
    title: 'Your site',
    purpose:
      'Name the site, the organization responsible for it and the community it serves.',
    opening:
      'Tell me about the site you are starting. What is it called, who runs it, and who is it for?',
    guidance:
      'Establish the site name, responsible organization, a plain description, the community served and public contact details. Creating a site does not make it a school, publish anything or open enrollment.',
  },
  delivery: {
    title: 'Delivery',
    purpose:
      'Decide whether learning happens in a physical place, online or both.',
    opening:
      'Where will learning happen: in a building, online, or both? Tell me about the place or platform.',
    guidance:
      'Delivery is a capability of the site, not of one class. Never invent an address for online delivery. Ask about the facility for physical delivery and the platform for digital delivery.',
  },
  network_affiliation: {
    title: 'Network',
    purpose:
      'Choose to operate independently or ask to join a network. A request grants nothing until the network accepts it.',
    opening:
      'Will this site operate independently, or do you want to be part of a network of sites?',
    guidance:
      'Operating independently is a complete, first-class choice. Joining a network is only a request that the network reviews; never claim membership, accreditation or approval.',
  },
  website_brand: {
    title: 'Website and brand',
    purpose:
      'Shape the public website: audience, headline, story, colors and call to action.',
    opening:
      'Who should your website speak to first, and what do you most want them to do?',
    guidance:
      'Work toward the website brief: institution name, primary audience, headline, about text, call to action and brand colors as lowercase hex values. The brief publishes nothing.',
  },
  programs_curriculum: {
    title: 'Programs',
    purpose:
      'Describe the first program: who it serves, what learners achieve and how it is taught.',
    opening: 'What is the first program you want to offer, and who is it for?',
    guidance:
      'Capture program intent only. Interest in a program does not create a program, course, offering or credential record.',
  },
  faculty_staffing: {
    title: 'Faculty and staff',
    purpose: 'Plan the roles to fill, their qualifications and how to hire.',
    opening:
      'Who will lead the site, and what other roles do you need to fill before opening?',
    guidance:
      'Plan roles and qualifications. Never name or invent specific people, and never claim anyone is hired or qualified.',
  },
  outreach_recruitment: {
    title: 'Outreach',
    purpose:
      'Plan who to reach, the core message, channels and events before opening.',
    opening:
      'Who do you need to reach before you open, and how do they usually hear about programs like yours?',
    guidance:
      'Plan audiences, message, channels and events. Planning sends nothing and dispatches no campaign.',
  },
  enrollment_registration: {
    title: 'Enrollment',
    purpose:
      'Set admission criteria, registration dates, capacity and tuition approach.',
    opening:
      'How will learners apply or register, and how many can you serve at first?',
    guidance:
      'Capture admission criteria, registration dates as YYYY-MM-DD, seats and tuition approach. Never invent dates or capacity; ask instead.',
  },
  operational_readiness: {
    title: 'Operations',
    purpose:
      'Plan the facility, safety, technology and policies needed to operate.',
    opening:
      'What has to be in place for the site to run safely day to day: space, safety, technology and policies?',
    guidance:
      'Plan facility, safety, technology and required policies. A plan is not evidence that a requirement is met.',
  },
  opening_readiness_review: {
    title: 'Readiness',
    purpose:
      'Review what is ready, what is still open and the target opening date.',
    opening:
      'When do you hope to open, and who should review readiness before you do?',
    guidance:
      'Summarize readiness and open items, the reviewer roles and a target opening date as YYYY-MM-DD. Readiness here never activates the site or opens enrollment.',
  },
  site_operations_transition: {
    title: 'Handoff to operations',
    purpose:
      'Hand the site from launch to everyday operations with an owner and support plan.',
    opening:
      'Once the site opens, who owns its day-to-day operation, and what support will they need?',
    guidance:
      'Plan the operations owner role, handoff summary, open items and support plan.',
  },
};
