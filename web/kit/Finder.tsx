// Command or Ctrl + K: every screen of this portal, the other portals, and whatever a portal adds.
import { useMemo, useRef, type KeyboardEvent } from 'react';
import { CommandPalette, CommandPaletteInput } from '@astryxdesign/core/CommandPalette';
import { Icon, type IconType } from '@astryxdesign/core/Icon';
import { HStack, StackItem } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { createStaticSource } from '@astryxdesign/core/Typeahead';
import { ArrowTopRightOnSquareIcon, DocumentIcon } from '@heroicons/react/24/outline';
import type { Live, MenuItem, PortalConfig } from './config.ts';
import { FAMILY, useFamily, type Family } from './family.ts';
import { go } from './router.ts';

interface Found { id: string; label: string; auxiliaryData: { group: string; to: string; icon: IconType; words: string[]; about?: string } }

export function findables({ menu, screens, name }: PortalConfig, live: Live = {}, family: Family = FAMILY): Found[] {
  const icons = new Map<string, IconType>();
  const walk = (items: MenuItem[], parent?: IconType) => items.forEach((i) => {
    const icon = i.icon ?? parent;
    if (i.to && icon) icons.set(i.to, icon);
    walk(i.items ?? [], icon);
  });
  menu.forEach((s) => walk(s.items));
  return [
    ...screens.filter((s) => !s.isHidden && !s.path.includes(':')).map((s) => ({ id: s.path, label: s.title, auxiliaryData: { group: 'Pages', to: s.path, icon: icons.get(s.path) ?? DocumentIcon, words: s.words ?? [] } })),
    ...(live.find ?? []).map(({ id, label, group, to, icon, words = [], about }) => ({ id, label, auxiliaryData: { group, to, icon, words, about } })),
    ...[...family.portals, ...family.more].filter((f) => f.name !== name).map((f) => ({ id: f.href, label: f.name, auxiliaryData: { group: 'Flisk', to: f.href, icon: ArrowTopRightOnSquareIcon, words: [], about: f.about } })),
  ];
}

export function Finder({ config, live, isOpen, setIsOpen }: { config: PortalConfig; live: Live; isOpen: boolean; setIsOpen: (o: boolean) => void }) {
  const family = useFamily();
  const items = useMemo(() => findables(config, live, family), [config, live, family]);
  const first = useRef<string | null>(null);
  const source = useMemo(() => {
    const base = createStaticSource(items, { keywords: (i) => i.auxiliaryData.words });
    return {
      bootstrap: () => { first.current = null; return base.bootstrap(); },
      search: (query: string) => { const found = base.search(query); first.current = Array.isArray(found) ? found[0]?.id ?? null : null; return found; },
    };
  }, [items]);
  const open = (id: string) => {
    const to = items.find((i) => i.id === id)?.auxiliaryData.to;
    setIsOpen(false);
    if (to) { if (to.startsWith('/')) go(to); else window.open(to, '_blank', 'noopener'); }
  };
  // Enter opens the first result, without an arrow key first.
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing || !e.currentTarget.value || !first.current || e.currentTarget.getAttribute('aria-activedescendant')) return;
    e.preventDefault();
    open(first.current);
  };
  return (
    <CommandPalette label={`Search ${config.name}`} isOpen={isOpen} onOpenChange={setIsOpen} searchSource={source} onValueChange={open} input={<CommandPaletteInput label={`Search ${config.name}`} onKeyDown={onKeyDown} />}
      renderItem={(i) => (
        <HStack gap={3} vAlign="center" width="100%">
          <Icon icon={i.auxiliaryData.icon} size="sm" color="secondary" />
          <StackItem size="fill"><Text maxLines={1}>{i.label}</Text></StackItem>
          {i.auxiliaryData.about && <Text type="supporting" color="secondary" maxLines={1}>{i.auxiliaryData.about}</Text>}
        </HStack>
      )} />
  );
}
