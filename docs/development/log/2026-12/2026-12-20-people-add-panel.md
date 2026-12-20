# December 20, 2026 — One Add panel on the People page

The product owner reported that Add left the People page: choosing **Invite to Becomuna Platform** switched the workspace to that organization and opened the organization's administration page. They directed: "it should open the right rail", then "clicking add, should open the panel. when save a user decides where to "save" the person".

## Meaningful changes

- **Add a person** is now a single button. It opens the **Add a person** panel at the side of the People page, with no menu first. The page stays where it is, and so does the workspace's organization.
- The panel asks who the person is: first name, last name and email. While **Save to** is **My contacts** (the default), it also asks for a phone, their organization in the reader's own words, and notes.
- **Save to** comes last. It offers **My contacts** and every organization the reader may invite into.
  - **My contacts** needs only a name. Saving adds the contact and shows My contacts.
  - **An organization** needs both names, an email, a role and where the role applies. The default is the whole organization; the role can instead apply to a program operation, a site, a network or a class. **Send invitation** refuses an email that already belongs to someone in that organization, and names them. It then shows the private invitation code with copy and share actions, and offers **Add someone else** or **Done**.
- Mistakes are named beside their fields before anything is sent.
- Opening a saved contact still edits it in its own panel, where it can be deleted.
- The panel uses the same invitation command as the organization's People page, with the organization named in each request. A retried save reuses its contact id, so it cannot add a contact twice.

## Remaining work

- Deploy the web from the latest main.

## Verification

- Web typecheck, lint and unit tests pass. The unit tests cover what each destination requires.
- The browser regression runs as the platform administrator:
  - It opens Add and checks the page stays on `/people`.
  - It chooses Becomuna Platform and checks the missing first name is reported. It checks the panel at 390 pixels, sends the invitation and sees the code.
  - It saves a contact with Save to left on My contacts, and checks the missing name first. It then opens, inspects and deletes the contact.
  - In all, 10 personas, 52 destinations and 159 persona-route checks.

## References

- [Add a person panel](../../../../apps/web/src/components/add-person-drawer.tsx)
- [People page](../../../../apps/web/src/pages/my-people-page.tsx)
