/**
 * Opens a link the server issues on request in a new tab. Call it directly
 * from the click handler: the tab opens before the request, while the click
 * still counts as a user gesture, so Safari's popup blocker allows it. When
 * the request fails the empty tab closes and the error is rethrown for the
 * caller to report. When no tab could be opened the current page navigates.
 */
export async function openInNewTab(link: () => Promise<string>) {
  const opened = window.open('', '_blank');
  if (opened) opened.opener = null;
  let url: string;
  try {
    url = await link();
  } catch (cause) {
    opened?.close();
    throw cause;
  }
  if (opened) opened.location.href = url;
  else window.location.assign(url);
}
