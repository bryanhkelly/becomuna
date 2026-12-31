/**
 * The workspace is one site, and its program also runs at others. Work on the
 * whole program is then out of reach. A site leader whose program runs only at
 * their site may do that work. The API decides again.
 */
export function siteIsPartOfProgram(
  workspace:
    | { siteScoped: boolean; siteRunsOperation?: boolean | undefined }
    | null
    | undefined,
): boolean {
  return Boolean(workspace?.siteScoped) && !workspace?.siteRunsOperation;
}
