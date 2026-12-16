/**
 * The address a sign-in link brings the visitor back to. A fragment that carries sign-in
 * credentials or a sign-in error (a password-reset or confirmation link that has just opened)
 * is dropped, so a token is never copied into a link or a later address; ordinary anchors stay.
 */
const SIGN_IN_FRAGMENT = /(^|[#&])(access_token|refresh_token|provider_token|error|error_code|error_description|type)=/;

export function safeReturnTo(href: string): string {
  const at = href.indexOf("#");
  if (at === -1) return href;
  return SIGN_IN_FRAGMENT.test(href.slice(at)) ? href.slice(0, at) : href;
}
