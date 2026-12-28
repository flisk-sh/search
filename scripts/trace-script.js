// The script that tells Traces when a script of a page fails (flisk-sh/gel ADR 0098), written to public/trace.js. It is a static file,
// so a page view costs no Worker request; only a report does (POST /api/trace).
import { fromBrowser } from '../web/kit/server/trace.js';

const script = await fromBrowser(new Request('https://search.flisk.si/api/trace.js'), {}, {});
await Bun.write(new URL('../public/trace.js', import.meta.url), await script.text());
