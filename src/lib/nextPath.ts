/**
 * The in-app path to return to after login, or "/" for anything that could lead off this site.
 * Browsers read "//host" and "/\host" as another site, and strip tabs and newlines first.
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !/^\/(?![/\\])/.test(next) || /[\\\x00-\x1f]/.test(next)) return "/";
  if (/^\/(login|api)(\/|\?|#|$)/.test(next)) return "/";
  return next;
}

/** The login URL that comes back to `path` afterwards. */
export function loginPath(path: string): string {
  const next = safeNextPath(path);
  return next === "/" ? "/login" : `/login?next=${encodeURIComponent(next)}`;
}
