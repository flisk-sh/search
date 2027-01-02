// Whether an address is on the site of a product, by the product's name alone: stripe -> docs.stripe.com, postgres -> postgresql.org.
// Only the name that was registered counts ("kiro.example.com" can be anybody's), whole, or with an ending that projects add to theirs.
const ENDINGS = ['js', 'lang', 'ql', 'css', 'project', 'scm'];
// Here the site has the name and the pages are other people's.
const PEOPLES = /(^|\.)(github\.com|github\.io|gitlab\.com|gitlab\.io|medium\.com|reddit\.com|youtube\.com|npmjs\.com|x\.com|twitter\.com|facebook\.com|linkedin\.com|netlify\.app|vercel\.app|pages\.dev|workers\.dev|web\.app|firebaseapp\.com|herokuapp\.com|onrender\.com|fly\.dev|deno\.dev|replit\.app|lovable\.app|wordpress\.com|blogspot\.com|tumblr\.com|substack\.com|notion\.site|webflow\.io|wixsite\.com|weebly\.com|readthedocs\.io|gitbook\.io|huggingface\.co|amazonaws\.com|sourceforge\.net)$/;
const TALK = /^(community|forums?|discuss|discourse)\./;
const hostOf = (url) => { try { return new URL(url).hostname.toLowerCase(); } catch { return ''; } };

export const isPeoples = (url) => PEOPLES.test(hostOf(url)) && !/^docs\./.test(hostOf(url));

export function isSiteOf(name, url) {
  const host = hostOf(url);
  const registered = host.split('.').at(-2) ?? '';
  if (!name || !registered || TALK.test(host) || isPeoples(url)) return false;
  return registered === name || (name.length >= 3 && ENDINGS.some((e) => registered === name + e || registered === `${name}-${e}`));
}
