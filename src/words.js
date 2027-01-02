// The words of a question that say something about its topic. Shared by web.js and ranker.js (kept apart so they do not import each other).

// Words that say nothing about the topic ("latest", "how", "the"): they never count as a match.
export const GENERIC = new Set('the and for with from about what who whom when where why how which that this are was were has have had can will would should could does did into over latest new newest best top news today now current recent in at on of to by near nearby around me my is be it as or do if we up so no an us you your i am he she they them his her its tell give show find'.split(' '));
export const topicWords = (q) => [...new Set(String(q).toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [])].filter((w) => !GENERIC.has(w));
// What somebody wants to do with a product, so never its name.
export const HOW = new Set('install installation setup configure download docs documentation guide tutorial cli'.split(' '));
export const subjectWords = (q) => topicWords(q).filter((w) => !HOW.has(w));
