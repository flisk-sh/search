// The menu, drawn as a sidebar or as a bar on top. Both come from the same list in portal.config.tsx.
import type { MouseEvent } from 'react';
import { useAppShellMobile } from '@astryxdesign/core/AppShell';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { NavIcon } from '@astryxdesign/core/NavIcon';
import { NavHeadingMenu, NavHeadingMenuItem } from '@astryxdesign/core/NavMenu';
import { Selector } from '@astryxdesign/core/Selector';
import { SideNav, SideNavHeading, SideNavItem, SideNavSection, useSideNavCollapse, useSideNavRenderMode } from '@astryxdesign/core/SideNav';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { TopNav, TopNavHeading, TopNavItem, TopNavMenu } from '@astryxdesign/core/TopNav';
import { ArrowRightStartOnRectangleIcon, ArrowsRightLeftIcon, ComputerDesktopIcon, MagnifyingGlassIcon, MoonIcon, PlusIcon, SunIcon, UserCircleIcon } from '@heroicons/react/24/outline';
import { pictureUrl, type Live, type MenuItem, type PortalConfig, type Scope } from './config.ts';
import { family } from './family.ts';
import { useLook, type Mode } from './look.tsx';
import { go } from './router.ts';
import { signInUrl, switchUrl, useSession } from './session.tsx';
import { PersonPicture } from './states.tsx';

/** A page inside a section keeps that section's item lit: /projects/42 lights "Projects". */
export const isOpen = (to: string | undefined, path: string) => Boolean(to) && (to === path || (to !== '/' && path.startsWith(`${to}/`)));
/** With /p/1 and /p/1/deploy in one list, only the closer one is lit. */
export const isLit = (to: string | undefined, path: string, list: MenuItem[]) => isOpen(to, path) && !list.some((o) => o.to !== to && o.to?.startsWith(`${to}/`) && isOpen(o.to, path));
const holds = (item: MenuItem, path: string): boolean => isOpen(item.to, path) || Boolean(item.items?.some((i) => holds(i, path)));

const mark = ({ count, status }: MenuItem) => (count ? <Badge label={count} /> : status ? <StatusDot variant={status.variant} label={status.label} /> : undefined);

const drawn = ({ label, icon, selectedIcon, picture }: MenuItem) => (picture
  ? { icon: <Avatar src={pictureUrl(picture)} alt="" name={label} shape="rounded" size={24} tooltip={false} aria-hidden="true" /> }
  : { icon, selectedIcon });

export function MenuItems({ items, path }: { items: MenuItem[]; path: string }) {
  return items.map((item) => (
    <SideNavItem key={item.to ?? item.label} label={item.label} href={item.to} size="lg" {...drawn(item)}
      isSelected={isLit(item.to, path, items) && !item.items?.some((i) => holds(i, path))} endContent={mark(item)}
      collapsible={item.items ? { defaultIsCollapsed: !holds(item, path) } : undefined}>
      {item.items && <MenuItems items={item.items} path={path} />}
    </SideNavItem>
  ));
}

const MODES: [Mode, string, typeof SunIcon][] = [['system', 'Same as my computer', ComputerDesktopIcon], ['light', 'Light', SunIcon], ['dark', 'Dark', MoonIcon]];

/** Appearance and the account, in one menu at the foot of the sidebar. */
export function Account({ live, isInBar = false }: { live: Live; isInBar?: boolean }) {
  const { mode, setMode } = useLook();
  const { who, signOut, hasSignIn } = useSession();
  if (who === undefined) return null;
  const label = who?.login ?? (hasSignIn ? 'Appearance and sign in' : 'Appearance');
  const picture = who ? <PersonPicture login={who.login} /> : <Icon icon={hasSignIn ? UserCircleIcon : SunIcon} size="sm" />;
  return (
    <DropdownMenu menuWidth={240} placement={isInBar ? 'below' : 'above'} alignment={isInBar ? 'end' : 'start'}
      hasChevron={false} button={{ label, variant: 'ghost', icon: picture, isIconOnly: true }}
      renderTrigger={isInBar ? undefined : (trigger) => <SideNavItem {...trigger} label={label} icon={picture} onClick={(e) => trigger.onClick(e as MouseEvent<HTMLElement>)} />}
      items={[
        { type: 'section', title: 'Appearance', items: MODES.map(([id, label, icon]) => ({ label: mode === id ? `${label} (now)` : label, icon, onClick: () => setMode(id) })) },
        ...(!hasSignIn ? [] : [{ type: 'section' as const, title: 'Account', items: who
          ? [
            { label: 'Flisk Account', icon: UserCircleIcon, onClick: () => { window.open('https://account.flisk.si/', '_blank', 'noopener'); } },
            { label: 'Switch account', icon: ArrowsRightLeftIcon, onClick: () => location.assign(switchUrl) },
            { label: 'Sign out', icon: ArrowRightStartOnRectangleIcon, onClick: () => { void signOut(); } },
            ...(live.account ?? []),
          ]
          : [{ label: 'Sign in with GitHub', icon: UserCircleIcon, onClick: () => location.assign(signInUrl()) }] }]),
      ]} />
  );
}

const Switcher = ({ name }: { name: string }) => (
  <NavHeadingMenu>
    {family.filter((f) => f.name !== name).map((f) => <NavHeadingMenuItem key={f.name} label={f.name} description={f.about} href={f.href} icon={f.icon} />)}
  </NavHeadingMenu>
);

const Mark = ({ config }: { config: PortalConfig }) => (config.picture
  ? <Avatar src={pictureUrl(config.picture)} alt="" name={config.name} shape="rounded" size={32} tooltip={false} aria-hidden="true" />
  : <NavIcon icon={<Icon icon={config.icon} size="sm" />} />);

/** The chosen thing the menu is about. A closed sidebar has no room for its name, so there it is chosen after opening the sidebar. */
function Choice({ scope: { label, placeholder, now, options } }: { scope: Scope }) {
  const { closeMobileNav } = useAppShellMobile();
  return (
    <Selector label={label} placeholder={placeholder} width="100%" size="lg" value={now} hasSearch={options.length > 8}
      options={options.map((o) => ({ value: o.to, label: o.label }))} onChange={(to) => { if (to && to !== now) { closeMobileNav(); go(to); } }} />
  );
}

/** The choice, the button and the search on top. A closed sidebar has room for icons only. */
function Top({ config, live, onSearch }: { config: PortalConfig; live: Live; onSearch: () => void }) {
  const { isCollapsed } = useSideNavCollapse();
  const { who } = useSession();
  const create = config.create?.needsSignIn && !who ? undefined : config.create;
  const search = <Icon icon={MagnifyingGlassIcon} size="sm" />;
  const plus = <Icon icon={PlusIcon} size="sm" />;
  if (isCollapsed) {
    return (
      <VStack gap={2} hAlign="center">
        {create && <IconButton label={create.label} tooltip={create.label} variant="primary" icon={plus} href={create.to} />}
        <IconButton label="Search" tooltip="Search" variant="ghost" icon={search} onClick={onSearch} />
      </VStack>
    );
  }
  return (
    <VStack gap={2}>
      {live.scope && <Choice scope={live.scope} />}
      {create
        ? (
          <HStack gap={2}>
            <StackItem size="fill"><Button label={create.label} variant="primary" width="100%" icon={plus} href={create.to} /></StackItem>
            <IconButton label="Search" tooltip="Search: Command or Ctrl + K" variant="secondary" icon={search} onClick={onSearch} />
          </HStack>
        )
        : <Button label="Search" variant="secondary" width="100%" icon={search} onClick={onSearch} tooltip="Command or Ctrl + K" />}
    </VStack>
  );
}

/** The bar on top of a phone and the drawer both draw footerIcons. The drawer has its own search button already. */
function BarSearch({ onSearch }: { onSearch: () => void }) {
  if (useSideNavRenderMode() === 'drawer') return null;
  return <IconButton label="Search" tooltip="Search" variant="ghost" icon={<Icon icon={MagnifyingGlassIcon} size="sm" />} onClick={onSearch} />;
}

export function Sidebar({ config, live, path, onSearch, hasHeading = true }: { config: PortalConfig; live: Live; path: string; onSearch: () => void; hasHeading?: boolean }) {
  // On a phone Astryx puts footerIcons in the bar on top, where search is worth more than links. The links move into the menu.
  const { isMobile, closeMobileNav } = useAppShellMobile();
  const search = () => { closeMobileNav(); onSearch(); };
  return (
    <SideNav collapsible resizable={{ defaultWidth: 264, minWidth: 220, maxWidth: 400, autoSaveId: `${config.slug}_sidebar` }}
      header={hasHeading ? <SideNavHeading heading={config.name} headingHref="/" icon={<Mark config={config} />} menu={<Switcher name={config.name} />} /> : undefined}
      topContent={<Top config={config} live={live} onSearch={search} />}
      footer={<Account live={live} />}
      footerIcons={isMobile
        ? <BarSearch onSearch={onSearch} />
        : config.links.map((l) => <IconButton key={l.label} label={l.label} tooltip={l.label} variant="ghost" size="sm" href={l.href} target="_blank" rel="noopener" icon={<Icon icon={l.icon} size="sm" />} />)}>
      {[...(live.first ?? []), ...config.menu, ...(live.menu ?? [])].map((section, i) => [
        i > 0 && section.isTitleHidden && <Divider key={`${section.title}-line`} />,
        <SideNavSection key={section.title} title={section.title} isHeaderHidden={section.isTitleHidden}><MenuItems items={section.items} path={path} /></SideNavSection>,
      ])}
      {isMobile && <SideNavSection title="More">{config.links.map((l) => <SideNavItem key={l.label} label={l.label} icon={l.icon} href={l.href} />)}</SideNavSection>}
    </SideNav>
  );
}

export function TopBar({ config, live, path, onSearch, hasMenu = true }: { config: PortalConfig; live: Live; path: string; onSearch: () => void; hasMenu?: boolean }) {
  const items = config.menu.flatMap((s) => s.items);
  return (
    <TopNav label={`${config.name} menu`}
      heading={<TopNavHeading heading={config.name} headingHref="/" logo={<Mark config={config} />} />}
      startContent={hasMenu ? items.map((i) => (i.items
        ? <TopNavMenu key={i.label} label={i.label} items={i.items.map((c) => ({ title: c.label, href: c.to ?? '/' }))} />
        : <TopNavItem key={i.label} label={i.label} href={i.to} isSelected={isOpen(i.to, path)} />)) : undefined}
      endContent={<><IconButton label="Search" tooltip="Command or Ctrl + K" variant="ghost" icon={<Icon icon={MagnifyingGlassIcon} size="sm" />} onClick={onSearch} /><Account live={live} isInBar /></>} />
  );
}
