// A search becomes one word of a list, or nothing (src/topics.js, docs/adr/0004). The bad examples are unpleasant on purpose.
import { expect, test } from 'bun:test';
import { resultsPage, homePage } from '../src/page.js';
import { TOPICS, topicOf } from '../src/topics.js';

// What flisk-sh/analytics takes from this site (its src/topics.js). It drops every other word.
const TAKEN = ['ai', 'animals', 'art', 'books', 'buildings', 'cars', 'city', 'computers', 'films', 'food', 'games', 'history', 'machines', 'maths', 'music', 'nature', 'plants', 'science', 'sea', 'space', 'sport', 'travel', 'weather'];

test('a search is one general word', () => {
  for (const [q, topic] of [['best pasta recipe', 'food'], ['planets in the solar system', 'space'], ['python list sort', 'computers'], ['Рецепт борщу', 'food'], ['música guitarra', 'music'], ['weather amsterdam', 'weather'], ['warsaw hotels', 'travel'], ['अंतरिक्ष', 'space'], ['PLANET', 'space']]) expect([q, topicOf(q)]).toEqual([q, topic]);
  expect(TOPICS.filter((t) => !TAKEN.includes(t))).toEqual([]);
});

test('nothing for what is private, also when another word would match', () => {
  for (const q of ['breast cancer recipes', 'depression music', 'hiv test hotel', 'suicide forest', 'am i pregnant recipe', 'krebs rezepte', 'рак рецепт', 'беременность книга', 'депресія музика', 'embarazo receta', 'سرطان وصفة', 'कैंसर रेसिपी',
    'muslim recipes', 'church music', 'trump golf games', 'war history', 'politik geschichte', 'porn movies', 'sex games', 'gay films', 'nude painting', 'kill animals', 'bomb recipe', 'cocaine drug song', 'casino games', 'divorce book', 'debt music']) expect([q, topicOf(q)]).toEqual([q, '']);
});

test('nothing for what can be about one person, a draw, or what the list does not know', () => {
  for (const q of ['', null, 'jane doe', 'john@example.com guitar', '@jane music', '+31 6 12345678 pizza', 'example.com recipes', 'https://x.example/song', 'book hotel', 'xqzt', 'constructor', '__proto__', `recipe ${'a '.repeat(60)}`, 'one two three four five six seven eight nine ten recipe']) expect([q, topicOf(q)]).toEqual([q, '']);
});

const o = { chat: 'https://chat.flisk.si', maps: 'https://maps.flisk.si', self: 'https://search.flisk.si' };
const page = (q) => resultsPage({ q, tab: 'all', web: [], places: [], tile: null, ...o });
test('the page has the word and nothing else about it, and a page without one has no mark', () => {
  expect(page('best pasta recipe')).toContain('<html lang="en" data-flisk-topic="food">');
  expect(page('jane doe')).not.toContain('data-flisk-topic');
  expect(page('"><b> recipe')).toContain('data-flisk-topic="food"');
  expect(homePage({ ...o, lang: 'en' })).not.toContain('data-flisk-topic');
});
