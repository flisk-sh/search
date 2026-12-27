// Our own sites, the first ones in the index (docs/adr/0008, P0). Not here: Jobs, Library, Videos, Pages and Voto show what other people wrote, and
// Founder and Helpdock have nothing to read without signing in or are paused.
const NAMES = ['analytics', 'bot', 'browser', 'build', 'chat', 'cilytics', 'citable', 'cmd', 'code', 'control', 'diagram', 'eol-check', 'fleet', 'games', 'gardener', 'gel', 'grow', 'host', 'inference', 'learn', 'link-preview', 'mail-score', 'maps', 'mcps', 'os', 'pin-check', 'platform', 'ranker', 'readme', 'real-package', 'roadmap', 'run-my-agents', 'search', 'ship', 'studio', 'tools', 'traces', 'translate', 'websites'];
export const OWN_SITES = ['https://flisk.si/', 'https://flisk.sh/', ...NAMES.map((n) => `https://${n}.flisk.si/`)];
