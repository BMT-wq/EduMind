import { unauthorized } from "./errors";

/**
 * Defence-in-depth Origin check for cookie-authenticated mutations.
 * Browsers send Origin on cross-site POST; same-site form posts may omit it,
 * so we only reject when an Origin/Referer is present and mismatched.
 */
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin") ?? request.headers.get("referer");
  if (!origin) return;
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    throw unauthorized("Origin không hợp lệ.");
  }
  const requestHost = request.headers.get("host");
  if (requestHost && host !== requestHost) {
    throw unauthorized("Yêu cầu bị chặn do khác origin (CSRF).");
  }
}
