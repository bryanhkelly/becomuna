import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  assertGuardianAuthorityScope,
  collectionSchemaOf,
  errorSchema,
  guardianAuthorityScopeSchema,
  recordSchemaOf,
  selectedOrganization,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import { createPeopleService } from './service.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

const tags = ['People'];
const security = [{ bearerAuth: [] }];
const text = { type: 'string' } as const;
const nullableText = { type: 'string', nullable: true } as const;
const childName = {
  type: 'string',
  minLength: 1,
  maxLength: 80,
  pattern: '^\\S(.*\\S)?$',
} as const;
const relationshipSchema = {
  type: 'string',
  enum: ['parent', 'legal_guardian', 'foster_parent', 'grandparent', 'other'],
} as const;
const nullableUuid = { ...uuidSchema, nullable: true } as const;
const errors = {
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
  500: errorSchema,
  503: errorSchema,
} as const;

const sharedContacts = {
  ...recordSchemaOf({
    sharedBy: {
      type: 'string',
      enum: ['self', 'guardian'],
      description:
        'self when the learner shared their own details; guardian when a guardian shared theirs for a learner under 18.',
    },
    name: { ...text, description: 'The name of the person who shared.' },
    contacts: {
      type: 'array',
      items: recordSchemaOf({
        kind: { type: 'string', enum: ['email', 'phone'] },
        value: text,
      }),
    },
  }),
  nullable: true,
} as const;

const myPeopleSchema = recordSchemaOf({
  circles: {
    type: 'array',
    items: recordSchemaOf({
      kind: {
        type: 'string',
        enum: ['class', 'study_group', 'teaching', 'dependent', 'organization'],
        description:
          'class: a class the reader learns in. study_group: one of their active study groups. teaching: a class they teach. dependent: one of their children. organization: the staff of an organization they are on the staff of.',
      },
      id: {
        ...uuidSchema,
        description:
          'The class, the study group, the child or the organization the circle is about.',
      },
      label: text,
      people: {
        type: 'array',
        items: recordSchemaOf({
          personId: uuidSchema,
          givenName: text,
          familyName: text,
          preferredName: nullableText,
          relationship: {
            ...text,
            description:
              "The person's class or organization staff role (such as teacher or site_leader), classmate, study_group_member, learner or guardian.",
          },
          context: {
            ...nullableText,
            description:
              "The class a child's staff member teaches, the child a guardian is connected through, or the class of a study group.",
          },
          messageClassId: {
            ...nullableUuid,
            description:
              'A class whose correspondence lets the reader message this person; null when none does.',
          },
          shared: sharedContacts,
        }),
      },
    }),
  },
  truncated: { type: 'boolean' },
});

const recordSearchSchema = recordSchemaOf({
  items: {
    type: 'array',
    items: recordSchemaOf({
      kind: {
        type: 'string',
        enum: [
          'child',
          'person',
          'contact',
          'class',
          'assignment',
          'class_assignment',
          'program',
          'site',
          'application',
          'my_application',
          'event',
          'personal_event',
          'conversation',
          'credential',
          'child_credential',
          'purchase',
          'invoice',
        ],
        description:
          "child: one of the reader's children. person: someone in the organization's People. contact: someone on the reader's own People page. assignment: work given to the reader. class_assignment: work of a class the reader teaches. application: one the reader reviews. my_application: the reader's own or a child's. event: one the organization runs. personal_event: one on the reader's calendar. purchase: an invoice the reader pays. invoice: one of the organization's.",
      },
      id: uuidSchema,
      organizationId: nullableUuid,
      title: text,
      detail: nullableText,
      classId: {
        ...nullableUuid,
        description: "An assignment's class, for the address of its page.",
      },
      deploymentId: {
        ...nullableUuid,
        description: 'What an application is for.',
      },
      personId: {
        ...nullableUuid,
        description: 'Whose application or certificate it is.',
      },
    }),
  },
});

const contactSharingSchema = recordSchemaOf({
  items: {
    type: 'array',
    items: recordSchemaOf({
      classId: uuidSchema,
      classTitle: text,
      personId: uuidSchema,
      givenName: text,
      familyName: text,
      preferredName: nullableText,
      isSelf: { type: 'boolean' },
      canDecide: {
        type: 'boolean',
        description:
          'True for an adult learner deciding for themselves and for a guardian of a learner under 18.',
      },
      shared: { type: 'boolean' },
      sharedBy: nullableText,
      decidedAt: { type: 'string', format: 'date-time', nullable: true },
    }),
  },
});

const sharingState = recordSchemaOf({
  classId: uuidSchema,
  personId: uuidSchema,
  shared: { type: 'boolean' },
});

const sharingParams = {
  type: 'object',
  additionalProperties: false,
  required: ['classId', 'personId'],
  properties: { classId: uuidSchema, personId: uuidSchema },
} as const;

const destinationsSchema = recordSchemaOf({
  organizations: {
    type: 'array',
    description:
      'The organizations whose people the reader may read, the platform organization last.',
    items: recordSchemaOf({
      organizationId: uuidSchema,
      name: text,
      platform: {
        type: 'boolean',
        description: 'True for the platform organization, Becomuna itself.',
      },
      canInvite: {
        type: 'boolean',
        description: 'True when the reader may invite people into it.',
      },
    }),
  },
  platformAccounts: {
    type: 'boolean',
    description:
      'True when the reader may search every account on the platform.',
  },
});

const platformAccountsSchema = recordSchemaOf({
  items: {
    type: 'array',
    items: recordSchemaOf({
      personId: uuidSchema,
      givenName: text,
      familyName: text,
      preferredName: nullableText,
      email: nullableText,
      accountStatus: {
        type: 'string',
        enum: ['pending', 'active', 'disabled'],
      },
      organizations: {
        type: 'array',
        items: recordSchemaOf({ organizationId: uuidSchema, name: text }),
      },
    }),
  },
});

const platformAccountsQuery = {
  type: 'object',
  additionalProperties: false,
  required: ['query'],
  properties: {
    query: { type: 'string', minLength: 2, maxLength: 120 },
    limit: { type: 'integer', minimum: 1, maximum: 50 },
  },
} as const;

const contactSchema = recordSchemaOf({
  contactId: uuidSchema,
  name: text,
  email: nullableText,
  phone: nullableText,
  organization: {
    ...nullableText,
    description: 'Where the contact works or belongs, as the owner wrote it.',
  },
  notes: nullableText,
  updatedAt: { type: 'string', format: 'date-time' },
});

const contactsSchema = recordSchemaOf({
  items: { type: 'array', items: contactSchema },
});

const contactBody = {
  type: 'object',
  additionalProperties: false,
  required: ['name'],
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 120 },
    email: { type: 'string', maxLength: 254, nullable: true },
    phone: { type: 'string', maxLength: 40, nullable: true },
    organization: { type: 'string', maxLength: 200, nullable: true },
    notes: { type: 'string', maxLength: 2000, nullable: true },
  },
} as const;

const contactParams = {
  type: 'object',
  additionalProperties: false,
  required: ['contactId'],
  properties: { contactId: uuidSchema },
} as const;

export function registerPeopleRoutes(
  server: FastifyInstance,
  database: Database,
) {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createPeopleService(database);
  const credential = (request: FastifyRequest) =>
    bearerCredential(request.headers.authorization);

  app.get(
    '/api/v1/me/people',
    {
      schema: {
        operationId: 'listMyPeople',
        tags,
        security,
        description:
          "The reader's circles: the staff, classmates and study group members of the classes they learn in, the learners, co-teachers and guardians of the classes they teach, each child's class staff and other guardians, and, for staff, the names and roles of the other staff of their organizations. Contact details appear only where a learner shared them with the class.",
        response: { 200: myPeopleSchema, ...errors },
      },
    },
    (request) => service.myPeople(credential(request)),
  );

  app.get(
    '/api/v1/me/people/destinations',
    {
      schema: {
        operationId: 'listMyPeopleDestinations',
        tags,
        security,
        description:
          "Where the reader's People come from beyond their own circles: each organization whose people they may read, whether they may invite into it, and whether they may search platform accounts.",
        response: { 200: destinationsSchema, ...errors },
      },
    },
    (request) => service.myPeopleDestinations(credential(request)),
  );

  app.get(
    '/api/v1/platform/accounts',
    {
      schema: {
        operationId: 'findPlatformAccounts',
        tags,
        security,
        description:
          'Finds accounts anywhere on the platform by name or email, for account administrators. It needs at least two characters, returns at most 50 people and never lists everyone. Every search is recorded in the audit history.',
        querystring: platformAccountsQuery,
        response: { 200: platformAccountsSchema, ...errors },
      },
    },
    (request) =>
      service.findPlatformAccounts(
        credential(request),
        request.query.query,
        request.query.limit,
      ),
  );

  app.get(
    '/api/v1/me/record-search',
    {
      schema: {
        operationId: 'searchMyRecords',
        tags,
        security,
        description:
          'Records whose name matches and whose page the reader may open: their children, people, classes, assignments, applications, calendar entries, conversations, certificates and purchases, and, for the organization they are working in, its people, classes, programs, sites, applications, events and invoices. Conversations match by subject and people, never by what was written. Every word must begin a word of the name. At most five of each kind, best match first. What was typed is not stored.',
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['query'],
          properties: {
            query: { type: 'string', minLength: 2, maxLength: 80 },
            organizationId: uuidSchema,
          },
        } as const,
        response: { 200: recordSearchSchema, 400: errorSchema, ...errors },
      },
    },
    (request) =>
      service.searchMyRecords(
        credential(request),
        request.query.query,
        request.query.organizationId,
      ),
  );

  app.get(
    '/api/v1/me/contacts',
    {
      schema: {
        operationId: 'listMyContacts',
        tags,
        security,
        description:
          'The contacts the reader keeps for themselves, by name. They are private to the reader and appear in no directory.',
        response: { 200: contactsSchema, ...errors },
      },
    },
    (request) => service.myContacts(credential(request)),
  );

  app.put(
    '/api/v1/me/contacts/:contactId',
    {
      schema: {
        operationId: 'saveMyContact',
        tags,
        security,
        description:
          "Adds a contact with a new id the caller chooses, or changes one of the reader's contacts. Blank values are saved as absent. A person keeps at most 1000 contacts.",
        params: contactParams,
        body: contactBody,
        response: { 200: contactSchema, ...errors },
      },
    },
    (request) =>
      service.saveMyContact(
        credential(request),
        request.params.contactId,
        request.body,
      ),
  );

  app.delete(
    '/api/v1/me/contacts/:contactId',
    {
      schema: {
        operationId: 'deleteMyContact',
        tags,
        security,
        description:
          "Deletes one of the reader's contacts. Deleting one that is already gone changes nothing.",
        params: contactParams,
        response: {
          200: recordSchemaOf({
            contactId: uuidSchema,
            deleted: { type: 'boolean' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.deleteMyContact(credential(request), request.params.contactId),
  );

  app.get(
    '/api/v1/me/contact-sharing',
    {
      schema: {
        operationId: 'listMyContactSharing',
        tags,
        security,
        description:
          'The contact sharing choices the reader makes: one per class they learn in and per class each of their children learns in.',
        response: { 200: contactSharingSchema, ...errors },
      },
    },
    (request) => service.myContactSharing(credential(request)),
  );

  app.put(
    '/api/v1/me/contact-sharing/:classId/:personId',
    {
      schema: {
        operationId: 'shareMyContactDetails',
        tags,
        security,
        description:
          "Shares contact details with the class's other learners. An adult learner shares their own email and phone; a guardian of a learner under 18 shares the guardian's. Repeating it changes nothing.",
        params: sharingParams,
        response: { 200: sharingState, ...errors },
      },
    },
    (request) =>
      service.setContactSharing(
        credential(request),
        request.params.classId,
        request.params.personId,
        true,
      ),
  );

  app.delete(
    '/api/v1/me/contact-sharing/:classId/:personId',
    {
      schema: {
        operationId: 'withdrawMyContactDetails',
        tags,
        security,
        description:
          'Stops sharing contact details with the class. The learner can always withdraw. Repeating it changes nothing.',
        params: sharingParams,
        response: { 200: sharingState, ...errors },
      },
    },
    (request) =>
      service.setContactSharing(
        credential(request),
        request.params.classId,
        request.params.personId,
        false,
      ),
  );

  app.get(
    '/api/v1/classes/:classId/my-birth-date-requirement',
    {
      schema: {
        operationId: 'getMyBirthDateRequirement',
        tags,
        security,
        description:
          'Whether joining the class needs the signed-in person to give their birth date first, because its program checks ages and none is known.',
        params: recordSchemaOf({ classId: uuidSchema }),
        response: {
          200: recordSchemaOf({ required: { type: 'boolean' } }),
          ...errors,
        },
      },
    },
    (request) =>
      service.birthDateRequired(credential(request), request.params.classId),
  );
  app.put(
    '/api/v1/me/birth-date',
    {
      schema: {
        operationId: 'setMyBirthDate',
        tags,
        security,
        description:
          'An adult gives their own birth date. A school receives it when they apply or register there. It can be corrected until a school holds it. Repeating it changes nothing.',
        body: recordSchemaOf({
          birthDate: { type: 'string', format: 'date' },
        }),
        response: {
          200: recordSchemaOf({
            birthDate: { type: 'string', format: 'date' },
          }),
          400: errorSchema,
          ...errors,
        },
      },
    },
    (request) =>
      service.setMyBirthDate(credential(request), request.body.birthDate),
  );

  const childSchema = recordSchemaOf({
    declarationId: uuidSchema,
    personId: uuidSchema,
    authorityId: uuidSchema,
  });
  app.put(
    '/api/v1/me/children/:declarationId',
    {
      schema: {
        operationId: 'addMyChild',
        tags,
        security,
        description:
          'Adds a child under 18 who has no account, with a new id the caller chooses. It always creates a new person and never links one a school already recorded. The guardian can apply and register for the child at once; anything else waits until a school confirms the relationship. Repeating it returns the same child.',
        params: recordSchemaOf({ declarationId: uuidSchema }),
        body: recordSchemaOf({
          givenName: childName,
          familyName: childName,
          birthDate: { type: 'string', format: 'date' },
          relationship: relationshipSchema,
        }),
        response: { 200: childSchema, 400: errorSchema, ...errors },
      },
    },
    (request) =>
      service.addMyChild(
        credential(request),
        request.params.declarationId,
        request.body,
      ),
  );

  app.get(
    '/api/v1/organizations/:organizationId/guardian-declarations',
    {
      schema: {
        operationId: 'listGuardianDeclarations',
        tags,
        security,
        description:
          'Guardians who added a child themselves and whose relationship the school has not confirmed, for children who applied or are enrolled where the reader decides on enrollment.',
        params: recordSchemaOf({ organizationId: uuidSchema }),
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            limit: { type: 'integer', minimum: 1, maximum: 99 },
            cursor: { type: 'string', minLength: 1, maxLength: 200 },
          },
        },
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              declarationId: uuidSchema,
              declaredAt: { type: 'string', format: 'date-time' },
              relationship: relationshipSchema,
              guardianId: uuidSchema,
              guardianGivenName: text,
              guardianFamilyName: text,
              guardianEmail: nullableText,
              learnerId: uuidSchema,
              learnerGivenName: text,
              learnerFamilyName: text,
              birthDate: { type: 'string', format: 'date' },
              canGrantAll: {
                type: 'boolean',
                description:
                  'Whether the reader may also grant health, custody and learning support.',
              },
              authorityId: {
                ...uuidSchema,
                description:
                  "The guardian's current authority, to end instead of confirming when they are not the learner's guardian.",
              },
            }),
          ),
          400: errorSchema,
          ...errors,
        },
      },
    },
    (request) =>
      service.guardianDeclarations(
        credential(request),
        request.params.organizationId,
        selectedOrganization(request),
        request.query,
      ),
  );

  app.post(
    '/api/v1/organizations/:organizationId/guardian-declarations/:declarationId/confirmation',
    {
      preValidation: (request, _reply, done) => {
        assertGuardianAuthorityScope(request.body?.scope);
        done();
      },
      schema: {
        operationId: 'confirmGuardianDeclaration',
        tags,
        security,
        description:
          'Confirms that a guardian who added a child themselves has the relationship they stated, and sets what it covers. It always covers enrollment and replaces the self-declared authority. Repeating it with the same authority id returns the same confirmation.',
        params: recordSchemaOf({
          organizationId: uuidSchema,
          declarationId: uuidSchema,
        }),
        body: recordSchemaOf({
          authorityId: uuidSchema,
          scope: guardianAuthorityScopeSchema,
        }),
        response: {
          200: recordSchemaOf({
            declarationId: uuidSchema,
            authorityId: uuidSchema,
            scope: guardianAuthorityScopeSchema,
            confirmedAt: { type: 'string', format: 'date-time' },
          }),
          400: errorSchema,
          ...errors,
        },
      },
    },
    (request) =>
      service.confirmGuardian(
        credential(request),
        request.params.organizationId,
        selectedOrganization(request),
        request.params.declarationId,
        request.body,
      ),
  );
}
