// The frame of one screen: a coloured top with where you are, its title and its actions, then the content, and an optional panel at the side.
// The top scrolls away and the bar under it stays (docs/adr/0006-a-coloured-opening.md).
//   wide (over 1024)   content | panel
//   narrow             the panel opens as a sheet from the bottom
//   phone (under 768)  the menu is a drawer (AppShell does that)
import type { ReactNode } from 'react';
import { BottomSheet } from '@astryxdesign/core/BottomSheet';
import { BreadcrumbItem, Breadcrumbs } from '@astryxdesign/core/Breadcrumbs';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutPanel } from '@astryxdesign/core/Layout';
import { ResizeHandle, useResizable } from '@astryxdesign/core/Resizable';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Heading } from '@astryxdesign/core/Text';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { useHere, useTitle } from './here.ts';
import { Bar, Body, Sheet, Top } from './Show.tsx';

export interface PagePanel { title: string; isOpen: boolean; onClose: () => void; children: ReactNode }

export interface PageProps {
  title: string;
  about?: string;
  /** The way back up: [{ label: 'Projects', to: '/projects' }]. The page itself is added. */
  trail?: { label: string; to: string }[];
  /** The page of one thing itself: the tile shows the letters of its name, as its card does, and not the picture of the menu. */
  isThing?: boolean;
  /** The Flisk service that does the work of this page, with its picture as in the menu: { name: 'Flisk Ship', picture: 'ship' }. */
  from?: { name: string; picture: string };
  /** Next to the title: a status, a label. */
  mark?: ReactNode;
  /** At most one primary button. */
  actions?: ReactNode;
  /** Under the title and always in view: tabs, search, filters. */
  bar?: ReactNode;
  /** Tables and charts take the room there is; text, forms and settings are easier to read when they are narrow. `wide` is for cards (Show.tsx). */
  width?: 'full' | 'wide' | 'mixed' | 'text';
  /** The content takes all the room, to the edges: a <Window>. */
  isFilled?: boolean;
  panel?: PagePanel;
  children: ReactNode;
}

function Panel({ title, onClose, children }: Omit<PagePanel, 'isOpen'>) {
  return (
    <VStack gap={4}>
      <HStack gap={2} vAlign="center">
        <StackItem size="fill"><Heading level={2}>{title}</Heading></StackItem>
        <IconButton label="Close" tooltip="Close" variant="ghost" size="sm" icon={<Icon icon="close" size="sm" />} onClick={onClose} />
      </HStack>
      {children}
    </VStack>
  );
}

export function Page({ title, about, isThing = false, from, trail, mark, actions, bar, width = 'full', isFilled = false, panel, children }: PageProps) {
  useTitle(title);
  const here = useHere();
  const isNarrow = useMediaQuery('(max-width: 1024px)');
  const side = useResizable({ defaultSize: 380, minSize: 320, maxSize: 520 });
  const inside = panel && <Panel title={panel.title} onClose={panel.onClose}>{panel.children}</Panel>;
  const way = trail && <Breadcrumbs>{trail.map((t) => <BreadcrumbItem key={t.to} href={t.to}>{t.label}</BreadcrumbItem>)}<BreadcrumbItem isCurrent>{title}</BreadcrumbItem></Breadcrumbs>;
  const top = <><Top title={title} about={about} from={from?.name} mark={mark} actions={actions} trail={way} picture={isThing ? undefined : from?.picture ?? here.picture} />{bar && <Bar>{bar}</Bar>}</>;
  return (
    <>
      <Layout height="fill" header={isFilled ? <Sheet isTop>{top}</Sheet> : undefined}
        content={<LayoutContent padding={0}>{isFilled ? children : <Sheet>{top}<Body width={width}>{children}</Body></Sheet>}</LayoutContent>}
        end={panel?.isOpen && !isNarrow ? (
          <>
            <ResizeHandle isReversed hasDivider resizable={side.props} label="Resize the panel" />
            <LayoutPanel width={side.size} padding={5} role="complementary" label={panel.title}>{inside}</LayoutPanel>
          </>
        ) : undefined} />
      {panel && isNarrow && <BottomSheet isOpen={panel.isOpen} onOpenChange={(o) => { if (!o) panel.onClose(); }} label={panel.title} padding={4}>{inside}</BottomSheet>}
    </>
  );
}
