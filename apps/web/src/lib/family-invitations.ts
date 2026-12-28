export type FamilyInvitee = {
  givenName: string;
  familyName: string;
  email: string;
};

const limit = 200;

/** Reads "First name, Last name, email" lines, as typed or pasted from a sheet. */
export function parseFamilyInvitees(
  text: string,
): { people: FamilyInvitee[] } | { error: string } {
  const people: FamilyInvitee[] = [];
  const seen = new Set<string>();
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const cells = line.split(line.includes('\t') ? '\t' : ',').map((cell) =>
      cell
        .trim()
        .replace(/^"(.*)"$/, '$1')
        .trim(),
    );
    const [givenName = '', familyName = '', address = ''] = cells;
    const email = address.toLowerCase();
    // A heading row pasted with the list.
    if (!people.length && !email.includes('@') && /e-?mail/i.test(address))
      continue;
    if (
      cells.length !== 3 ||
      !givenName ||
      !familyName ||
      givenName.length > 120 ||
      familyName.length > 120 ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    )
      return {
        error: `Write "${line.trim()}" as first name, last name, email.`,
      };
    if (seen.has(email)) return { error: `${email} is listed twice.` };
    seen.add(email);
    people.push({ givenName, familyName, email });
  }
  if (!people.length) return { error: 'List at least one person.' };
  return people.length > limit
    ? { error: `Invite up to ${limit} people at a time.` }
    : { people };
}
