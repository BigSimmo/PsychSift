// Chromium: "is interrupted by another navigation"; WebKit: "Frame load interrupted";
// Firefox: "NS_BINDING_ABORTED", and "NS_ERROR_FAILURE" when a document load is
// cancelled mid-redirect. The differentials submitted link is two 307s
// (`/?mode=differentials&run=1` → `/differentials` → `/differentials/search`);
// Firefox reported `page.goto: NS_ERROR_FAILURE` there (release-browser-matrix,
// run 50183558973) instead of NS_BINDING_ABORTED.
const SUPERSEDED_NAVIGATION =
  /is interrupted by another navigation|Frame load interrupted|NS_BINDING_ABORTED|NS_ERROR_FAILURE/;

export function isSupersededNavigationError(error: unknown) {
  return SUPERSEDED_NAVIGATION.test(String(error));
}
