export interface Invitee {
  name: string;
  email: string;
}

const address = /[^\s<>(),;"']+@[^\s<>(),;"']+\.[^\s<>(),;"']+/;

/**
 * The people in a pasted list, one on each line, as "Maria Lopez,
 * maria@example.org", copied from a spreadsheet or from an address book.
 * `unread` holds the numbers of lines without both a name and an address.
 */
export function readInvitees(text: string): {
  people: Invitee[];
  unread: number[];
} {
  const people: Invitee[] = [];
  const unread: number[] = [];
  text.split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return;
    const email = address.exec(line)?.[0];
    const name = email
      ? line
          .replace(email, ' ')
          .replace(/[\t,;<>()"]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
      : '';
    if (email && name) people.push({ name, email });
    else unread.push(index + 1);
  });
  return { people, unread };
}
