/**
 * redact.server.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Helpers for keeping personal data out of log output.
 *
 * Logs are a data sink like any other. "Welcome email sent to jane@acme.com"
 * in a platform log stream is a retained email address — kept wherever those
 * logs go, for as long as they are kept, and invisible to a later erasure
 * request. Mask on the way in; it costs nothing and the entries stay useful.
 */

/**
 * Mask an email address for logging.
 *
 * Keeps the first two characters of the local part and the full domain, which
 * is enough to correlate a delivery without storing the address.
 *
 * @param {unknown} email
 * @returns {string} e.g. "ja***@acme.com", or "(none)" / "(redacted)"
 */
export function maskEmail(email) {
  if (typeof email !== "string" || !email) return "(none)";
  const at = email.lastIndexOf("@");
  if (at < 1) return "(redacted)";
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const keep = local.slice(0, Math.min(2, local.length));
  return `${keep}***@${domain}`;
}
