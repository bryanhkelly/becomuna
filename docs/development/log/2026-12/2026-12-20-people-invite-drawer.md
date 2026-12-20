# December 20, 2026 — Inviting from the People page

The product owner reported that choosing **Invite to Becomuna Platform** under Add left the People page: it switched the workspace to that organization and opened the organization's own administration page ("it should open the right rail").

## Meaningful changes

- Choosing **Invite to {organization}** under Add opens an invitation drawer at the side of the People page. The page stays where it is, and so does the workspace's organization.
- The drawer asks for a first name, a last name, an email, a role and where the role applies (the whole organization by default, or a program operation, site, network or class). It names mistakes before sending. It refuses an email that already belongs to someone in the organization, and names that person.
- Once sent, it shows the private invitation code with copy and share actions, and offers **Invite someone else** or **Done**.
- It uses the same invitation command as the organization's People page, with the organization named in each request.

## Remaining work

- The product owner asked for one Add panel next: Add opens the panel straight away, and the person is placed on save, in My contacts or in an organization with a role.

## Verification

- Web typecheck and lint pass.
- The browser regression opens the invitation from Add as the platform administrator. It checks the page stays on `/people` and that the missing first name is reported. It then checks the drawer at 390 pixels, sends the invitation and sees the code. 10 personas, 52 destinations, 159 persona-route checks.

## References

- [Invitation drawer](../../../../apps/web/src/components/invite-drawer.tsx)
- [People page](../../../../apps/web/src/pages/my-people-page.tsx)
