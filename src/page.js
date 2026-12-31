// The pages of search.flisk.si: the home page, the results page (web + places) and the mini search bar that
// maps.flisk.si embeds (/embed). Server-rendered HTML, no framework, no build step.
import { SEARCH_LINK } from './opensearch.js';
import { translator, homePath, LANGS, NAMES } from './i18n.js';
import { topicOf } from './topics.js';

// The translated pages set this rendering state at the start of each synchronous render.
let t = translator('en');
let explicitLang = '';
const setLang = (lang, explicit) => { t = translator(lang); explicitLang = explicit ? t.lang : ''; };
const langQ = (sep = '&') => (explicitLang ? `${sep}lang=${explicitLang}` : '');

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// "1 web result", "2 web results".
export const countOf = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
// JSON inside a <script>: "</script>" in a value must not close the tag.
export const jsonScript = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');

const svg = (d, size = 20, extra = '') => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;
export const ICON = {
  mic: (s) => svg('<rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3.5"/>', s),
  search: (s) => svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', s),
  // Advanced search: a sparkle, it opens chat.flisk.si in search mode.
  sparkle: (s) => svg('<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>', s),
  pin: (s) => svg('<path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>', s),
  map: (s) => svg('<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>', s),
  globe: (s) => svg('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>', s),
  x: (s) => svg('<path d="M18 6 6 18M6 6l12 12"/>', s),
  image: (s) => svg('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-9 9"/>', s),
  book: (s) => svg('<path d="M4 4h6a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4z"/><path d="M20 4h-6a3 3 0 0 0-1 .2V20a2 2 0 0 1 2-2h5z"/>', s),
  video: (s) => svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/>', s),
  game: (s) => svg('<rect x="2" y="7" width="20" height="11" rx="4"/><path d="M7 10v5M4.5 12.5h5M16 11h.01M18 14h.01"/>', s),
};

export const chatLink = (chat, q) => `${chat}/?mode=search${q ? `&q=${encodeURIComponent(q)}` : ''}`;
export const mapsPlaceLink = (maps, p) => `${maps}/?place=${p.lat},${p.lon}&name=${encodeURIComponent(p.name)}${p.address ? `&address=${encodeURIComponent(p.address)}` : ''}`;
export const mapsSearchLink = (maps, q) => `${maps}/?q=${encodeURIComponent(q)}`;
const host = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};
// Every site named on the page shows its logo (its favicon).
const favicon = (u) => `https://icons.duckduckgo.com/ip3/${encodeURIComponent(host(u))}.ico`;
const SOURCE = { wikipedia: 'Wikipedia', hackernews: 'Hacker News', github: 'GitHub', stackoverflow: 'Stack Overflow', arxiv: 'arXiv', duckduckgo: 'DuckDuckGo', flisk: 'Flisk index' };
const SOURCE_SITE = { wikipedia: 'https://wikipedia.org', hackernews: 'https://news.ycombinator.com', github: 'https://github.com', stackoverflow: 'https://stackoverflow.com', arxiv: 'https://arxiv.org', duckduckgo: 'https://duckduckgo.com', flisk: 'https://search.flisk.si' };

const FONTS = '<link rel="stylesheet" href="https://flisk.si/assets/fonts/flisk-sans.css?v=1">';
const BAR = '<script src="https://flisk.si/assets/bar.js" data-product="Search" data-icon="search" data-accent="#2563eb" data-text="Search the web and the map in one box." defer></script>';

const CSS = `
*{box-sizing:border-box}html,body{margin:0}body{font:15px/1.5 'Flisk Sans',system-ui,-apple-system,Segoe UI,sans-serif;color:#1f2328;background:#fff}
h1,h2,h3{font-weight:450;letter-spacing:-.016em}
a{color:#1a4fd6;text-decoration:none}a:hover{text-decoration:underline}
.box{display:flex;align-items:center;gap:6px;border:1px solid #dfe1e5;border-radius:24px;padding:0 6px 0 16px;height:46px;background:#fff;box-shadow:0 1px 6px rgba(32,33,36,.08)}
.box:focus-within{box-shadow:0 1px 8px rgba(32,33,36,.2);border-color:transparent}
.box input{flex:1;min-width:0;border:0;outline:0;font:inherit;font-size:16px;background:transparent;color:inherit}
.ib{display:inline-grid;place-items:center;width:36px;height:36px;border-radius:50%;border:0;background:transparent;color:#5f6368;cursor:pointer;flex:none}
.ib:hover{background:#f1f3f4;text-decoration:none}.ib.adv{color:#7c3aed}.ib.go{color:#2563eb}.ib[hidden]{display:none}.ib.mic[aria-pressed=true]{background:#2563eb;color:#fff}
.logo{font-weight:700;font-size:22px;letter-spacing:-.02em;color:#1f2328;display:inline-flex;align-items:center;gap:6px}.logo b{font-weight:inherit}.logo span{color:#2563eb}.logo:hover{text-decoration:none}
.home{min-height:calc(100vh - 110px);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px}
.home .logo{font-size:44px;margin-bottom:28px}.home form{width:min(620px,100%)}
.chips{display:flex;gap:10px;justify-content:center;margin-top:22px;flex-wrap:wrap}
.chip{display:inline-flex;align-items:center;gap:6px;padding:7px 14px;border-radius:18px;background:#f8f9fa;border:1px solid #f1f3f4;color:#3c4043;font-size:14px}.chip:hover{border-color:#dadce0;text-decoration:none}
header.top{display:flex;align-items:center;gap:20px;padding:18px 24px 0;flex-wrap:nowrap;min-width:0}header.top>.logo{flex:none;white-space:nowrap}header.top form{flex:1 1 0;min-width:0;max-width:690px}header.top .lp{flex:none}header.top.home-top{justify-content:flex-end;padding-bottom:0}
nav.tabs{display:flex;gap:4px;padding:8px 24px 0 calc(24px + 150px);border-bottom:1px solid #ebebeb;overflow-x:auto}
nav.tabs a{display:inline-flex;align-items:center;gap:6px;padding:10px 12px;color:#5f6368;font-size:14px;border-bottom:3px solid transparent;white-space:nowrap}
nav.tabs a:hover{text-decoration:none;color:#1f2328}nav.tabs a.on{color:#1a4fd6;border-color:#1a4fd6}nav.tabs a.adv{color:#7c3aed}
main.res{display:grid;grid-template-columns:minmax(0,650px) minmax(0,380px);gap:40px;padding:20px 24px 60px calc(24px + 150px)}
main.res.one{grid-template-columns:minmax(0,650px)}
@media (max-width:1000px){nav.tabs,main.res{padding-left:16px;padding-right:16px}main.res{grid-template-columns:minmax(0,1fr)}header.top{padding:14px 16px 0;gap:12px}}
@media (max-width:600px){header.top>.logo b{display:none}}
.meta{color:#5f6368;font-size:13px;margin:0 0 16px}
.r{margin:0 0 26px}.r .site{display:flex;align-items:center;gap:10px;font-size:13px;color:#4d5156}
.r .site img{width:26px;height:26px;border-radius:50%;background:#f1f3f4;padding:5px;flex:none}.r .site b{display:block;font-weight:500;color:#202124}
.r h2{margin:4px 0 2px;font-size:20px;font-weight:450;line-height:1.3}.r p{margin:0;color:#4d5156;font-size:14px}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.src{display:inline-flex;align-items:center;gap:4px;font-size:12px;color:#5f6368}.src img{width:12px;height:12px}
.ov .gen{font:inherit;font-size:13px;padding:5px 12px;border:1px solid #dadce0;border-radius:16px;background:#fff;color:#1a4fd6;cursor:pointer}.ov .gen:hover{background:#f1f3f4}.more-sec{margin:18px 0}.more-sec h2{font-size:16px;margin:0 0 8px;display:flex;align-items:center;gap:8px}
.imgs{display:flex;gap:8px;overflow-x:auto;padding-bottom:4px}.imgs a{flex:none;display:block}.imgs img{height:120px;width:auto;max-width:220px;object-fit:cover;border-radius:10px;background:#f1f3f4;display:block}
.tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}.tile{display:block;color:inherit}.tile:hover{text-decoration:none}.tile:hover b{text-decoration:underline}
.tile img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:10px;background:#f1f3f4;display:block}.tile b{display:block;font-weight:500;font-size:14px;margin-top:6px;line-height:1.3}.tile small{color:#5f6368;display:block}
.lib{display:flex;gap:12px;padding:10px 0;color:inherit}.lib:hover{text-decoration:none}.lib:hover b{text-decoration:underline}.lib img{width:64px;height:64px;object-fit:cover;border-radius:8px;background:#f1f3f4;flex:none}.lib b{display:block;font-weight:500;color:#1a4fd6}.lib small{color:#4d5156}
.card{border:1px solid #dadce0;border-radius:14px;overflow:hidden;background:#fff}
.card h2{font-size:16px;margin:0;padding:14px 16px 6px;display:flex;align-items:center;gap:8px}
.preview{position:relative;height:200px;overflow:hidden;background:#e8eaed;display:block}
.preview-link{display:block;height:100%}
.preview .attr{position:absolute;right:4px;bottom:4px;font-size:11px;line-height:1.3;padding:2px 5px;border-radius:4px;background:#fff;color:#1f2328;text-decoration:underline}
.preview img.t{position:absolute;width:256px;height:256px}.preview .p{position:absolute;color:#d93025;transform:translate(-50%,-100%)}
.preview .p svg{fill:#ea4335;stroke:#fff;width:34px;height:34px}
.pl{display:flex;gap:12px;padding:12px 16px;border-top:1px solid #f1f3f4;color:inherit}.pl:hover{background:#f8f9fa;text-decoration:none}
.pl .i{color:#ea4335;flex:none;margin-top:2px}.pl b{font-weight:500;display:block}.pl small{color:#5f6368;display:block}
.card .more{display:flex;align-items:center;gap:6px;justify-content:center;padding:12px;border-top:1px solid #f1f3f4;font-weight:500}
.ask{margin-top:18px;display:flex;gap:12px;align-items:center;padding:14px 16px;border-radius:14px;background:linear-gradient(135deg,#f5f3ff,#eef2ff);color:#3b1d8f}
.ask:hover{text-decoration:none;filter:brightness(.98)}.ask b{display:block}.ask small{color:#5b4b8a}
.chip.def{cursor:pointer;font:inherit;font-size:14px;color:#1a4fd6;background:#eff4ff;border-color:#d6e2ff}
dialog.setdef{border:0;border-radius:16px;padding:22px 24px;width:min(520px,calc(100% - 32px));box-shadow:0 10px 40px rgba(32,33,36,.28)}dialog.setdef::backdrop{background:rgba(32,33,36,.4)}
dialog.setdef h2{margin:0 0 6px;font-size:18px}dialog.setdef p{margin:6px 0;color:#4d5156;font-size:14px}dialog.setdef ol{margin:8px 0 12px;padding-left:20px;font-size:14px;color:#3c4043}dialog.setdef li{margin:4px 0}
dialog.setdef summary{cursor:pointer;color:#5f6368;font-size:13px;margin-top:6px}dialog.setdef details .row{margin-top:8px}dialog.setdef [hidden]{display:none!important}dialog.setdef kbd{font:inherit;font-size:13px;background:#f1f3f4;border:1px solid #dadce0;border-bottom-width:2px;border-radius:5px;padding:0 6px}dialog.setdef ol.sd li{margin:6px 0}
dialog.setdef code{background:#f1f3f4;border-radius:6px;padding:2px 6px;font-size:13px;user-select:all}
dialog.setdef .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0}dialog.setdef button{font:inherit;font-size:14px;border:1px solid #dadce0;background:#fff;border-radius:18px;padding:6px 14px;cursor:pointer}dialog.setdef button.pri{background:#2563eb;border-color:#2563eb;color:#fff}
.cab{display:flex;align-items:center;gap:8px;flex:none;margin-left:auto;font-size:14px}.cab a{display:inline-flex;align-items:center;height:34px;padding:0 12px;border-radius:999px;color:#3c4043;text-decoration:none;white-space:nowrap}.cab a:hover{background:#f1f3f4}.cab .in{background:#1d4ed8;color:#fff}.cab .in:hover{background:#1e40af}.cab a:focus-visible{outline:2px solid #2563eb;outline-offset:2px}@media (max-width:900px){header.top:not(.home-top) .cab{display:none}}.lp{position:relative;flex:none;margin-left:auto}.cab+.lp{margin-left:0}.lp>summary{list-style:none;display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 12px;border-radius:999px;border:1px solid #dadce0;background:#f8f9fa;color:#3c4043;font-size:13px;line-height:1;white-space:nowrap;cursor:pointer;user-select:none}.lp>summary::-webkit-details-marker{display:none}.lp>summary:hover{background:#f1f3f4}.lp>summary:focus-visible{outline:2px solid #2563eb;outline-offset:2px}
ul.lp-menu{position:absolute;right:0;top:calc(100% + 6px);z-index:20;margin:0;padding:6px;list-style:none;min-width:180px;background:#fff;border:1px solid #dadce0;border-radius:12px;box-shadow:0 6px 20px rgba(32,33,36,.18)}
ul.lp-menu a{display:flex;align-items:center;gap:8px;padding:7px 10px;border-radius:8px;color:#1f2328;font-size:14px;white-space:nowrap}ul.lp-menu a:hover{background:#f1f3f4;text-decoration:none}ul.lp-menu a[aria-current]{font-weight:600}ul.lp-menu .ck{width:14px;flex:none;color:#2563eb}
.empty{color:#4d5156}.empty b{color:#202124}
`;

const ANALYTICS = '<script defer data-domain="search.flisk.si" src="https://flisk.sh/a.js"></script>';

// The results page holds the query in its URL. Send only the origin as the referrer from here, so a click or a link to another page never carries the query to that site or to analytics.
const REFERRER_ORIGIN = '<meta name="referrer" content="origin">';
// `topic`: one word of the list in topics.js. The tracker sends it when the page closes, and never with Do Not Track.
const shell = (lang, title, body, { bar = true, extraHead = '', topic = '', count = true } = {}) => `<!doctype html><html lang="${lang}"${topic ? ` data-flisk-topic="${topic}"` : ''}><head><meta charset="utf-8"><script src="/trace.js"></script><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><meta name="description" content="${esc(t('search.flisk.si: search the web and the map in one box. Free, no sign-in, no tracking ads.'))}"><link rel="icon" type="image/svg+xml" href="/icon.svg"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><link rel="icon" type="image/png" sizes="16x16" href="/icon-16.png">${bar ? SEARCH_LINK : ''}${FONTS}<style>${CSS}${bar ? OV_CSS : ''}</style>${count ? ANALYTICS : ''}${MIC_SCRIPT}${extraHead}</head><body>${bar ? BAR : ''}${body}</body></html>`;

// The microphone (public/voice-mic.js, a copy of flisk-sh/gel's): it writes what a person says in the box. The script shows the button.
const VOICE_WORDS = ['Talk',
  'Stop',
  'Opening the microphone…',
  'Listening. Your voice stays on this device.',
  'Listening. Flisk writes it down and does not keep the sound.',
  'Your browser wants one more tap:',
  'Writing…',
  'I heard nothing. Press and try again.',
  'The last part is missing.',
  'The microphone is blocked. Allow it for this site in your browser.',
  'No microphone was found.',
  'Voice is busy now. Try again in a minute.',
  'That did not work. Press again.'];
const mic = (say = '') => `<button class="ib mic" type="button" data-voice-mic${say ? ` data-voice-say="${say}"` : ''} aria-label="${esc(t('Talk'))}" data-voice-words="${esc(JSON.stringify(Object.fromEntries(VOICE_WORDS.map((k) => [k, t(k)]))))}" hidden>${ICON.mic(20)}</button>`;
const MIC_SCRIPT = '<script src="/voice-mic.js" defer></script>';

const searchBox = (q, chat, autofocus = false) => `<form class="box" action="/" method="get" role="search">${explicitLang ? `<input type="hidden" name="lang" value="${explicitLang}">` : ''}<input name="q" value="${esc(q)}" aria-label="${esc(t('Search'))}" placeholder="${esc(t('Search the web and the map'))}" autocomplete="off"${autofocus ? ' autofocus' : ''}>${mic()}<a class="ib adv" href="${esc(chatLink(chat, q))}" title="${esc(t('Advanced search with chat.flisk.si'))}" aria-label="${esc(t('Advanced search with chat.flisk.si'))}" data-adv>${ICON.sparkle(20)}</a><button class="ib go" type="submit" aria-label="${esc(t('Search'))}">${ICON.search(20)}</button></form>`;
// The advanced-search link follows what is typed, so it always asks chat the current words.
const ADV_SCRIPT = (chat) => `<script>document.querySelectorAll('form.box').forEach(f=>{const i=f.querySelector('input'),a=f.querySelector('[data-adv]');i.addEventListener('input',()=>{a.href=${jsonScript(chat)}+'/?mode=search'+(i.value.trim()?'&q='+encodeURIComponent(i.value.trim()):'')})})</script>`;

// "Set as default search": a page cannot change the browser's search engine, so the button opens the steps and the URL to paste.
// The browser has already found /opensearch.xml (the <link rel="search"> tag), so Chrome, Dia and Edge list the site on their own.
const defaultDialog = () => {
  const steps = (key) => `<ol class="sd" data-b="${key}"><li>${t('Link copied. Press {keys}, paste it, press Enter.', { keys: '<kbd class="k"></kbd>' })}</li><li>${t('The list is already filtered to <b>Flisk Search</b>. Click the ⋮ menu → <b>Make default</b>.')}</li></ol>`;
  const cfg = { chrome: 'chrome://settings/searchEngines?search=flisk', edge: 'edge://settings/searchEngines?search=flisk', brave: 'brave://settings/searchEngines?search=flisk' };
  return `<dialog class="setdef" id="setdefdlg" aria-labelledby="setdeft"><h2 id="setdeft">${t('Make Flisk Search your default')}</h2><p>${t('Browsers do not let a website change this, so the last two clicks are yours.')}</p>${steps('chrome')}${steps('edge')}${steps('brave')}<p class="sd" data-b="firefox">${t('Firefox: click the address bar, choose “Add Flisk Search”, then open <b>Settings → Search</b> and pick it as the default search engine.')}</p><p class="sd" data-b="safari">${t('Safari cannot add a custom search engine. Open this page in Chrome, Edge, Firefox or Dia.')}</p><div class="row"><button type="button" class="pri" id="setdefcopy" data-b-show="chrome edge brave">${t('Copy link again')}</button><button type="button" id="setdefclose">${t('Done')}</button></div><details><summary>${t('Not in the list? Add it by hand')}</summary><div class="row"><code id="setdefurl">https://search.flisk.si/?q=%s</code><button type="button" id="setdefurlcopy">${t('Copy URL')}</button></div></details></dialog><script>(()=>{const CFG=${jsonScript(cfg)},ua=navigator.userAgent,mac=/Mac|iPhone|iPad/.test(ua);
const b=/Firefox\\//.test(ua)?'firefox':/Edg\\//.test(ua)?'edge':navigator.brave?'brave':/Chrome\\/|CriOS\\//.test(ua)?'chrome':'safari';
const d=document.getElementById('setdefdlg'),u=document.getElementById('setdefurl'),cp=document.getElementById('setdefcopy');
u.textContent=location.origin+'/?q=%s';document.querySelectorAll('.sd').forEach(e=>{e.hidden=e.dataset.b!==b});document.querySelectorAll('.k').forEach(e=>{e.textContent=mac?'⌘ L':'Ctrl L'});
cp.hidden=!CFG[b];const copy=x=>{try{navigator.clipboard.writeText(x)}catch(_){}};
document.getElementById('setdef').onclick=()=>{if(CFG[b])copy(CFG[b]);d.showModal()};
cp.onclick=e=>{copy(CFG[b]);e.target.textContent=${jsonScript(t('Copied'))}};
document.getElementById('setdefurlcopy').onclick=e=>{copy(u.textContent);e.target.textContent=${jsonScript(t('Copied'))}};
document.getElementById('setdefclose').onclick=()=>d.close()})()</script>`;
};

// The header pill: a globe and the current language's short label. Each row is the same page in that language. A click on a row
// is remembered for a year in the flisk_lang cookie (the language code, nothing else), one for every flisk.si site
// (flisk-sh/.github ADR 0017). The copy that older pages kept for this site alone is removed first.
const LANG_SHORT = { en: 'EN', nl: 'NL', fr: 'FR', es: 'ES', de: 'DE', uk: 'UK', zh: '中文', ja: '日本語', ko: '한국어' };
const CHECK = '<svg class="ck" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
const langPill = (hrefFor) => `<details class="lp"><summary aria-label="Language">${ICON.globe(15)}<span>${LANG_SHORT[t.lang]}</span></summary><ul class="lp-menu">${LANGS.map((l) => `<li><a href="${esc(hrefFor(l))}" hreflang="${l}" lang="${l}"${l === t.lang ? ' aria-current="true"' : ''}>${l === t.lang ? CHECK : '<span class="ck" aria-hidden="true"></span>'}${NAMES[l]}</a></li>`).join('')}</ul></details><script>(()=>{const d=document.querySelector('details.lp');if(!d)return;document.addEventListener('click',e=>{if(d.open&&!d.contains(e.target))d.open=false});d.addEventListener('keydown',e=>{if(e.key==='Escape'&&d.open){d.open=false;d.querySelector('summary').focus()}});d.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[lang]');if(!a)return;const shared=/(^|[.])flisk[.]si$/.test(location.hostname);if(shared)document.cookie='flisk_lang=; Path=/; Max-Age=0';document.cookie='flisk_lang='+a.getAttribute('lang')+'; Path=/; Max-Age=31536000; SameSite=Lax'+(shared?'; Domain=.flisk.si':'')+(location.protocol==='https:'?'; Secure':'')})})()</script>`;

// The way into the cabinet (src/cabinet.js). `isIn` only chooses the links: the cabinet checks the session itself.
const cabinetLinks = (isIn) => `<nav class="cab"><a href="/console">${esc(t('Sites and API'))}</a>${isIn ? '' : `<a class="in" href="/auth/start?next=%2Fconsole" rel="nofollow">${esc(t('Sign in'))}</a>`}</nav>`;

export const homePage = ({ chat, maps, self = '', lang = 'en', explicit = false, city = '', isIn = false }) => {
  setLang(lang, explicit);
  return shell(
    t.lang,
    t('search.flisk.si: the web and the map in one box'),
    `<header class="top home-top">${cabinetLinks(isIn)}${langPill((l) => (l === 'en' ? '/?lang=en' : homePath(l)))}</header><div class="home"><a class="logo" href="/">${ICON.search(40)}<b>search<span>.</span>flisk</b></a>${searchBox('', chat, true)}<div class="chips"><a class="chip" href="${esc(maps)}/">${ICON.map(16)}${t('Maps')}</a><a class="chip" href="${esc(chatLink(chat, ''))}">${ICON.sparkle(16)}${t('Advanced search')}</a>${city ? `<a class="chip" href="${esc(`/?q=${encodeURIComponent(`coffee near ${city}`)}${langQ()}`)}">${ICON.pin(16)}coffee near ${esc(city)}</a>` : ''}<button type="button" class="chip def" id="setdef">${ICON.search(16)}${t('Set as default search')}</button></div></div>${defaultDialog()}${ADV_SCRIPT(chat)}`,
    // The page at "/" follows the visitor's language; each language has one address for search engines.
    { extraHead: self && `<link rel="canonical" href="${esc(self + homePath(t.lang))}">${LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${esc(self + homePath(l))}">`).join('')}<link rel="alternate" hreflang="x-default" href="${esc(self)}/">` },
  );
};

const TABS = [
  ['all', 'All', ICON.search(16)],
  ['places', 'Places', ICON.pin(16)],
  ['web', 'Web', ICON.globe(16)],
  ['images', 'Images', ICON.image(16)],
  ['library', 'Library', ICON.book(16)],
  ['videos', 'Videos', ICON.video(16)],
  ['games', 'Games', ICON.game(16)],
];
const MORE_TABS = ['images', 'library', 'videos', 'games'];
export const TAB_KEYS = TABS.map(([k]) => k).filter((k) => k !== 'all');
/** Each kind of result is a page with its own path (flisk-sh/.github ADR-0024). */
const resultsPath = (q, tab) => `${tab === 'all' ? '/' : `/${tab}`}?q=${encodeURIComponent(q)}`;

// One OpenStreetMap tile around the first place, with the pin placed on its exact pixel.
const preview = (p, tile, maps) => {
  if (!p || !tile) return '';
  const w = 380;
  const h = 200;
  const imgs = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const left = w / 2 - tile.px + dx * 256;
      const top = h / 2 - tile.py + dy * 256;
      imgs.push(`<img class="t" alt="" loading="lazy" src="https://tile.openstreetmap.org/${tile.z}/${tile.x + dx}/${tile.y + dy}.png" style="left:${left}px;top:${top}px">`);
    }
  }
  return `<div class="preview"><a class="preview-link" href="${esc(mapsPlaceLink(maps, p))}" aria-label="${esc(t('Open {name} on the map', { name: p.name }))}">${imgs.join('')}<span class="p" style="left:${w / 2}px;top:${h / 2}px">${ICON.pin(34)}</span></a><a class="attr" href="https://www.openstreetmap.org/copyright" rel="noopener">© OpenStreetMap contributors</a></div>`;
};

export const placesCard = ({ q, places, maps, tile, limit = 4 }) =>
  !places.length
    ? ''
    : `<section class="card" aria-label="${esc(t('Places'))}">${preview(places[0], tile, maps)}<h2>${ICON.pin(18)}${t('Places')}</h2>${places
        .slice(0, limit)
        .map((p) => `<a class="pl" href="${esc(mapsPlaceLink(maps, p))}"><span class="i">${ICON.pin(18)}</span><span><b>${esc(p.name)}</b><small>${esc([p.kind, p.address].filter(Boolean).join(' · '))}</small></span></a>`)
        .join('')}<a class="more" href="${esc(mapsSearchLink(maps, q))}">${ICON.map(16)}${t('See all on maps.flisk.si')}</a></section>`;

// Anybody can add a site to our own index, so its results can be reported (docs/adr/0008). What was searched for is not in the link.
const report = (r) => `<span class="src"><a href="${esc(`https://github.com/flisk-sh/search/issues/new?${new URLSearchParams({ title: `Report: ${r.url}` })}`)}" rel="nofollow noopener" aria-label="${esc(`${t('Report')}: ${r.title}`)}">${t('Report')}</a></span>`;
const viaOf = (r) => {
  if (r.source === 'flisk') return report(r);
  return SOURCE[r.source] ? `<span class="src"><img src="${esc(favicon(SOURCE_SITE[r.source]))}" alt="">${t('via')} ${SOURCE[r.source]}</span>` : '';
};
const webResult = (r) =>
  `<div class="r"><div class="site"><img src="${esc(favicon(r.url))}" alt="" loading="lazy"><span><b>${esc(host(r.url))}</b>${esc(r.url.length > 70 ? `${r.url.slice(0, 70)}…` : r.url)}</span></div><h2><a href="${esc(r.url)}" rel="noopener">${esc(r.title)}</a></h2><p>${esc(r.snippet)}</p>${viaOf(r)}</div>`;

const askCard = (chat, q) => `<a class="ask" href="${esc(chatLink(chat, q))}">${ICON.sparkle(26)}<span><b>${t('Advanced search')}</b><small>${esc(t('Ask chat.flisk.si: it searches, reads the sources and answers “{q}” with citations.', { q }))}</small></span></a>`;

// ---- the AI overview box (results page, All tab) ----
// It opens /api/overview as Server-Sent Events: a "thinking" list of steps, then the answer as it is written, with
// [n] citations that link to the sources. The results under it are already on the page and never wait for it.
const OV_CSS = `
.ov{border-radius:18px;padding:16px 18px 12px;margin:0 0 26px;background:#f8fafd;border:1px solid #e8eef7;position:relative}
.ovh{display:flex;align-items:center;gap:8px;font-weight:600;font-size:15px;color:#1f2328}
.ovh .sp{color:#4f46e5;display:inline-grid}.ov.busy .ovh .sp svg{animation:pulse 1.4s ease-in-out infinite}
@keyframes pulse{50%{transform:scale(.8) rotate(20deg);opacity:.6}}
.ovh .st{font-weight:400;font-size:13px;background:linear-gradient(90deg,#5f6368 0%,#c4c7cc 50%,#5f6368 100%);background-size:200% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:shine 1.6s linear infinite}
.ov:not(.busy):not(.idle):not(.note) .ovh .st{display:none}.ov.idle .ovh .st,.ov.note .ovh .st{background:none;animation:none;color:#5f6368}
@keyframes shine{to{background-position:-200% 0}}
.steps{list-style:none;margin:10px 0 0;padding:0;font-size:13px;color:#5f6368}
.steps li{display:flex;align-items:center;gap:8px;padding:2px 0}.steps li i{width:14px;height:14px;border-radius:50%;border:2px solid #c7d2fe;border-top-color:#4f46e5;animation:rot .8s linear infinite;flex:none}
.steps li.ok i{animation:none;border:0;background:#4f46e5;-webkit-mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z'/%3E%3C/svg%3E") center/14px no-repeat;mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z'/%3E%3C/svg%3E") center/14px no-repeat}
.ov.has .steps{display:none}
@keyframes rot{to{transform:rotate(360deg)}}
.ovt{font-size:15px;line-height:1.6;color:#1f2328;margin-top:8px;overflow:hidden}.ovt p{margin:0 0 8px}.ovt ul{margin:0 0 8px;padding-left:20px}.ovt li{margin:2px 0}
.ovt b{background:#e0e7ff;border-radius:3px;padding:0 2px;font-weight:600}
.ov.long:not(.open) .ovt{max-height:11.5em;-webkit-mask:linear-gradient(#000 70%,transparent);mask:linear-gradient(#000 70%,transparent)}
.cite{display:inline-flex;align-items:center;gap:3px;vertical-align:1px;margin:0 1px;padding:0 6px 0 3px;height:18px;border-radius:9px;background:#e8eaed;color:#3c4043;font-size:11px;font-weight:500;text-decoration:none}
.cite:hover{background:#dadce0;text-decoration:none}.cite img{width:12px;height:12px;border-radius:50%}
.caret{display:inline-block;width:7px;height:15px;background:#4f46e5;vertical-align:-2px;margin-left:2px;animation:blink 1s steps(2) infinite}
@keyframes blink{50%{opacity:0}}
.more{display:none;margin:4px 0 0;border:0;background:#e8eaed;border-radius:16px;padding:6px 14px;font:500 13px 'Flisk Sans',system-ui,sans-serif;cursor:pointer;color:#1f2328}.ov.long .more{display:inline-block}
.ovs{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}.ovs:empty{display:none}
.ovs a{display:inline-flex;align-items:center;gap:6px;max-width:220px;padding:5px 10px 5px 6px;border-radius:14px;background:#fff;border:1px solid #e8eaed;color:#3c4043;font-size:12px;text-decoration:none}
.ovs a span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ovs a:hover{border-color:#dadce0}.ovs img{width:16px;height:16px;border-radius:50%;flex:none}
.ovf{display:flex;justify-content:space-between;align-items:center;margin-top:10px;font-size:12px;color:#5f6368;gap:10px;flex-wrap:wrap}
.ovf a{display:inline-flex;align-items:center;gap:6px;color:#7c3aed;font-weight:500;font-size:13px}
.ov.err{display:none}
`;

const overviewBox = (q, chat, maps) => `<section class="ov busy" id="ov" aria-live="polite"><div class="ovh"><span class="sp">${ICON.sparkle(20)}</span>${t('AI overview')} <span class="st">${t('Thinking…')}</span></div><ul class="steps"></ul><div class="ovt"></div><button class="more" type="button">${t('Show more')}</button><div class="ovs"></div><div class="ovf"><span>${t('AI can make mistakes. Check the sources.')}</span><a href="${esc(chatLink(chat, q))}">${ICON.sparkle(16)}${t('Ask a follow-up on chat.flisk.si')}</a></div></section>
<script>(()=>{const box=document.getElementById('ov'),steps=box.querySelector('.steps'),out=box.querySelector('.ovt'),chips=box.querySelector('.ovs'),more=box.querySelector('.more');
const MAPS=${jsonScript(maps)};let src=[],text='',done=false;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const fav=h=>'https://icons.duckduckgo.com/ip3/'+encodeURIComponent(h)+'.ico';
const href=s=>s.kind==='place'?MAPS+'/?place='+s.lat+','+s.lon+'&name='+encodeURIComponent(s.title):s.url;
const cite=n=>{const s=src[n-1];if(!s)return '';return '<a class="cite" href="'+esc(href(s))+'" title="'+esc(s.title)+'" rel="noopener"><img alt="" src="'+esc(fav(s.host))+'">'+n+'</a>'};
function md(t){const lines=esc(t).split(/\\n+/);let h='',list=false;
for(const l of lines){const li=/^\\s*[-*•]\\s+(.*)/.exec(l);if(li){if(!list){h+='<ul>';list=true}h+='<li>'+inline(li[1])+'</li>'}else if(l.trim()){if(list){h+='</ul>';list=false}h+='<p>'+inline(l)+'</p>'}}
return h+(list?'</ul>':'')}
function inline(s){return s.replace(/\\*\\*([^*]+)\\*\\*/g,'<b>$1</b>').replace(/\\[(\\d{1,2})\\]/g,(m,n)=>cite(+n)||m)}
function draw(){out.innerHTML=md(text)+(done?'':'<span class="caret"></span>');box.classList.toggle('long',out.scrollHeight>230)}
const STEPS=${jsonScript({ s: t('Searching the web'), w: t('Writing the overview'), r: t('Reading {n} sources'), r1: t('Reading 1 source') })};
const tr=x=>{if(x==='Searching the web')return STEPS.s;if(x==='Writing the overview')return STEPS.w;const m=/^Reading (\\d+) source/.exec(x);return m?(m[1]==='1'?STEPS.r1:STEPS.r.replace('{n}',m[1])):x};
function step(t){const last=steps.lastElementChild;if(last)last.classList.add('ok');const li=document.createElement('li');li.innerHTML='<i></i>'+esc(tr(t));steps.appendChild(li)}
more.onclick=()=>{box.classList.add('open');more.remove()};
const Q=encodeURIComponent(${jsonScript(q)}),MSG=${jsonScript({ gen: t('Generate AI overview'), quota: t('The free AI allowance for today is used up. It comes back at 00:00 UTC.'), none: t('The AI overview did not come this time.') })};
// First look at what is kept (free). A new overview spends the account's daily free AI allowance, so it starts on a click.
function start(cached){const es=new EventSource('/api/overview?q='+Q+(cached?'&cached=1':''));
es.addEventListener('idle',()=>{es.close();box.classList.remove('busy');box.classList.add('idle');box.querySelector('.st').innerHTML='<button class="gen" type="button">'+esc(MSG.gen)+'</button>';box.querySelector('.gen').onclick=()=>{box.classList.remove('idle');box.classList.add('busy');box.querySelector('.st').textContent='';start(false)}});
es.addEventListener('step',e=>step(JSON.parse(e.data).text));
es.addEventListener('sources',e=>{src=JSON.parse(e.data);chips.innerHTML=src.map(s=>'<a href="'+esc(href(s))+'" rel="noopener" title="'+esc(s.title)+'"><img alt="" src="'+esc(fav(s.host))+'"><span>'+esc(s.title)+'</span></a>').join('')});
es.addEventListener('delta',e=>{if(!text){box.classList.add('has')}text+=JSON.parse(e.data).t;draw()});
es.addEventListener('final',e=>{text=JSON.parse(e.data).t;draw()});
es.addEventListener('done',()=>{done=true;box.classList.remove('busy');draw();es.close()});
es.addEventListener('error',e=>{es.close();let said=false;if(e.data){try{const m=JSON.parse(e.data).message;if(m){box.querySelector('.st').textContent=m==='quota'?MSG.quota:m;said=true}}catch(_){}}
// A reason ("the free allowance is used up") stays on screen; with none, the empty box goes away.
if(!text&&said){box.classList.remove('busy');box.classList.add('note')}else if(!text){box.classList.add('err')}else{done=true;box.classList.remove('busy');draw()}})}
start(true);
})();</script>`;

// Extra sections from our own sites: images, the library, videos and the games catalog. A section with nothing in it is left out.
const moreSections = (more = {}, q = '') => {
  const q2 = encodeURIComponent(q);
  const mins = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const sec = (title, body) => `<section class="more-sec" aria-label="${esc(title)}"><h2>${esc(title)}</h2>${body}</section>`;
  const parts = [];
  if (more.images?.length) parts.push(sec(t('Images'), `<div class="imgs">${more.images.map((i) => `<a href="${esc(i.href)}" rel="noopener" title="${esc(i.title)}"><img src="${esc(i.src)}" alt="${esc(i.title)}" loading="lazy"></a>`).join('')}</div>`));
  if (more.videos?.length) parts.push(sec(t('Videos'), `<div class="tiles">${more.videos.map((v) => `<a class="tile" href="${esc(v.url)}" rel="noopener">${v.thumb ? `<img src="${esc(v.thumb)}" alt="" loading="lazy">` : ''}<b>${esc(v.title)}</b><small>${esc([v.channel, v.duration ? mins(v.duration) : ''].filter(Boolean).join(' · '))}</small></a>`).join('')}</div>`));
  if (more.library?.length) parts.push(sec(t('Library'), more.library.map((l) => `<a class="lib" href="${esc(l.url)}" rel="noopener">${l.thumb ? `<img src="${esc(l.thumb)}" alt="" loading="lazy">` : ''}<span><b>${esc(l.title)}</b><small>${esc(l.text)}</small></span></a>`).join('')));
  if (more.games?.length) parts.push(sec(t('Games'), `<div class="tiles">${more.games.map((g) => `<a class="tile" href="${esc(g.url)}" rel="noopener">${g.thumb ? `<img src="${esc(g.thumb)}" alt="" loading="lazy">` : ''}<b>${esc(g.title)}</b><small>${esc(g.category)}</small></a>`).join('')}</div>`));
  return parts.join('');
};

export function resultsPage({ q, tab, web, webError = '', places, more = {}, slow = false, shownFor = '', tile, chat, maps, lang = 'en', explicit = false, isIn = false }) {
  setLang(lang, explicit);
  const tabKey = TABS.some(([k]) => k === tab) ? tab : 'all';
  const tabs = `<nav class="tabs" aria-label="${esc(t('Result types'))}">${TABS.map(([k, label, icon]) => {
    const href = `${resultsPath(q, k)}${langQ()}`;
    return `<a href="${esc(href)}"${k === tabKey ? ' class="on" aria-current="page"' : ''}>${icon}${t(label)}</a>`;
  }).join('')}<a href="${esc(mapsSearchLink(maps, q))}">${ICON.map(16)}${t('Maps')}</a><a class="adv" href="${esc(chatLink(chat, q))}">${ICON.sparkle(16)}${t('Advanced')}</a></nav>`;
  const heading = `<h1 class="sr-only">${esc(t('Results for “{q}”', { q }))}</h1>`;
  // Places ran out of time: say so, with a retry, so a cold lookup is not read as "nothing found".
  const retry = slow ? `<p class="empty">${t('Places are slow to load. {link}, it is usually quick the second time.', { link: `<a href="${resultsPath(q, tabKey)}${langQ()}">${esc(t('Try again'))}</a>` })}</p>` : '';
  const note = shownFor ? `<p class="empty">${esc(t('No web results for “{q}”.', { q }))} <b>${esc(t('Showing results for “{q}”.', { q: shownFor }))}</b></p>` : '';
  // Pages that answer only the first word (markFirstWordOnly in web.js): left out where the map already answers, with a link to
  // see them; where nothing else fills the page they stay, under a line that says what they are.
  const word = web.find((r) => r.matchesOnly)?.matchesOnly;
  const hide = Boolean(word) && tabKey === 'all' && places.length > 0;
  const full = web.filter((r) => !r.matchesOnly);
  const shown = hide ? full : web;
  const line = !word ? '' : hide
    ? `<p class="empty">${t('Pages that match only “{w}” are left out. {link}', { w: esc(word), link: `<a href="${resultsPath(q, 'web')}${langQ()}">${esc(t('Show them'))}</a>` })}</p>`
    : `<p class="empty">${esc(t('These pages match only “{w}”, not the whole search.', { w: word }))}</p>`;
  const webList = web.length
    ? note + full.map(webResult).join('') + line + (hide ? '' : web.filter((r) => r.matchesOnly).map(webResult).join(''))
    : webError === 'upstream_unavailable'
      ? `<p class="empty">${t('<b>Search sources are not answering right now.</b> {link} — the query itself is fine.', { link: `<a href="${resultsPath(q, tabKey)}${langQ()}">${esc(t('Try again'))}</a>` })}</p>`
      : `<p class="empty"><b>${esc(t('No web results for “{q}”.', { q }))}</b> ${t('Try other words, or ask {link}.', { link: `<a href="${esc(chatLink(chat, q))}">${esc(t('Advanced search'))}</a>` })}</p>`;
  let main;
  if (tabKey === 'places') {
    main = `<main class="res one"><div>${places.length ? placesCard({ q, places, maps, tile, limit: 20 }) : `${retry || `<p class="empty"><b>${esc(t('No places found for “{q}”.', { q }))}</b></p>`}`}</div></main>`;
  } else if (MORE_TABS.includes(tabKey)) {
    const body = more[tabKey]?.length ? moreSections({ [tabKey]: more[tabKey] }, q) : `<p class="empty"><b>${esc(t('Nothing found for “{q}”.', { q }))}</b></p>`;
    main = `<main class="res one"><div>${body}${askCard(chat, q)}</div></main>`;
  } else if (tabKey === 'web') {
    main = `<main class="res one"><div><p class="meta">${t.count('result', shown.length)}</p>${webList}${askCard(chat, q)}</div></main>`;
  } else if (hide && !full.length) {
    // The map is the whole answer: it takes the main column, not a card beside an empty one.
    main = `<main class="res one"><div>${overviewBox(q, chat, maps)}<p class="meta">${t.count('place', places.length)}</p>${placesCard({ q, places, maps, tile, limit: 20 })}${moreSections({ images: more.images }, q)}${webList}${moreSections({ videos: more.videos, library: more.library, games: more.games }, q)}${askCard(chat, q)}</div></main>`;
  } else {
    main = `<main class="res${places.length ? '' : ' one'}"><div>${full.length || places.length ? overviewBox(q, chat, maps) : ''}<p class="meta">${t.count('web', shown.length)}${places.length ? `, ${t.count('place', places.length)}` : ''}</p>${retry}${moreSections({ images: more.images }, q)}${webList}${moreSections({ videos: more.videos, library: more.library, games: more.games }, q)}</div>${places.length ? `<aside>${placesCard({ q, places, maps, tile })}${askCard(chat, q)}</aside>` : ''}</main>`;
    if (!places.length) main = main.replace('</div></main>', `${askCard(chat, q)}</div></main>`);
  }
  return shell(t.lang, `${q} - search.flisk.si`, `<header class="top"><a class="logo" href="/" aria-label="search.flisk">${ICON.search(24)}<b>search<span>.</span>flisk</b></a>${searchBox(q, chat)}${cabinetLinks(isIn)}${langPill((l) => `${resultsPath(q, tabKey)}&lang=${l}`)}</header>${tabs}${heading}${main}${ADV_SCRIPT(chat)}`, { extraHead: REFERRER_ORIGIN, topic: topicOf(q) });
}

// ---- /embed: the mini search bar inside maps.flisk.si ----
// It talks to the map with postMessage, only to the maps origin:
//   embed -> map  {source:'flisk-search', type:'place', place} | {type:'height', h} | {type:'clear'}
//   map -> embed  {source:'flisk-maps', type:'center', lat, lon} | {type:'set', q}
const EMBED_CSS = `
html,body{background:transparent}body{padding:0;font-size:14px}
.box{height:48px;padding:0 6px;border-radius:24px;border:0;box-shadow:0 2px 6px rgba(60,64,67,.3)}.box:focus-within{box-shadow:0 2px 10px rgba(60,64,67,.35)}
.drop{margin-top:6px;background:#fff;border-radius:16px;box-shadow:0 2px 8px rgba(60,64,67,.3);overflow:hidden;display:none}.drop.on{display:block}
.it{display:flex;gap:12px;align-items:flex-start;padding:10px 16px;cursor:pointer;color:inherit;text-decoration:none;border:0;background:none;width:100%;text-align:left;font:inherit}
.it:hover,.it.sel{background:#f1f3f4;text-decoration:none}.it .i{color:#5f6368;flex:none;margin-top:1px}.it .i.p{color:#ea4335}
.it b{font-weight:500;display:block;color:#202124}.it small{color:#5f6368;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:260px}
.it img{width:18px;height:18px;border-radius:4px;flex:none;margin-top:1px}
.hd{font-size:12px;color:#5f6368;padding:8px 16px 2px;text-transform:uppercase;letter-spacing:.04em}
.ft{display:flex;border-top:1px solid #f1f3f4}.ft a{flex:1;display:flex;gap:6px;align-items:center;justify-content:center;padding:10px;font-size:13px;font-weight:500}.ft a+a{border-left:1px solid #f1f3f4}.ft a.adv{color:#7c3aed}
.msg{padding:12px 16px;color:#5f6368}
.say{margin-top:6px;padding:10px 16px;background:#fff;border-radius:16px;box-shadow:0 2px 8px rgba(60,64,67,.3);color:#3c4043}
`;

export function embedPage({ q = '', chat, maps, self, lang = '' }) {
  setLang(lang || 'en', false); // the map says which language it speaks (?lang=)
  const cfg = { chat, maps, self, q, lang }; // a link to the results keeps that language, English too: the map's cookie is not ours to read
  const words = Object.fromEntries(['Places', 'Web', 'All results', 'Advanced search', 'Press Enter to search the web too', 'Searching…', 'Search is down, try again', 'Nothing found', 'Search failed, try again'].map((k) => [k, t(k)]));
  const script = `<script>(()=>{const C=${jsonScript(cfg)},W=${jsonScript(words)};const $=s=>document.querySelector(s);const inp=$('input'),drop=$('.drop'),adv=$('[data-adv]'),clr=$('[data-clear]');
const framed=window.parent!==window;let center=null,items=[],sel=-1,timer=0,seq=0;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const send=m=>{if(framed)window.parent.postMessage(Object.assign({source:'flisk-search'},m),C.maps)};
const height=()=>send({type:'height',h:Math.ceil(document.documentElement.getBoundingClientRect().height)});
new ResizeObserver(height).observe(document.body);
const pin='${ICON.pin(18).replace(/'/g, "\\'")}',srch='${ICON.search(18).replace(/'/g, "\\'")}',spark='${ICON.sparkle(16).replace(/'/g, "\\'")}',mapi='${ICON.map(16).replace(/'/g, "\\'")}';
const fav=u=>{try{return 'https://icons.duckduckgo.com/ip3/'+new URL(u).hostname+'.ico'}catch(e){return ''}};
const mapsLink=p=>C.maps+'/?place='+p.lat+','+p.lon+'&name='+encodeURIComponent(p.name)+(p.address?'&address='+encodeURIComponent(p.address):'');
const chatLink=q=>C.chat+'/?mode=search'+(q?'&q='+encodeURIComponent(q):'');
const sync=()=>{const q=inp.value.trim();adv.href=chatLink(q);clr.style.display=q?'':'none'};
function render(places,web,q,note){items=[];sel=-1;let h='';
if(places.length){h+='<div class="hd">'+esc(W.Places)+'</div>';places.forEach(p=>{items.push({kind:'place',p});h+='<button class="it" data-i="'+(items.length-1)+'"><span class="i p">'+pin+'</span><span><b>'+esc(p.name)+'</b><small>'+esc([p.kind,p.address].filter(Boolean).join(' · '))+'</small></span></button>'})}
if(web.length){h+='<div class="hd">'+esc(W.Web)+'</div>';web.forEach(r=>{items.push({kind:'web',r});h+='<a class="it" target="_blank" rel="noopener" href="'+esc(r.url)+'" data-i="'+(items.length-1)+'"><img alt="" src="'+esc(fav(r.url))+'"><span><b>'+esc(r.title)+'</b><small>'+esc(r.url)+'</small></span></a>'})}
if(note)h+='<div class="msg">'+esc(note)+'</div>';
if(q)h+='<div class="ft"><a target="_blank" rel="noopener" href="'+esc(C.self+'/?q='+encodeURIComponent(q)+(C.lang?'&lang='+C.lang:''))+'">'+srch+esc(W['All results'])+'</a><a class="adv" target="_blank" rel="noopener" href="'+esc(chatLink(q))+'">'+spark+esc(W['Advanced search'])+'</a></div>';
drop.innerHTML=h;drop.classList.toggle('on',!!h)}
const near=()=>center?'&lat='+center.lat+'&lon='+center.lon:'';
async function suggest(){const q=inp.value.trim(),my=++seq;if(!q){render([],[],'');return}
try{const r=await fetch('/api/places?q='+encodeURIComponent(q)+near());const j=await r.json();if(my!==seq)return;render(j.places||[],[],q,(j.places||[]).length?'':W['Press Enter to search the web too'])}catch(e){}}
async function full(pick){const q=inp.value.trim(),my=++seq;if(!q)return;render([],[],q,W['Searching…']);
try{const r=await fetch('/api/search?q='+encodeURIComponent(q)+near());const j=await r.json();if(my!==seq)return;const pl=j.places||[];render(pl,(j.web||[]).slice(0,3),q,pl.length||(j.web||[]).length?'':(j.error==='upstream_unavailable'?W['Search is down, try again']:W['Nothing found']));if(pick&&pl.length)choose({kind:'place',p:pl[0]})}catch(e){render([],[],q,W['Search failed, try again'])}}
function choose(it,close=true){if(it.kind!=='place')return;inp.value=it.p.name;sync();if(framed)send({type:'place',place:it.p});else window.open(mapsLink(it.p),'_blank','noopener');if(close){drop.classList.remove('on')}}
inp.addEventListener('input',()=>{sync();clearTimeout(timer);timer=setTimeout(suggest,220)});
inp.addEventListener('focus',()=>{if(drop.innerHTML)drop.classList.add('on')});
inp.addEventListener('keydown',e=>{const els=[...drop.querySelectorAll('[data-i]')];
if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(!els.length)return;sel=(sel+(e.key==='ArrowDown'?1:-1)+els.length)%els.length;els.forEach((x,i)=>x.classList.toggle('sel',i===sel));return}
if(e.key==='Escape'){drop.classList.remove('on');return}
if(e.key==='Enter'){e.preventDefault();if(sel>=0&&els[sel]){els[sel].click();return}full(true)}});
drop.addEventListener('click',e=>{const b=e.target.closest('button[data-i]');if(b)choose(items[+b.dataset.i])});
$('form').addEventListener('submit',e=>{e.preventDefault();full(true)});
clr.addEventListener('click',()=>{inp.value='';sync();render([],[],'');send({type:'clear'});inp.focus()});
document.addEventListener('click',e=>{if(!e.target.closest('.wrap'))drop.classList.remove('on')});
window.addEventListener('message',e=>{if(e.origin!==C.maps||!e.data||e.data.source!=='flisk-maps')return;const d=e.data;
if(d.type==='center'&&Number.isFinite(d.lat)&&Number.isFinite(d.lon))center={lat:Math.round(d.lat*100)/100,lon:Math.round(d.lon*100)/100};
if(d.type==='set'&&typeof d.q==='string'){inp.value=d.q.slice(0,200);sync();full(false)}});
sync();if(C.q){inp.value=C.q;sync();full(true)}height();})();</script>`;
  return shell(
    t.lang,
    'search.flisk.si',
    `<div class="wrap"><form class="box" action="${esc(self)}/" target="_blank" role="search"><span class="ib" aria-hidden="true">${ICON.search(20)}</span><input name="q" aria-label="${esc(t('Search Maps'))}" placeholder="${esc(t('Search maps.flisk.si'))}" autocomplete="off" enterkeyhint="search"><button type="button" class="ib" data-clear aria-label="${esc(t('Clear'))}" style="display:none">${ICON.x(18)}</button>${mic('#say')}<a class="ib adv" target="_blank" rel="noopener" href="${esc(chatLink(chat, q))}" title="${esc(t('Advanced search with chat.flisk.si'))}" aria-label="${esc(t('Advanced search with chat.flisk.si'))}" data-adv>${ICON.sparkle(20)}</a></form><div class="say" id="say" hidden></div><div class="drop" role="listbox"></div></div>${script}`,
    // Not counted: somebody who opens Maps did not come to Search (docs/adr/0006).
    { bar: false, count: false, extraHead: `<style>${EMBED_CSS}</style>` },
  );
}

/** /bot: for the owner of a site who found our robot in the logs. In English, as every robot's page. */
export const botPage = (bot) => {
  setLang('en', false);
  return shell('en', `${bot}: the robot of Flisk Search`, `<header class="top"><a class="logo" href="/">${ICON.search(26)}<b>search<span>.</span>flisk</b></a></header>
<main class="bot"><h1>${esc(bot)}</h1>
<p>This robot opens a page when somebody who uses the <a href="/llms.txt">Flisk Search API</a> asks for its text. It keeps no copy of that page.</p>
<p>It also reads the sites in the index of Flisk Search, which are Flisk's own, apps on Flisk Ship whose owner lets Search find them, and sites that somebody added after showing that the site is theirs. Of a page there it keeps the title, the description, the first 8,000 characters of text, the language and the date.</p>
<h2>What it does on your site</h2>
<ul><li>It reads <code>robots.txt</code> first and obeys it. It remembers the file for an hour.</li><li>It opens no pictures, styles or scripts.</li><li>For the index it reads at most one page a second and 100 pages of a site, once a week. A page that says <code>noindex</code>, or that names another address as its <code>canonical</code> one, stays out. A page that is gone leaves the index at the next reading.</li><li>It calls itself <code>${esc(bot)}/1.0</code>.</li></ul>
<h2>Add your own site</h2>
<p>In the <a href="/console/sites">cabinet of Flisk Search</a> you add a site, see its pages and why one is left out, have a page read again, or take it out.</p>
<h2>How to keep it out</h2>
<pre>User-agent: ${esc(bot)}\nDisallow: /</pre>
<p>A result that misleads people? Press Report under it. Something else wrong? <a href="https://github.com/flisk-sh/search/issues">Tell us on GitHub</a>.</p></main>
<style>.bot{max-width:680px;margin:0 auto;padding:32px 24px 64px;line-height:1.6}.bot h2{font-size:1.15rem;margin:28px 0 8px}.bot li{margin:6px 0}.bot pre{background:#f1f3f4;border-radius:10px;padding:14px 16px;overflow:auto;font-size:.95rem}.bot a{text-decoration:underline}</style>`);
};
