// Who is signed in, in a cookie that a page can read (docs/adr/0004). It only says what to draw: every answer of the API still
// needs the real session cookie, which no page can read. With it a page of a signed-out visitor asks the Worker nothing.

/** @param {{ PUBLIC_ORIGIN: string }} env @param {string} slug */
const cookie = (env, slug, value, age) => {
  const secure = env.PUBLIC_ORIGIN.startsWith('https:');
  return `${secure ? '__Host-' : ''}flisk_${slug}_who=${value}; Path=/; ${secure ? 'Secure; ' : ''}SameSite=Lax; Max-Age=${age}`;
};

/**
 * The set-cookie line that goes with a session. Give it the same number of days as the session.
 * @param {{ PUBLIC_ORIGIN: string }} env @param {string} slug @param {{ login: string, id: number }} person
 * @param {{ days?: number, marks?: string[] }} [options] marks: short words for what the menu shows, such as "reviewer".
 * @returns {string}
 */
export const whoCookie = (env, slug, { login, id }, { days = 30, marks = [] } = {}) => cookie(env, slug, [id, login, ...marks].join('.'), Math.round(days * 24 * 3600));

/** @param {{ PUBLIC_ORIGIN: string }} env @param {string} slug @returns {string} */
export const forgetWho = (env, slug) => cookie(env, slug, '', 0);
