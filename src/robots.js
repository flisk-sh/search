// robots.txt (RFC 9309), as far as this reader needs it: may FliskSearchBot open this path?
export const BOT = 'FliskSearchBot';

// One spelling for each path (RFC 9309, 2.2.2): "%61" is "a", and letters outside ASCII are written as bytes, as in the path of an address.
const spelled = (path) => path.replace(/%([0-9a-f]{2})/gi, (whole, hex) => { const c = String.fromCharCode(Number.parseInt(hex, 16)); return /[A-Za-z0-9\-._~]/.test(c) ? c : whole.toUpperCase(); })
  .replace(/[^\x21-\x7e]/gu, (c) => encodeURIComponent(c));

/** The rules for a bot: those of the groups that name it, else those for "*". */
export function rulesFor(text, bot = BOT) {
  const mine = [];
  const all = [];
  let agents = [];
  let inRules = false;
  for (const line of String(text).split(/\r?\n/, 5000)) {
    const m = /^\s*([a-z-]+)\s*:\s*([^#]*)/i.exec(line);
    if (!m) continue;
    const [field, value] = [m[1].toLowerCase(), m[2].trim()];
    if (field === 'user-agent') {
      if (inRules) { agents = []; inRules = false; }
      agents.push(value.toLowerCase());
    } else if (field === 'allow' || field === 'disallow') {
      inRules = true;
      if (!value) continue;
      const rule = { allow: field === 'allow', path: spelled(value).slice(0, 1000) };
      if (agents.includes(bot.toLowerCase())) mine.push(rule);
      if (agents.includes('*')) all.push(rule);
    }
  }
  return named(text, bot) ? mine : all;
}
const named = (text, bot) => new RegExp(`^\\s*user-agent\\s*:\\s*${bot}\\s*(#.*)?$`, 'im').test(text);

// "*" is any text and "$" the end. Walked piece by piece, so a rule full of stars cannot make it slow.
function fits(rule, path) {
  const isEnd = rule.endsWith('$');
  const parts = (isEnd ? rule.slice(0, -1) : rule).split('*');
  const first = parts.shift();
  if (!path.startsWith(first)) return false;
  if (!parts.length) return !isEnd || path.length === first.length;
  let at = first.length;
  const last = parts.pop();
  for (const part of parts) {
    const found = path.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  if (isEnd) return path.length - last.length >= at && path.endsWith(last);
  return path.indexOf(last, at) >= 0;
}

/** The longest rule that fits decides, and "allow" wins a tie. */
export function mayOpen(text, path, bot = BOT) {
  const asked = spelled(path);
  let best = { allow: true, path: '' };
  for (const r of rulesFor(text, bot)) if (fits(r.path, asked) && (r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) best = r;
  return best.allow;
}
