export const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex' };
export const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { ...HEADERS, ...headers } });

/** What went wrong, in the one form that every Flisk API uses. */
export class ApiError extends Error {
  constructor(status, code, message, { hint, headers } = {}) { super(message); Object.assign(this, { status, code, hint, headers }); }
  answer() { return json({ error: { code: this.code, message: this.message, ...(this.hint ? { hint: this.hint } : {}) } }, this.status, this.headers); }
}
