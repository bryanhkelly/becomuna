export interface ApiErrorDetails {
  fields?: Record<string, string[]>;
}

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details: ApiErrorDetails | undefined;
  readonly headers: Readonly<Record<string, string>> | undefined;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: ApiErrorDetails,
    headers?: Readonly<Record<string, string>>,
  ) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.headers = headers;
  }
}

/** Response header naming why a presented session credential stopped resolving. */
export const sessionStateHeader = 'x-becomuna-session-state';

export type SessionEndState = 'revoked' | 'expired' | 'idle' | 'ended';

/** Map a `becomuna_auth.session_status` denial code to the public end state. */
export function sessionEndState(code: string): SessionEndState {
  switch (code) {
    case 'session_revoked':
      return 'revoked';
    case 'session_expired':
      return 'expired';
    case 'session_idle':
      return 'idle';
    default:
      return 'ended';
  }
}

interface PgLike {
  code?: string;
  message?: string;
}

function pgLike(error: unknown): PgLike | undefined {
  if (!error || typeof error !== 'object') {
    return undefined;
  }
  const record = error as Record<string, unknown>;
  return {
    ...(typeof record['code'] === 'string' ? { code: record['code'] } : {}),
    ...(typeof record['message'] === 'string'
      ? { message: record['message'] }
      : {}),
  };
}

/**
 * The client-safe error for a failure inside a database transaction. A
 * server fault keeps the original as its cause, so the error handler can log
 * what happened while the client sees only the generic message.
 */
export function translateDatabaseError(error: unknown): ApiError {
  const translated = translateKnownDatabaseError(error);
  if (translated.statusCode >= 500 && translated.cause === undefined) {
    translated.cause = error;
  }
  return translated;
}

/** Refusals an organizer can act on when inviting by email address. */
const curriculumImportRefusals: [string, string][] = [
  [
    'a course of this import was published',
    'A course from this plan was published, so the import can no longer be discarded.',
  ],
  [
    'a draft of this import is used elsewhere',
    'Something else uses a draft from this plan, so the import cannot be discarded.',
  ],
  [
    'the first import of a package is revision 1',
    'No plan with this package key is imported yet, so its revision must be 1.',
  ],
  [
    'the revision before is still a draft',
    'The revision before this one is still a draft. Discard that import and correct it instead.',
  ],
  [
    'a later revision of this course is imported',
    'A later revision of this course is imported. Publish that one instead.',
  ],
  [
    'this course comes from an imported plan',
    'This course was imported from a plan. Import the next revision of its plan to make a new version.',
  ],
  [
    'this course already has a draft',
    'This course already has a draft. Finish that one first.',
  ],
  [
    'this course has a later version',
    'This course has a later version. Start the new one from that.',
  ],
  [
    'this course has no code',
    'This course has no course code, so it cannot get a new version.',
  ],
  [
    'this class has started its curriculum',
    'This class has already started its curriculum, so it keeps the version it uses.',
  ],
];
const gradedWorkRefusals: [string, string][] = [
  [
    'the rubric sets the points of this work',
    'This work is scored on a rubric. Remove the rubric before you change the points.',
  ],
  [
    'a recorded score is above these points',
    'A learner already has a higher score than these points. Correct that score first.',
  ],
  [
    'choose a due date that has not passed',
    'Choose a due date that is still ahead, or leave it as it was.',
  ],
  [
    'choose the date this learner may submit by',
    'This work is past its due date. Choose when this learner may submit by.',
  ],
  [
    'too many saved comments',
    'You can keep 100 saved comments. Remove one first.',
  ],
];

const guestRefusals: readonly (readonly [string, string])[] = [
  [
    'inquiry is incomplete',
    'Enter your name and a complete email address, and write a question or ask to be emailed.',
  ],
  ['too many inquiries', 'Too many messages arrived at once. Try again later.'],
  ['event sign-up limit reached', 'This event is full.'],
  ['the day to follow up has passed', 'Choose today or a later day.'],
  ['guest email address is not valid', 'Enter a complete email address.'],
  [
    'guest email address is the organizer',
    'That is your own email address. You are already on this event.',
  ],
  [
    'outside guests need an adult organizer',
    'Learners under 18 cannot invite people outside Becomuna. Ask a guardian or teacher.',
  ],
  ['calendar guest limit reached', 'This event has reached its guest limit.'],
  [
    'calendar guest daily limit reached',
    'You have invited the most guests allowed in one day. Try again tomorrow.',
  ],
];

/** Why class completion could not be recorded or undone. */
const familySaleRefusals: readonly (readonly [string, string])[] = [
  ['material already owned', 'They already have this material.'],
  ['a guardian must buy this', 'A parent or guardian needs to buy this.'],
  [
    'verified tutor required',
    'The tutor needs a verified qualification, and a verified clearance to teach someone under 18.',
  ],
  [
    'every tutoring session is planned',
    'Every session that was bought already has a time.',
  ],
  ['tutor is busy', 'The tutor is busy at that time.'],
  ['learner is busy', 'The learner is busy at that time.'],
  ['tutoring session was held', 'This session was already held.'],
  [
    'tutoring session has not happened',
    'This session has not happened yet, or was cancelled.',
  ],
];

/** What staff can act on when a program, admission or lesson change is refused. */
const officialRecordRefusals = [
  ['official records are off', 'Turn on official records first.'],
  [
    'institutional student record is invalid',
    'Official student records need a student number, and a program that is set up as a school.',
  ],
  [
    'institutional student admission or enrollment required',
    'Turn on official records, and admit or enroll this person in the program first.',
  ],
  [
    'official records are in use',
    'Official records already exist here, so this stays on.',
  ],
  [
    'graduation requirement is repeated',
    'Use each name once, and count each subject once.',
  ],
  [
    'graduation requirements are incomplete',
    'This student has not met every published requirement.',
  ],
  [
    'requirement is not open for this student',
    'This requirement is already met or has changed. Refresh and try again.',
  ],
  [
    'grade points are incomplete',
    'List each grade with its points, and a minimum average no higher than the best grade.',
  ],
  ['grade is repeated', 'List each grade once.'],
  ['class credits are invalid', 'Use between 0 and 100 credits.'],
  [
    'grade average is incomplete',
    'Set credits for each class, and points for each grade, before issuing a transcript.',
  ],
  ['academic term unavailable', 'Choose a term from this program.'],
  [
    'standing needs a reason',
    'Say why, unless the student is in good standing.',
  ],
  [
    'standing has changed',
    'This term already has a standing. Refresh and correct that one.',
  ],
] as const;

/** What the front desk can act on when a sign-in, sign-out or call is refused. */
const schoolOfficeRefusals: readonly (readonly [string, string])[] = [
  [
    'office release is not authorized',
    'Do not release this student to this person. Check who may collect them, or ask the safeguarding team.',
  ],
  [
    'office release needs an authorized collector',
    'Choose who is collecting this student. Only people their guardian named can.',
  ],
  ['office student already signed in', 'This student is already signed in.'],
  ['office student already signed out', 'This student is already signed out.'],
  [
    'office entry is before the last one',
    'Enter a time after the last sign-in or sign-out.',
  ],
  [
    'office entry is not the last one',
    'Remove the later sign-in or sign-out first.',
  ],
  ['office entry already removed', 'This was already removed.'],
  [
    'office entry time is out of range',
    'Enter a time from the last 7 days that has already passed.',
  ],
  [
    'office student is not enrolled',
    'This student is no longer enrolled in this program.',
  ],
  [
    'attendance code is not available',
    'This attendance code is no longer in use, or does not fit. Refresh and choose again.',
  ],
  [
    'attendance code is already in use',
    'This code is already in use. Choose another, or retire that one first.',
  ],
  [
    'attendance code limit reached',
    'A program can have 40 attendance codes. Retire one first.',
  ],
  ['school office day has not come', 'Choose today or an earlier day.'],
  [
    'absence contact is invalid',
    'Choose a guardian or an emergency contact, or say in the note who you spoke to. Use a day from the last 30.',
  ],
  [
    'emergency contact is invalid',
    'Enter a first name, a last name and how they know the student.',
  ],
  [
    'emergency contact phone is invalid',
    'Enter a phone number, such as 555 010 0100.',
  ],
  [
    'emergency contact limit reached',
    'A student can have 10 emergency contacts. Remove one first.',
  ],
  [
    'only a guardian names a collector',
    'Only a guardian can say who may collect their child.',
  ],
  [
    'emergency contacts have changed',
    'These contacts have changed. Refresh and set the order again.',
  ],
  [
    'household is invalid',
    'Enter a household name, choose 1 to 20 people, and check the phone number.',
  ],
  [
    'behavior record is about your own child',
    'Someone else has to record an incident about your own child.',
  ],
  [
    'behavior incident is not valid',
    'Choose what kind of incident it was, say what happened, and use a time in the past year.',
  ],
  [
    'behavior incident is finished',
    'This incident is finished, so nothing more can be added.',
  ],
  [
    'behavior entry is not valid',
    'Check the entry. The last day cannot be before the first.',
  ],
  [
    'behavior incident needs an action',
    'Record what the school did first. Choose “No further action” if there was none.',
  ],
  [
    'immunization requirement is not valid',
    'Enter the immunization, 1 to 10 doses, and a last grade that is not before the first.',
  ],
  [
    'immunization record is not valid',
    'Use each dose date once and none in the future. A due date or exemption end must be today or later, and an exemption has no due date.',
  ],
  [
    'medication needs a guardian permission',
    'Choose the guardian who signed the permission, or enter their name.',
  ],
  [
    'medication permission is not valid',
    'Enter the medicine, dose and instructions, and dates that end today or later and cover at most a year.',
  ],
  [
    'medication dose is not valid',
    'Use a time in the last 7 days, and say why if the medicine was not given.',
  ],
  [
    'medication permission does not cover this time',
    'The permission does not cover this time. Check its dates, or whether it was stopped.',
  ],
  [
    'medication dose is too soon',
    'This is too soon after or before another dose. Check the doses already recorded.',
  ],
  [
    'rollover years are not valid',
    'Choose a next year that starts after this one ends and is not closed.',
  ],
  [
    'rollover is not valid',
    'Name each student once, and give a next grade to everyone you promote.',
  ],
  [
    'rollover students have changed',
    'Some students have changed. Nobody was moved. Refresh and review them again.',
  ],
  [
    'the school year has not ended',
    'Students can graduate from the last day of this school year. Leave them out for now, or wait until then.',
  ],
  [
    'graduates still have open classes',
    'Some graduating students still have open classes. Finish those classes first.',
  ],
  [
    'the next school year has records',
    'The new school year has attendance, so this can no longer be undone. Change students one at a time.',
  ],
  [
    'rolled over students have changed',
    'A student has changed since, so this can no longer be undone. Change students one at a time.',
  ],
  [
    'attendance letter level is already in use',
    'A letter for this number of days is already in use. Retire that one first.',
  ],
  [
    'attendance letter level limit reached',
    'A program can have 20 letters in use. Retire one first.',
  ],
  [
    'attendance letter delivery is not valid',
    'Use a day from the date of the letter up to today. A letter that was taken back cannot be sent.',
  ],
  [
    'exit code is already in use',
    'This code is already in use. Choose another, or retire that one first.',
  ],
  [
    'exit code limit reached',
    'A program can have 100 state codes. Retire one first.',
  ],
  [
    'exit reason is not valid',
    'Choose a reason or code in use. One for a transfer fits only a student who moved to another school.',
  ],
  ['exit report dates are not valid', 'Choose a period of at most 400 days.'],
  [
    'household member is not in this program',
    'Choose students of this program, and guardians of the students you chose.',
  ],
];

const minorRefusals: readonly (readonly [string, string])[] = [
  [
    'a parent must approve this program first',
    'A parent or guardian must approve this program before you join it.',
  ],
  [
    'a parent manages this sign-in',
    'A parent or guardian manages this sign-in.',
  ],
  ['this role requires an adult', 'This role is only for adults.'],
  ['guardian request has ended', 'This request has ended.'],
  [
    'parent email is not valid',
    "Enter your parent's or guardian's email, not your own.",
  ],
  [
    'username is not valid',
    'Use 3 to 30 letters, numbers, dots, dashes or underscores.',
  ],
];

const patternProblems: readonly (readonly [string, string])[] = [
  [
    'class pattern date unavailable',
    'One of these dates can no longer have a session. Look over the dates again.',
  ],
  [
    'class pattern has too many dates',
    'That is more than 200 sessions. Choose fewer.',
  ],
  ['class pattern has no dates', 'Choose at least one date.'],
  [
    'class pattern is invalid',
    'Check the days, dates and times. They can cover one year.',
  ],
  [
    'class session cannot change',
    'One of these sessions has started, or can no longer be changed. Look over the sessions again.',
  ],
];

const sessionRoomProblems: readonly (readonly [string, string])[] = [
  [
    'session staffing is closed',
    'This session has ended or was cancelled, so its staff can no longer change.',
  ],
  ['absence needs a reason', 'Say why they were away.'],
  ['room replacement needs a reason', 'Say why, in up to 500 characters.'],
  [
    'person already has a room in this session',
    'This person already has a room in this session.',
  ],
  [
    'room supervision approval needed',
    'This class may have learners under 18. Approve this person to supervise rooms first, on their profile.',
  ],
  [
    'person cannot take this room',
    'This person cannot take a room. They need a role that runs rooms or teaches, and a place in this program on that day.',
  ],
  [
    'person cannot teach this session',
    'This person cannot teach this session. They need a role that teaches, and a place in this program on that day.',
  ],
  [
    'hand over the supervised room first',
    'This room is supervised. Hand the room over to them first, then make them the teacher of this session.',
  ],
  [
    'supervised session cannot be recorded later',
    'A supervised session is recorded only while it takes place, because its room duty and check-ins are needed.',
  ],
  [
    'session cannot be recorded as held',
    'Only a session that was not opened, and that ended in the last 14 days, can be recorded afterwards.',
  ],
  [
    'held session times do not fit',
    'The session began at most 2 hours before its planned start and ended at most 4 hours after its planned end. Check both times.',
  ],
  [
    'learner places have changed',
    'The learners or rooms of this session have changed. Refresh and try again.',
  ],
  [
    'room has no space for these learners',
    'This room does not have enough places for these learners.',
  ],
  [
    'room updates are closed',
    'Rooms can report from a day before the session until a day after it.',
  ],
];

const minorConflicts: readonly (readonly [string, string])[] = [
  ['username is taken', 'That username is taken. Choose another.'],
  [
    'this child already has a sign-in',
    'This child already has a sign-in. Keep the same username.',
  ],
  ['child already added', 'You already added this child.'],
];

const roleRefusals: readonly (readonly [string, string])[] = [
  [
    'adult eligibility is not established',
    'This role is only for adults. Add a birth date to their program profile here first. If they have more than one profile, the dates must match.',
  ],
];

const studyGroupPolicyRefusals: readonly (readonly [string, string])[] = [
  [
    'participation policy has no text',
    'This policy has no text to read, so nobody can agree to it yet. Ask the school to publish one with its text.',
  ],
];

const announcementRefusals: readonly (readonly [string, string])[] = [
  [
    'announcement time is not ahead',
    'Choose a time that is still ahead, within the next year.',
  ],
  [
    'announcement reaches nobody',
    'Nobody would receive this now. Choose other people.',
  ],
  ['too many templates', 'You can keep 100 templates here. Remove one first.'],
];

const siteSetupRefusals: readonly (readonly [string, string])[] = [
  [
    'launch approval is not in force',
    'A Becomuna administrator approves the site before its launch can finish. Ask for launch approval first.',
  ],
  [
    'launch tasks are not finished',
    'Some launch tasks are not done yet. Complete them, then finish the launch.',
  ],
  [
    'room is retired',
    'This room is retired. Cancel the session and schedule a new one in another room.',
  ],
  [
    'room still has bookings ahead',
    'Classes or events still use this room. Move or cancel them first, then retire the room.',
  ],
];

/** What finance can act on when an organization's refund is refused. */
const curriculumSaleRefusals: readonly (readonly [string, string])[] = [
  [
    'no online payment to refund',
    'This order has no online payment to refund.',
  ],
  [
    'payment is disputed',
    'The buyer disputed this payment with their bank. Wait for the decision before refunding it.',
  ],
  [
    'an own listing must be free',
    'Your organization can offer its own course only free of charge. Choose a price of zero, or a partner that sells it.',
  ],
  [
    'asset distribution rights unavailable',
    'Your organization may not pass on every file of this course.',
  ],
  [
    'license not issued for a part refund',
    'Before the license is issued, only the whole payment can be refunded.',
  ],
  [
    'refund exceeds refundable amount',
    'That is more than can still be refunded.',
  ],
];

const programRefusals: readonly (readonly [string, string])[] = [
  [
    'this program admits people first',
    'This program admits people first. Apply, and choose a class once you accept an offer.',
  ],
  [
    'this program approves people first',
    'Someone at the school approves each person first. Ask for a place, and choose a class once you are approved.',
  ],
  [
    'this program is by invitation',
    'This program is by invitation. Use the link in your invitation, or contact the school.',
  ],
  [
    'this program needs no application',
    'This program needs no application. Choose a class to join it.',
  ],
  [
    'a reason is needed to place this person',
    'This person has not been let in under the rule of this program. Invite or admit them, or open the program and place them under How people join, with your reason.',
  ],
  ['placement reason is not valid', 'Write a reason of up to 500 characters.'],
  [
    'this program does not use invitations',
    'Choose “Invitation only” for this program first, then invite people.',
  ],
  [
    'inviting needs a running program',
    'This program has ended, so nobody can be invited to it.',
  ],
  [
    'invitations are not valid',
    'Add between 1 and 200 people, and a note of up to 1,000 characters.',
  ],
  [
    'invitation limit reached',
    'You invited 500 people in the last day. Invite the others tomorrow.',
  ],
  [
    'choose the last day of the invitation',
    'Choose a last day from today up to 180 days ahead.',
  ],
  [
    'this invitation was just sent',
    'This invitation was just sent, or was already sent ten times. Wait a minute, or share its link yourself.',
  ],
  [
    'this invitation is for another email address',
    'This invitation was sent to another email address. Sign in with the account that uses that address, or ask the school to invite the address you use.',
  ],
  [
    'this invitation is closed',
    'This invitation can no longer be used. It was answered, taken back or ran out. Ask the school for a new one.',
  ],
  [
    'this person already joined',
    'This person already joined the program. End their enrollment instead.',
  ],
  [
    'repeat authorization required',
    'This person was in this class before. The school has to allow them to take it again.',
  ],
  [
    'applications have not opened yet',
    'Applications for this program have not opened yet. Its page shows when they open.',
  ],
  [
    'registration is closed',
    'Registration for this class is closed. Contact the school if you still want to join.',
  ],
  [
    'registration has not opened yet',
    'Registration for this class has not opened yet. Its page shows when it opens.',
  ],
  [
    'closing comes after opening',
    'Choose a closing time that is later than the opening time.',
  ],
  [
    'program takes no applications',
    'People join this program without applying. Set the dates on its classes.',
  ],
  [
    'applications are closed',
    'Applications for this program are closed. Contact the school if you still want to apply.',
  ],
  [
    'earlier program classes come first',
    'Register for the earlier classes of this program first, or finish them. Your program shows which ones.',
  ],
  [
    'requirement is already in use',
    'Learners or other requirements already depend on this, so it cannot change here. Offer a new version of the program to change it.',
  ],
  ['requirement is not open', 'This requirement already counts as met.'],
  [
    'earlier learning is not described',
    'Say what was learned and where, and a finish date that is not in the future.',
  ],
  [
    'earlier learning is unavailable',
    'This class or recognition no longer counts. Refresh the page and choose again.',
  ],
  [
    'earlier learning is already being looked at',
    'The school is already looking at earlier learning for this requirement.',
  ],
  [
    'someone else decides about this learner',
    'Someone else at the school must decide about you or your family.',
  ],
  ['recognition decision is not valid', 'Write down the reason.'],
  [
    'recognition needs evidence',
    'Add a file, or confirm that you saw the original papers.',
  ],
  [
    'recognition is no longer open',
    'This request was already decided, so its files stay as they are.',
  ],
  [
    'recognition file is not valid',
    'Choose a PDF, PNG, JPEG or WebP file up to 25 MB.',
  ],
  ['too many recognition files', 'Add up to 10 files.'],
  [
    'this conversation takes no files',
    'Files can be sent only in an open private conversation between two adults.',
  ],
  [
    'message file is not valid',
    'Choose a PDF, PNG, JPEG or WebP file up to 25 MB.',
  ],
  [
    'message files are not valid',
    'A file is no longer ready to send. Choose it again.',
  ],
  [
    'too many unsent message files',
    'You added many files today without sending them. Try again tomorrow.',
  ],
  [
    'plan is not valid',
    'Choose days from today on, for requirements still to do.',
  ],
  [
    'plan puts a later class first',
    'One of these days is before a class that has to come first.',
  ],
  ['enrollment is not current', 'This enrollment has ended.'],
  [
    'requirement section is not empty',
    'Move or remove the requirements in this section first.',
  ],
  [
    'requirements wait for each other',
    'These requirements would wait for each other. Choose an earlier one.',
  ],
  [
    'requirement arrangement is invalid',
    'Choose a section and earlier requirements from this program.',
  ],
  ['too many requirement sections', 'A program can have up to 50 sections.'],
  [
    'program pathway has no classes',
    'Add requirements, and at least one class that teaches one of them, before the certificate.',
  ],
  [
    'program pathway is unfinished',
    'This learner has not finished the program yet, or a class still needs its completion recorded.',
  ],
  [
    'classes of this program meet at a site you left out',
    'Classes of this program meet at a site you left out. Move or cancel those sessions first, or keep the site.',
  ],
  [
    'this program has ended',
    'This program has ended, so its sites stay as they are.',
  ],
  [
    'choose sites this operation runs',
    'Choose at least one active site of the organization that runs this program.',
  ],
  [
    'no seats are left for this grade or level',
    'No seats are left for this grade or level. Raise its limit, or put the applicant on the waitlist.',
  ],
  ['list each grade or level once', 'List each grade or level once.'],
  [
    'an approved or published course cannot change',
    'An approved or published course version cannot change.',
  ],
  [
    'a staff file cannot be used where learners get files',
    'A course uses this file for staff only. Upload a separate copy to share it.',
  ],
  [
    'a file learners can get cannot be a staff file',
    'Learners can already get this file, so it cannot be a staff file. Upload a separate copy for staff.',
  ],
  ['this request was already answered', 'This request was already answered.'],
  [
    'admission questions are not valid',
    'Ask each question once. A question with choices needs at least two different ones.',
  ],
  [
    'required application questions are not answered',
    'Answer every required question first.',
  ],
  [
    'application answer is not valid',
    'An answer is too long, or is not one of the choices.',
  ],
  [
    'application is closed to references',
    'This application was already decided or withdrawn, so no reference can be asked for.',
  ],
  [
    'reference details are not valid',
    'Enter a name and one full email address, such as name@example.com.',
  ],
  [
    'reference email is the applicant',
    'Enter the email of the person giving the reference, not your own or the applicant’s.',
  ],
  [
    'a reference needs an adult applicant',
    'An applicant under 18 needs a parent, guardian or the school to ask. If you are 18 or older, add your birth date first.',
  ],
  ['this person was already asked', 'You already asked this person.'],
  [
    'reference limit reached',
    'No more references can be asked for on this application now. Contact the school.',
  ],
  [
    'a reminder cannot be sent now',
    'A reminder can be sent three days after the last email, and twice at most.',
  ],
  [
    'this reference was already answered',
    'This person already answered, so the request stays.',
  ],
  ['reference answer is not complete', 'Fill in every part before you send.'],
  [
    'this reference is closed',
    'This reference was already answered or is no longer needed.',
  ],
  ['this request is closed', 'This request is closed.'],
  ['deferral is not valid', 'Choose the date to return and write down why.'],
  [
    'return date must be later than today',
    'Choose a return date after today, within three years.',
  ],
  [
    'only a current offer can be deferred',
    'This offer is no longer open, so it cannot be deferred.',
  ],
  [
    'defer the enrollment instead',
    'This person is already enrolled. Defer the enrollment instead.',
  ],
  ['seat offer is not valid', 'Hold a seat for 1 to 14 days.'],
  [
    'no seat can be offered',
    'No seat is free, or nobody is waiting. Refresh the list.',
  ],
  ['choose up to three years', 'Choose a period of up to three years.'],
];

const learningHoursRefusals: readonly (readonly [string, string])[] = [
  [
    'learning hours need a finished session',
    'Hours can be confirmed once the session is over.',
  ],
  [
    'learning hours need every learner',
    'Decide the time for every learner who attended.',
  ],
  ['learning hours are your own', 'Someone else must confirm your own time.'],
  [
    'learning hours do not match attendance',
    'Time can only be given to a learner who attended. Correct the attendance first.',
  ],
  [
    'learning hours change needs a reason',
    'Say why the time differs from what was proposed or confirmed.',
  ],
];

const completionRefusals: readonly (readonly [string, string])[] = [
  [
    'verified learning time requirement unmet',
    'This learner does not have enough verified learning time yet.',
  ],
  [
    'course completion evidence unmet',
    'This learner has not finished every activity in the course yet.',
  ],
  ['completion final grade unmet', 'This learner has no final grade yet.'],
  [
    'award issuer relationship has ended',
    'The organization named as issuer is no longer connected to yours. Change the issuer in the program first.',
  ],
  [
    'award end date has passed',
    'The end date of this award has passed. Publish a new version first.',
  ],
  [
    'completion policy not adopted for class',
    'The completion policy of this class changed. Refresh and try again.',
  ],
  [
    'completion needs an active enrollment',
    'This learner is not active in the class.',
  ],
  [
    'completion award must be revoked first',
    'Revoke the certificate or badge that rests on this first.',
  ],
  [
    'completion is already relied on',
    'A funding claim or repeat authorization uses this completion, so it cannot be undone here.',
  ],
  ['completion reversal reason required', 'Enter why you are undoing this.'],
];

/** Why a conference time could not be offered or booked. */
const conferenceConflicts: readonly (readonly [string, string])[] = [
  [
    'conference slot overlaps another',
    'You already offer a conference at that time.',
  ],
  [
    'conference booking overlaps another',
    'You or this learner already have a conference at that time.',
  ],
  ['conference slot is during a class', 'You have a class at that time.'],
  [
    'conference organizer has a class then',
    'The teacher now has a class at that time. Choose another time.',
  ],
];

/** Why a program could not be offered or a class placed. */
const operatingAuthorizationRefusal =
  'This site needs a current launch approval first. Ask for it under Launch approval in the site settings.';

function translateKnownDatabaseError(error: unknown): ApiError {
  const pgError = pgLike(error);
  const code = pgError?.code ?? '';
  const message = pgError?.message ?? '';

  if (message.includes('launch assistant daily limit reached')) {
    return new ApiError(
      429,
      'assistant_limit_reached',
      'The launch assistant has reached its daily limit for this organization. Try again tomorrow, or continue in the form.',
    );
  }
  if (message.includes('launch assistant is already replying')) {
    return new ApiError(
      409,
      'assistant_replying',
      'The launch assistant is still replying in this section.',
    );
  }

  if (message.includes('writing help daily limit reached')) {
    return new ApiError(
      429,
      'writing_help_limit_reached',
      'No more drafts can be made here today. Try again tomorrow, or write it yourself.',
    );
  }
  if (message.includes('writing help is already working')) {
    return new ApiError(
      409,
      'writing_help_working',
      'Your last draft is still being written. Wait a moment, then ask again.',
    );
  }

  if (message.includes('Ask is already answering')) {
    return new ApiError(
      409,
      'ask_working',
      'Your last question is still being answered. Wait a moment, then try again.',
    );
  }
  if (message.includes('Ask needs a birth date')) {
    return new ApiError(
      403,
      'birth_date_needed',
      'Ask is for adults. Add your birth date to your account to use it.',
    );
  }
  if (message.includes('Ask is for adults')) {
    return new ApiError(
      403,
      'adults_only',
      'Ask is for people aged 18 and over.',
    );
  }

  if (code === '42501' || message.includes('invalid command session')) {
    if (message.includes('invalid command session')) {
      return new ApiError(
        401,
        'unauthenticated',
        'Authentication is required.',
      );
    }
    if (message.includes('recent confirmation required')) {
      return new ApiError(
        403,
        'confirmation_required',
        'Confirm it is you to continue.',
      );
    }
    if (message.includes('active self context')) {
      return new ApiError(
        403,
        'context_required',
        'Choose an authorized self context before this action.',
      );
    }
    if (
      message.includes('identity not bound') ||
      message.includes('account disabled') ||
      message.includes('actor grant invalid')
    ) {
      return new ApiError(403, 'forbidden', 'The identity is not authorized.');
    }
    return new ApiError(404, 'not_found', 'The resource was not found.');
  }

  if (
    code === '02000' ||
    code === 'P0002' ||
    message.includes('context not found')
  ) {
    return new ApiError(404, 'not_found', 'The resource was not found.');
  }

  if (
    code === '40001' ||
    message.includes('revision conflict') ||
    message.includes('could not serialize')
  ) {
    return new ApiError(
      409,
      'conflict_revision',
      'The record changed. Refresh the latest state before trying again.',
    );
  }

  const conferenceConflict = conferenceConflicts.find(([text]) =>
    message.includes(text),
  );
  if (code === '23P01' && conferenceConflict) {
    return new ApiError(409, 'conflict', conferenceConflict[1]);
  }
  const patternProblem = patternProblems.find(([text]) =>
    message.includes(text),
  );
  if (patternProblem)
    return new ApiError(422, 'invalid_precondition', patternProblem[1]);
  const sessionRoomProblem = sessionRoomProblems.find(([text]) =>
    message.includes(text),
  );
  if (sessionRoomProblem)
    return new ApiError(422, 'invalid_precondition', sessionRoomProblem[1]);
  if (message.includes('class session clash not accepted')) {
    return new ApiError(
      409,
      'schedule_clash',
      'A teacher is already booked then, or the school is closed. Look at the clashes before you go ahead.',
    );
  }

  const minorConflict = minorConflicts.find(([text]) => message.includes(text));
  if (code === '23505' && minorConflict) {
    return new ApiError(409, 'conflict', minorConflict[1]);
  }

  if (
    code === '23505' ||
    code === '23P01' ||
    message.includes('credential conflict')
  ) {
    return new ApiError(
      409,
      'conflict',
      'The request conflicts with an existing record.',
    );
  }

  if (message.includes('native media usage limit reached')) {
    return new ApiError(
      409,
      'usage_limit_reached',
      'This organization has used its online video minutes for the month.',
    );
  }

  if (code === '23514' || code === '23503' || code === 'P0001') {
    if (message.includes('start is in the past')) {
      return new ApiError(
        400,
        'invalid_request',
        'Choose a start that is still ahead.',
        { fields: { start: ['Choose a start that is still ahead.'] } },
      );
    }
    if (message.includes('operating authorization is required')) {
      return new ApiError(
        422,
        'invalid_precondition',
        operatingAuthorizationRefusal,
      );
    }
    if (message.includes('organization has several sites')) {
      return new ApiError(
        422,
        'invalid_precondition',
        'You have more than one site open. Close the others first.',
      );
    }
    if (message.includes('organization has several operations')) {
      return new ApiError(
        422,
        'invalid_precondition',
        'You have more than one operation open. Close the others first.',
      );
    }
    const gradedWorkRefusal = gradedWorkRefusals.find(([text]) =>
      message.includes(text),
    );
    if (gradedWorkRefusal) {
      return new ApiError(422, 'invalid_precondition', gradedWorkRefusal[1]);
    }
    const guestRefusal = guestRefusals.find(([text]) => message.includes(text));
    if (guestRefusal) {
      return new ApiError(422, 'invalid_precondition', guestRefusal[1]);
    }
    const completionRefusal = [
      ...completionRefusals,
      ...curriculumImportRefusals,
      ...learningHoursRefusals,
      ...officialRecordRefusals,
      ...programRefusals,
      ...roleRefusals,
      ...studyGroupPolicyRefusals,
      ...minorRefusals,
      ...schoolOfficeRefusals,
      ...siteSetupRefusals,
      ...curriculumSaleRefusals,
      ...announcementRefusals,
      ...familySaleRefusals,
    ].find(([text]) => message.includes(text));
    if (completionRefusal) {
      return new ApiError(422, 'invalid_precondition', completionRefusal[1]);
    }
    if (message.includes('capacity') || message.includes('already booked')) {
      return new ApiError(
        409,
        'conflict',
        'The requested capacity is no longer available.',
      );
    }
    if (message.includes('host is not in the meeting')) {
      return new ApiError(
        409,
        'conflict',
        'The host must be in the meeting to record only the host.',
      );
    }
    return new ApiError(
      422,
      'invalid_precondition',
      'The operation is not valid for the current state.',
    );
  }

  // Restricted functions reject caller-supplied values they cannot accept
  // (an unreadable cursor, an unsupported option) with invalid_parameter_value.
  // That is the caller's request, not a server fault; the database message
  // stays private.
  if (code === '22023') {
    return new ApiError(
      400,
      'invalid_request',
      'The request contains a value that is not valid.',
    );
  }

  if (code === '25006') {
    return new ApiError(500, 'internal_error', 'An unexpected error occurred.');
  }

  return new ApiError(500, 'internal_error', 'An unexpected error occurred.');
}

export function requireMutationReceipt(
  actual: string | undefined,
  expected: string,
  options: { exact?: boolean; failure?: ApiError } = {},
): string {
  const matches = options.exact
    ? actual === expected
    : actual?.toLowerCase() === expected.toLowerCase();
  if (!matches) {
    throw (
      options.failure ??
      new ApiError(500, 'internal_error', 'An unexpected error occurred.')
    );
  }
  return expected;
}

/** Verify a mutation row exists and returns the expected identifier via `idOf`. */
export function requireMutationRowReceipt<T>(
  rows: T[],
  expectedId: string,
  idOf: (row: T) => string,
  failure?: ApiError,
): T {
  const row = requireMutationResult(rows);
  requireMutationReceipt(
    idOf(row),
    expectedId,
    failure === undefined ? {} : { failure },
  );
  return row;
}

/** Verify a mutation returned every expected identifier exactly once. */
export function requireMutationIdSet(
  actualIds: readonly string[],
  expectedIds: readonly string[],
  failure?: ApiError,
): void {
  if (
    actualIds.length !== expectedIds.length ||
    expectedIds.some((id) => !actualIds.includes(id))
  ) {
    throw (
      failure ??
      new ApiError(500, 'internal_error', 'An unexpected error occurred.')
    );
  }
}

/** Require a persisted field to equal an expected submitted value. */
export function requireMatchingField<V>(
  actual: V,
  expected: V,
  failure: ApiError,
): void {
  if (actual !== expected) {
    throw failure;
  }
}

/** Require a verified command value such as a persisted identifier. */
export function requireVerifiedValue(
  value: string | null | undefined,
  failure: ApiError,
): string {
  if (!value) {
    throw failure;
  }
  return value;
}

/** Require a mutation that returns exactly one row. */
export function requireSingleMutationRow<T>(
  rows: readonly T[],
  failure?: ApiError,
): T {
  const row = rows[0];
  if (rows.length !== 1 || !row) {
    throw (
      failure ??
      new ApiError(500, 'internal_error', 'An unexpected error occurred.')
    );
  }
  return row;
}

/** Verify returned rows cover each expected entry under `matches`. */
export function requireMutationRowSet<T, E>(
  actual: readonly T[],
  expected: readonly E[],
  matches: (row: T, entry: E) => boolean,
  failure?: ApiError,
): void {
  if (
    actual.length !== expected.length ||
    expected.some((entry) => !actual.some((row) => matches(row, entry)))
  ) {
    throw (
      failure ??
      new ApiError(500, 'internal_error', 'An unexpected error occurred.')
    );
  }
}

export function requireVisibleResult<T>(rows: T[], failure?: ApiError): T {
  const row = rows[0];
  if (!row) {
    throw (
      failure ?? new ApiError(404, 'not_found', 'The resource was not found.')
    );
  }
  return row;
}

export function requireMutationResult<T>(rows: T[], failure?: ApiError): T {
  const row = rows[0];
  if (!row) {
    throw (
      failure ??
      new ApiError(500, 'internal_error', 'An unexpected error occurred.')
    );
  }
  return row;
}

/** Infrastructure receipts use Error so worker callers stay outside HTTP error mapping. */
export function requireWorkerRow<T>(rows: readonly T[], message: string): T {
  const row = rows[0];
  if (!row) {
    throw new Error(message);
  }
  return row;
}

export function requireWorkerMatch(
  actual: string | undefined,
  expected: string,
  message: string,
): void {
  if (actual?.toLowerCase() !== expected.toLowerCase()) {
    throw new Error(message);
  }
}

export function requireWorkerTrue(
  value: boolean | null | undefined,
  message: string,
): void {
  if (value !== true) {
    throw new Error(message);
  }
}

export function requireWorkerEqual(
  actual: string | undefined,
  expected: string,
  message: string,
): void {
  if (actual !== expected) {
    throw new Error(message);
  }
}

/** Optional worker read when absence is a normal outcome. */
export function optionalWorkerRow<T>(rows: readonly T[]): T | undefined {
  return rows[0];
}

/** Boolean worker receipts that return success/failure instead of throwing. */
export function workerRecorded(value: boolean | null | undefined): boolean {
  return value === true;
}

/** Require an optional value resolved from a collection or lookup. */
export function requireFound<T>(value: T | undefined, failure?: ApiError): T {
  if (value === undefined) {
    throw (
      failure ?? new ApiError(404, 'not_found', 'The resource was not found.')
    );
  }
  return value;
}

/** What the log keeps of a server failure: its kind, SQLSTATE, message and
 * stack, without database detail fields that can echo row values. */
export function failureForLog(failure: unknown) {
  if (!(failure instanceof Error)) return { message: String(failure) };
  const sqlState = (failure as { code?: unknown }).code;
  return {
    type: failure.name,
    message: failure.message,
    ...(typeof sqlState === 'string' ? { sqlState } : {}),
    stack: failure.stack,
  };
}
