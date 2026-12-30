// The cabinet of Flisk Search: its name, its menu and its screens. The frame around them is the kit (../docs/adr/0007).
import { lazy } from 'react';
import { ChartBarIcon, CodeBracketIcon, DocumentTextIcon, GlobeAltIcon, KeyIcon, MagnifyingGlassIcon, ShieldCheckIcon } from '@heroicons/react/24/outline';
import { ChartBarIcon as ChartSolid, GlobeAltIcon as GlobeSolid, KeyIcon as KeySolid, MagnifyingGlassIcon as SearchSolid } from '@heroicons/react/24/solid';
import { definePortal, type MenuItem } from './kit/config.ts';
import { useMenu } from './src/menu.ts';

export const ROWS: MenuItem[] = [
  { label: 'Try it', to: '/console', icon: MagnifyingGlassIcon, selectedIcon: SearchSolid, picture: 'search' },
  { label: 'Sites', to: '/console/sites', icon: GlobeAltIcon, selectedIcon: GlobeSolid, picture: 'host' },
  { label: 'Keys', to: '/console/keys', icon: KeyIcon, selectedIcon: KeySolid, picture: 'login' },
  { label: 'Usage', to: '/console/use', icon: ChartBarIcon, selectedIcon: ChartSolid, picture: 'flisk-analytics' },
];

export default definePortal({
  name: 'Flisk Search',
  slug: 'search',
  icon: MagnifyingGlassIcon,
  picture: 'search',
  color: 'cyan',
  // The rows come from useLive, so that each can say its answer.
  menu: [],
  // A new address also goes into ../src/cabinet.js, or the Worker answers it with "not found".
  screens: [
    { path: '/console', title: 'Try it', page: lazy(() => import('./src/pages/Try.tsx')), words: ['search', 'api', 'question', 'пошук', 'спробувати'] },
    { path: '/console/sites', title: 'Sites', page: lazy(() => import('./src/pages/Sites.tsx')), words: ['index', 'console', 'webmaster', 'sitemap', 'pages', 'сайти', 'індексація'], needsSignIn: true },
    { path: '/console/sites/:id', title: 'Site', page: lazy(() => import('./src/pages/Site.tsx')), isHidden: true, needsSignIn: true },
    { path: '/console/keys', title: 'Keys', page: lazy(() => import('./src/pages/Keys.tsx')), words: ['token', 'secret', 'api', 'ключі'], needsSignIn: true },
    { path: '/console/use', title: 'Usage', page: lazy(() => import('./src/pages/Use.tsx')), words: ['usage', 'limit', 'calls', 'використання', 'ліміт'], needsSignIn: true },
  ],
  links: [
    { label: 'API description', href: '/openapi.json', icon: DocumentTextIcon },
    { label: 'Source', href: 'https://github.com/flisk-sh/search', icon: CodeBracketIcon },
    { label: 'Privacy', href: 'https://flisk.si/privacy/', icon: ShieldCheckIcon },
    { label: 'Terms', href: 'https://flisk.si/terms/', icon: DocumentTextIcon },
  ],
  useLive: () => useMenu(ROWS),
});
