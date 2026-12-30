import type { DocumentSection } from '@becomuna/brentwood/pages';

export type PublicDocumentKind = 'privacy' | 'terms' | 'help';

export interface PublicDocument {
  readonly path: string;
  readonly label: string;
  readonly title: string;
  readonly subtitle: string;
  readonly updated: string;
  readonly sections: readonly DocumentSection[];
}

/**
 * Boilerplate public documents linked from the sign-in page. The owner
 * replaces this text with reviewed policy before a public launch; change
 * `updated` whenever the text changes.
 */
export const publicDocuments: Record<PublicDocumentKind, PublicDocument> = {
  privacy: {
    path: '/privacy',
    label: 'Privacy',
    title: 'Privacy notice',
    subtitle:
      'What personal information Becomuna collects, how it is used and the choices you have.',
    updated: 'December 30, 2026',
    sections: [
      {
        id: 'scope',
        heading: 'Who this notice covers',
        paragraphs: [
          'This notice applies to everyone who uses Becomuna: people who create a site, staff and volunteers an organization invites, learners and their families.',
          'Each organization that runs a site on Becomuna decides what information it records about its own learners, staff and families. For those records the organization is responsible, and Becomuna processes the information on its behalf.',
        ],
      },
      {
        id: 'collect',
        heading: 'Information we collect',
        items: [
          'Account details: your name, email address and a protected form of your password. We never store your password itself.',
          'Sites and organizations you create: their names, how learning happens and their time zone.',
          'Records an organization keeps: enrollment, attendance, schedules, messages and learning progress that its staff enter or that you submit.',
          'Security information: when and from which device you sign in, so we can protect your account and show you where you are signed in.',
          'Activity in your own workspace, such as pages you visited, which you can review in your account.',
        ],
      },
      {
        id: 'use',
        heading: 'How we use it',
        items: [
          'To run the service: sign you in, show you the sites and classes you belong to, and keep records your organization asks us to keep.',
          'To send email you need: sign-in codes, password resets, invitations, and notices you choose to receive.',
          'To keep accounts and records secure, prevent abuse and meet legal obligations.',
        ],
        paragraphs: [
          'We do not sell personal information and do not use it for advertising.',
        ],
      },
      {
        id: 'share',
        heading: 'When information is shared',
        paragraphs: [
          'Information is visible to the people your organization authorizes, according to their role. We use service providers to host the service and to deliver email; they may use the information only to provide that service to us.',
          'An organization sees your birth date when you apply or register for one of its programs, not before.',
          'We disclose information when the law requires it, or to protect the safety of a person.',
        ],
      },
      {
        id: 'children',
        heading: 'Learners under 18',
        paragraphs: [
          'A child under 13 cannot open an account alone. We ask for a birth date, a first name and a parent’s or guardian’s email, use them only to ask that adult, and delete them if the adult declines. An unanswered request ends after two weeks. The adult chooses the child’s username and password and can turn the sign-in off.',
          'Someone aged 13 to 17 can have their own account. They name a parent or guardian, who approves each program before they join it themselves.',
          'Organizations may record information about minors in their care. A parent or guardian can ask the organization to review, correct or remove that information. A person must be an adult to create a site.',
        ],
      },
      {
        id: 'retention',
        heading: 'How long we keep it',
        paragraphs: [
          'We keep account information while your account is active. Organizations decide how long they keep the records they hold, within limits set by law. Sign-in codes expire within minutes and are kept only as long as needed to prevent misuse.',
        ],
      },
      {
        id: 'choices',
        heading: 'Your choices',
        items: [
          'Review and update your profile and notification settings in your account.',
          'See and sign out the devices where you are signed in.',
          'Ask the organization that holds your records to access, correct or delete them.',
        ],
      },
      {
        id: 'changes',
        heading: 'Changes to this notice',
        paragraphs: [
          'When we change this notice we update the date above. If a change is significant we will tell you before it takes effect.',
        ],
      },
      {
        id: 'contact',
        heading: 'Contact',
        paragraphs: [
          'Questions about records an organization keeps go to that organization’s administrator. Questions about this notice or your account can be raised through the help page.',
        ],
      },
    ],
  },
  terms: {
    path: '/terms',
    label: 'Terms',
    title: 'Terms of use',
    subtitle: 'The rules for using Becomuna.',
    updated: 'December 30, 2026',
    sections: [
      {
        id: 'agreement',
        heading: 'Agreeing to these terms',
        paragraphs: [
          'By creating an account or using Becomuna you agree to these terms and to the privacy notice. If you use Becomuna for an organization, you confirm that you may act for it.',
        ],
      },
      {
        id: 'accounts',
        heading: 'Your account',
        items: [
          'Give accurate information and keep your email address current.',
          'Keep your password and sign-in codes private. You are responsible for what happens under your account.',
          'You must be an adult to create a site. A parent or guardian opens the account of a child under 13. Someone aged 13 to 17 names a parent or guardian, who approves each program they join themselves.',
        ],
      },
      {
        id: 'sites',
        heading: 'Sites and organizations',
        paragraphs: [
          'When you create a site, you become the administrator of a new organization that holds it. You decide who to invite and what roles they have, and you are responsible for the records your organization keeps and for having the right to keep them.',
        ],
      },
      {
        id: 'acceptable-use',
        heading: 'Acceptable use',
        paragraphs: ['Do not use Becomuna to:'],
        items: [
          'break the law or infringe anyone’s rights;',
          'harass, harm or endanger anyone, especially a minor;',
          'post content you do not have the right to share;',
          'try to reach accounts or records you are not authorized to see;',
          'disrupt or overload the service, or get around its limits.',
        ],
      },
      {
        id: 'content',
        heading: 'Your content',
        paragraphs: [
          'You and your organization keep ownership of the content you add. You give us permission to store, display and process it only to provide the service.',
        ],
      },
      {
        id: 'suspension',
        heading: 'Suspension and ending use',
        paragraphs: [
          'We may suspend or close an account or site that breaks these terms or puts others at risk. You can stop using Becomuna at any time; an organization’s administrator controls what happens to its records.',
        ],
      },
      {
        id: 'disclaimer',
        heading: 'Service availability and liability',
        paragraphs: [
          'We work to keep Becomuna available and secure, but provide it as it is, without guarantees that it will always be uninterrupted or error free. To the extent the law allows, we are not liable for indirect or consequential losses.',
        ],
      },
      {
        id: 'changes',
        heading: 'Changes to these terms',
        paragraphs: [
          'We may update these terms. We change the date above when we do and tell you about significant changes before they take effect. Continuing to use Becomuna means you accept the updated terms.',
        ],
      },
    ],
  },
  help: {
    path: '/help',
    label: 'Help',
    title: 'Help with your account',
    subtitle: 'Signing in, codes, passwords, invitations and new sites.',
    updated: 'December 18, 2026',
    sections: [
      {
        id: 'sign-in',
        heading: 'Signing in',
        paragraphs: [
          'Enter the email address and password for your account. If you would rather not use a password, choose Email me a code instead and enter the code we send.',
        ],
      },
      {
        id: 'codes',
        heading: 'Email codes',
        paragraphs: [
          'A code works once and expires after a few minutes. If it has not arrived:',
        ],
        items: [
          'check your spam or junk folder;',
          'make sure you entered the address your account uses;',
          'wait a minute, then choose Send a new code.',
        ],
      },
      {
        id: 'password',
        heading: 'Forgotten password',
        paragraphs: [
          'Choose Forgot password? on the sign-in page. We email you a code; enter it with a new password to sign in.',
        ],
      },
      {
        id: 'invitation',
        heading: 'Invitations',
        paragraphs: [
          'If an organization invited you, choose Accept an invitation on the sign-in page and enter your email, the invitation code and the password you want to use. Ask the person who invited you for a new code if yours has expired.',
        ],
      },
      {
        id: 'new-site',
        heading: 'Creating a site',
        paragraphs: [
          'Choose Create a site. Enter the site’s name, how learning happens and your name and email. We email a code to confirm your address, then you choose a password and Launch Studio opens for your new site. You will administer a new organization that holds it.',
        ],
      },
      {
        id: 'more-help',
        heading: 'Getting more help',
        paragraphs: [
          'For questions about a class, schedule or record, contact the administrator of your organization or site. They can also restore access when you no longer use the email address on your account.',
        ],
      },
    ],
  },
};

/** Footer links for public and account pages, in reading order. */
export const publicDocumentLinks = (['privacy', 'terms', 'help'] as const).map(
  (kind) => ({
    label: publicDocuments[kind].label,
    href: publicDocuments[kind].path,
  }),
);
