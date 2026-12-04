import { expect, test } from 'bun:test';
import { resultsPage } from '../src/page.js';

const page = () => resultsPage({ q: 'kiro install', tab: 'all', web: [{ title: 'Kiro', url: 'https://kiro.dev/', snippet: 'Kiro' }], places: [], chat: 'https://chat.flisk.si', maps: 'https://maps.flisk.si' });

// The "Generate AI overview" button and the "allowance used up" note live in .st. A rule that hid .st whenever the box was
// not busy hid both: the box showed only its title, and the overview could never be started.
test('the overview status (Generate button, quota note) is not hidden in the idle and note states', () => {
  const html = page();
  const hides = [...html.matchAll(/([^{}]*\.ovh \.st)\{display:none\}/g)].map((m) => m[1]);
  expect(hides.length).toBeGreaterThan(0);
  for (const sel of hides) {
    expect(sel).toContain(':not(.idle)');
    expect(sel).toContain(':not(.note)');
  }
});

test('an overview error with a reason keeps the box on screen with the reason', () => {
  const html = page();
  expect(html).toContain("box.classList.add('note')");
  expect(html).toContain('The free AI allowance for today is used up.');
});
