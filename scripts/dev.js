// Local run without wrangler (wrangler dev cannot forward requests under Bun): bun scripts/dev.js
// Workers AI only exists on Cloudflare, so locally the AI overview is written by a stand-in that quotes the sources
// (marked "local stand-in"). It shows the streaming page; the real model runs once deployed.
import { handle } from '../src/index.js';
const port = Number(process.env.PORT || 8798);

const standIn = {
  run: async (model, { messages }) => {
    const user = messages.at(-1).content;
    const q = /^Query: (.*)$/m.exec(user)?.[1] || '';
    const src = [...user.matchAll(/^\[(\d+)\] (.+)$/gm)].slice(0, 3);
    const text = `(local stand-in, not ${model}) **${q}**: ${src.map(([, n, t]) => `${t} [${n}]`).join('; ')}.\n- The deployed site writes this with Workers AI [1]\n- Sources are the web results and places below [2]`;
    const enc = new TextEncoder();
    const words = text.split(/(?<= )/);
    return new ReadableStream({
      async pull(c) {
        const w = words.shift();
        if (w === undefined) return c.close();
        await new Promise((r) => setTimeout(r, 35));
        c.enqueue(enc.encode(`data: ${JSON.stringify({ response: w })}\n\n`));
      },
    });
  },
};

const env = { PUBLIC_ORIGIN: `http://localhost:${port}`, MAPS_ORIGIN: process.env.MAPS_ORIGIN || 'http://localhost:8797', CHAT_ORIGIN: 'https://chat.flisk.si', AI: standIn, SEARXNG_URL: process.env.SEARXNG_URL, SEARXNG_TOKEN: process.env.SEARXNG_TOKEN };
Bun.serve({ port, idleTimeout: 60, fetch: (req) => handle(Object.assign(req, { cf: { country: process.env.COUNTRY } }), env, { cache: null }) }); // COUNTRY=NL: where Cloudflare would say the visitor is
console.log(`search on http://localhost:${port} (AI overview: local stand-in)`);
