// Puts 50 questions to the search behind the API and says how often the right site is first, or in the first five (docs/adr/0007). It asks the
// real sources, so run it where the internet is open: the workflow "Bench" does. Not on the database: these are the open sources alone.
//   bun scripts/bench.js [how many] > docs/bench/questions.json
import { API_SOURCES } from '../src/v1.js';
import { searchWeb } from '../src/web.js';

// A question as a developer asks it, and a site where the answer is. `|` means that either is right.
const QUESTIONS = `
react compiler installation => react.dev
react useEffect cleanup function => react.dev
vite proxy config dev server => vite.dev|vitejs.dev
bun test runner mock modules => bun.sh|bun.com
bun sqlite api => bun.sh|bun.com
next.js app router caching => nextjs.org
tailwind css dark mode class strategy => tailwindcss.com
typescript satisfies operator => typescriptlang.org
typescript utility types partial pick omit => typescriptlang.org
hono cloudflare workers getting started => hono.dev
cloudflare durable objects alarms => developers.cloudflare.com
cloudflare d1 batch statements => developers.cloudflare.com
cloudflare workers cpu time limit => developers.cloudflare.com
wrangler deploy command => developers.cloudflare.com
postgres row level security => postgresql.org
postgres create index concurrently => postgresql.org
sqlite fts5 bm25 => sqlite.org
sqlite wal mode => sqlite.org
redis sorted sets => redis.io
docker multi stage builds => docs.docker.com
docker compose healthcheck => docs.docker.com
kubernetes liveness readiness probes => kubernetes.io
helm chart values file => helm.sh
terraform for_each => developer.hashicorp.com|terraform.io
github actions reusable workflows => docs.github.com
github actions cache dependencies => docs.github.com
git rebase interactive squash => git-scm.com
git bisect tutorial => git-scm.com
mdn fetch api abort signal => developer.mozilla.org
css grid template areas => developer.mozilla.org|css-tricks.com
css container queries => developer.mozilla.org
html dialog element => developer.mozilla.org
content security policy header => developer.mozilla.org|content-security-policy.com
oauth pkce flow => oauth.net|datatracker.ietf.org
json web token rfc => datatracker.ietf.org|rfc-editor.org|jwt.io
robots.txt rfc 9309 => rfc-editor.org|datatracker.ietf.org
openapi 3.1 specification => openapis.org
model context protocol specification => modelcontextprotocol.io
openai structured outputs => platform.openai.com|developers.openai.com|openai.com
claude prompt caching => anthropic.com|claude.com
python asyncio gather => docs.python.org
python dataclasses frozen => docs.python.org
pydantic validators => pydantic.dev
fastapi dependency injection => fastapi.tiangolo.com
django queryset select_related => docs.djangoproject.com
rust borrow checker ownership => doc.rust-lang.org
go context cancellation => go.dev|pkg.go.dev
playwright locators => playwright.dev
stripe webhook signature verification => stripe.com
attention is all you need paper => arxiv.org
`.trim().split('\n').map((line) => { const [q, sites] = line.split(' => '); return { q, sites: sites.split('|') }; });

const PAUSE = 6500; // GitHub answers ten searches a minute without a key
const isOn = (url, sites) => { const h = new URL(url).hostname; return sites.some((s) => h === s || h.endsWith(`.${s}`)); };
const rows = [];
for (const { q, sites } of QUESTIONS.slice(0, Number(process.argv[2]) || QUESTIONS.length)) {
  const start = Date.now();
  const { results = [], sources = {} } = await searchWeb(q, { only: API_SOURCES, cache: null, strict: true });
  const ms = Date.now() - start;
  const place = results.findIndex((r) => isOn(r.url, sites)) + 1;
  rows.push({ q, place, found: results.length, ms, first: results[0]?.url ?? null, failed: Object.keys(sources).filter((s) => sources[s].error) });
  await new Promise((r) => setTimeout(r, Math.max(0, PAUSE - ms)));
}
const part = (n) => Math.round((100 * n) / rows.length);
const times = rows.map((r) => r.ms).sort((a, b) => a - b);
console.log(JSON.stringify({
  measuredAt: new Date().toISOString(), sources: API_SOURCES.filter((s) => s !== 'flisk'), questions: rows.length,
  rightSiteFirst: part(rows.filter((r) => r.place === 1).length), rightSiteInFive: part(rows.filter((r) => r.place && r.place <= 5).length), nothingFound: part(rows.filter((r) => !r.found).length),
  medianMs: times[Math.floor(times.length / 2)], exa: null, rows,
}, null, 1));
