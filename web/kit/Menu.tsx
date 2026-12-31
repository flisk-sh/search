// The menu, drawn as a sidebar or as a bar on top. Both come from the same list in portal.config.tsx.
import { lazy, Suspense, type MouseEvent, type ReactNode } from 'react';
import { useAppShellMobile } from '@astryxdesign/core/AppShell';
import { Avatar, AvatarStatusDot } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Center } from '@astryxdesign/core/Center';
import { Divider } from '@astryxdesign/core/Divider';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Kbd } from '@astryxdesign/core/Kbd';
import { NavIcon } from '@astryxdesign/core/NavIcon';
import { NavHeadingMenu, NavHeadingMenuItem } from '@astryxdesign/core/NavMenu';
import { Selector, SelectorOption } from '@astryxdesign/core/Selector';
import { SideNav, SideNavCollapseButton, SideNavHeading, SideNavItem, SideNavSection, useSideNavCollapse, useSideNavRenderMode } from '@astryxdesign/core/SideNav';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TopNav, TopNavHeading, TopNavItem, TopNavMenu } from '@astryxdesign/core/TopNav';
import { ArrowRightStartOnRectangleIcon, ArrowsRightLeftIcon, ChevronUpDownIcon, ComputerDesktopIcon, ExclamationTriangleIcon, MagnifyingGlassIcon, MoonIcon, PlusIcon, SunIcon, UserCircleIcon } from '@heroicons/react/24/outline';
import { pictureUrl, type Live, type MenuItem, type MenuSection, type PortalConfig, type Scope } from './config.ts';
import { useFamily, type Site } from './family.ts';
import { useLook, type Mode } from './look.tsx';
import { go } from './router.ts';
import { signInUrl, switchUrl, useSession } from './session.tsx';
import { Answer, MenuPart, ThingTile } from './Show.tsx';
import { PersonPicture } from './states.tsx';

/** A page inside a section keeps that section's item lit: /projects/42 lights "Projects". */
export const isOpen = (to: string | undefined, path: string) => Boolean(to) && (to === path || (to !== '/' && path.startsWith(`${to}/`)));
/** With /p/1 and /p/1/deploy in one list, only the closer one is lit. */
export const isLit = (to: string | undefined, path: string, list: MenuItem[]) => isOpen(to, path) && !list.some((o) => o.to !== to && o.to?.startsWith(`${to}/`) && isOpen(o.to, path));
const holds = (item: MenuItem, path: string): boolean => isOpen(item.to, path) || Boolean(item.items?.some((i) => holds(i, path)));

// The charts are a large library, so they are loaded only when a row has a line to draw.
const Spark = lazy(() => import('./Chart.tsx').then((m) => ({ default: m.Spark })));

/** At the end of a row, in the colour of what it says. Only what needs the person is loud: a count, or a 'bad' signal. */
function mark({ count, status, signal }: MenuItem) {
  if (count) return <Badge label={count} />;
  if (signal) {
    const trend = signal.trend && signal.trend.length > 1 ? signal.trend : undefined;
    return <HStack gap={2} vAlign="center">{trend && <Suspense><Spark label={`${signal.text}, over the last days`} values={trend} height={18} width={32} /></Suspense>}<Answer tone={signal.tone}>{signal.text}</Answer></HStack>;
  }
  return status ? <StatusDot variant={status.variant} label={status.label} /> : undefined;
}

const Picture = ({ name, label, size = 24, status }: { name: string; label: string; size?: 24 | 32; status?: ReactNode }) => <Avatar status={status} src={pictureUrl(name)} alt="" name={label} shape="rounded" size={size} tooltip={false} aria-hidden="true" />;

/** What stands in front of a row takes the room of a picture, also when it is smaller, so the words of every row start in one line. */
const Slot = ({ children }: { children: ReactNode }) => <Center width={24} height={24}>{children}</Center>;
/** A closed sidebar has no room for answers, so there a dot on the picture says that something is wrong. */
const drawn = ({ label, icon, selectedIcon, picture, signal }: MenuItem, isSelected: boolean, isCollapsed: boolean) => {
  const wrong = isCollapsed && signal?.tone === 'bad' ? signal.text : undefined;
  if (picture) return <Picture name={picture} label={label} status={wrong && <AvatarStatusDot variant="error" label={wrong} />} />;
  const line = isSelected && selectedIcon ? selectedIcon : icon;
  return line && <Slot><Icon icon={line} size="sm" /></Slot>;
};

export function MenuItems({ items, path }: { items: MenuItem[]; path: string }) {
  const { isCollapsed } = useSideNavCollapse();
  return items.map((item) => {
    const isSelected = isLit(item.to, path, items) && !item.items?.some((i) => holds(i, path));
    return (
      <SideNavItem key={item.to ?? item.label} label={item.label} href={item.to} size="lg" icon={drawn(item, isSelected, isCollapsed)} isSelected={isSelected} endContent={mark(item)}
        collapsible={item.items ? { defaultIsCollapsed: !holds(item, path) } : undefined}>
        {item.items && <MenuItems items={item.items} path={path} />}
      </SideNavItem>
    );
  });
}

const MODES: [Mode, string, typeof SunIcon][] = [['system', 'Same as my computer', ComputerDesktopIcon], ['light', 'Light', SunIcon], ['dark', 'Dark', MoonIcon]];

/** Appearance and the account, in one menu at the foot of the sidebar. */
export function Account({ live, links = [], isInBar = false }: { live: Live; links?: PortalConfig['links']; isInBar?: boolean }) {
  const { mode, setMode } = useLook();
  const { who, signOut, hasSignIn } = useSession();
  // A folded sidebar has no room for a row with arrows: the picture alone is the button, in the middle like the others.
  const { isCollapsed } = useSideNavCollapse();
  if (who === undefined) return null;
  const label = who?.login ?? (hasSignIn ? 'Appearance and sign in' : 'Appearance');
  const picture = who ? <PersonPicture login={who.login} /> : <Icon icon={hasSignIn ? UserCircleIcon : SunIcon} size="sm" />;
  const menu = (
    <DropdownMenu menuWidth={240} placement={isInBar ? 'below' : 'above'} alignment={isInBar ? 'end' : 'start'}
      hasChevron={false} button={{ label, variant: 'ghost', icon: picture, isIconOnly: true }}
      renderTrigger={isInBar || isCollapsed ? undefined : (trigger) => <SideNavItem {...trigger} size="lg" label={label} icon={<Slot>{picture}</Slot>} endContent={<Icon icon={ChevronUpDownIcon} size="sm" color="secondary" />} onClick={(e) => trigger.onClick(e as MouseEvent<HTMLElement>)} />}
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
        ...(live.settings?.length ? [{ type: 'section' as const, title: 'Settings', items: live.settings }] : []),
        ...(links.length ? [{ type: 'section' as const, title: 'About', items: links.map((l) => ({ label: l.label, icon: l.icon, onClick: () => { window.open(l.href, '_blank', 'noopener'); } })) }] : []),
      ]} />
  );
  return isCollapsed && !isInBar ? <HStack hAlign="center">{menu}</HStack> : menu;
}

function Switcher({ name }: { name: string }) {
  const { portals } = useFamily();
  return (
    <NavHeadingMenu>
      {portals.filter((f) => f.name !== name).map((f) => <NavHeadingMenuItem key={f.name} label={f.name} description={f.about} href={f.href} icon={<Picture name={f.picture} label={f.name} />} />)}
    </NavHeadingMenu>
  );
}

const Mark = ({ config }: { config: PortalConfig }) => (config.picture
  ? <Picture name={config.picture} label={config.name} size={32} />
  : <NavIcon icon={<Icon icon={config.icon} size="sm" />} />);

/** The chosen thing the menu is about: a card with its picture, its name and its state. A closed sidebar shows the picture, and pressing
 *  it opens the sidebar. The list says each one's state, and ends with the ways to another one. */
function Choice({ scope: { label, placeholder, now, options, all }, create }: { scope: Scope; create?: PortalConfig['create'] }) {
  const { closeMobileNav } = useAppShellMobile();
  const ways = [create, all].filter((w) => w !== undefined);
  const find = (to: string) => options.find((x) => x.to === to);
  const row = (name: string, to: string) => {
    const { about, status } = find(to) ?? {};
    return <SelectorOption label={name} description={status?.label ?? about} icon={find(to) && <Slot>{status && <StatusDot variant={status.variant} label={status.label} aria-hidden="true" />}</Slot>} />;
  };
  // The owner in "owner/name" is in the list. The card has room for the name.
  const short = (name: string) => name.split('/').pop() || name;
  return (
    <MenuPart name="choice">
      <Selector label={label} isLabelHidden placeholder={placeholder} width="100%" size="lg" value={now} hasSearch={options.length > 3} searchPlaceholder={placeholder}
        options={[...options.map((o) => ({ value: o.to, label: o.label })), ...(ways.length ? [{ type: 'divider' as const }, ...ways.map((w) => ({ value: w.to, label: w.label }))] : [])]}
        renderOption={(o) => row(String(o.label), o.value)}
        renderValue={(o) => <SelectorOption label={short(String(o.label))} description={find(o.value)?.about ?? find(o.value)?.status?.label} icon={<ThingTile name={short(String(o.label))} />} />}
        onChange={(to) => { if (to) { closeMobileNav(); go(to); } }} />
    </MenuPart>
  );
}

/** Search first, then what the menu is about. The button to make something is loud only while there is nothing to choose yet. */
function Top({ config, live, onSearch }: { config: PortalConfig; live: Live; onSearch: () => void }) {
  const { isCollapsed, toggle } = useSideNavCollapse();
  const create = useCreate(config);
  const chosen = live.scope?.options.find((o) => o.to === live.scope?.now)?.label;
  const search = <Icon icon={MagnifyingGlassIcon} size="sm" />;
  const plus = <Icon icon={PlusIcon} size="sm" />;
  const isFirst = create && !live.scope && !live.isLoading;
  if (isCollapsed) {
    return (
      <VStack gap={2} hAlign="center">
        <IconButton label="Search" tooltip="Search" variant="ghost" icon={search} onClick={onSearch} />
        {live.scope && chosen && <IconButton label={`${live.scope.label}: ${chosen}`} tooltip={chosen} variant="ghost" size="lg" icon={<ThingTile name={chosen} />} onClick={toggle} />}
        {isFirst && <IconButton label={create.label} tooltip={create.label} variant="primary" icon={plus} href={create.to} />}
      </VStack>
    );
  }
  return (
    <VStack gap={2}>
      <MenuPart name="search"><Button label="Search or jump to" variant="secondary" width="100%" size="lg" icon={search} endContent={<Kbd keys="mod+k" />} onClick={onSearch} /></MenuPart>
      {live.scope && <Choice scope={live.scope} create={create} />}
      {isFirst && <Button label={create.label} variant="primary" width="100%" icon={plus} href={create.to} />}
    </VStack>
  );
}

const useCreate = (config: PortalConfig) => {
  const { who } = useSession();
  return config.create?.needsSignIn && !who ? undefined : config.create;
};

/** What needs the person now. A closed sidebar has no room for words and draws no row marks, so there it is one button. */
function Alert({ alert: { title, detail, action, to } }: { alert: NonNullable<Live['alert']> }) {
  const { isCollapsed } = useSideNavCollapse();
  const { closeMobileNav } = useAppShellMobile();
  const open = () => { closeMobileNav(); go(to); };
  if (isCollapsed) return <HStack hAlign="center"><IconButton label={title} tooltip={title} variant="destructive" icon={<Icon icon={ExclamationTriangleIcon} size="sm" />} onClick={open} /></HStack>;
  return (
    <MenuPart name="alert">
      <VStack gap={2} hAlign="start">
        <VStack gap={1}><Text weight="semibold">{title}</Text>{detail && <Text type="supporting" color="secondary">{detail}</Text>}</VStack>
        <Button label={action} variant="primary" onClick={open} />
      </VStack>
    </MenuPart>
  );
}

/** One row of pictures: the first sites of the family, and the last one, which leads to all of them. */
const ROW = 6;
/** A folded sidebar has room for the picture alone, as for the account. */
function UsageRow() {
  const { isCollapsed } = useSideNavCollapse();
  const href = 'https://platform.flisk.si/usage';
  const picture = <Picture name="usage" label="Usage" />;
  return isCollapsed
    ? <Center><IconButton label="Usage" tooltip="Usage" variant="ghost" href={href} icon={picture} /></Center>
    : <SideNavItem size="lg" label="Usage" href={href} icon={picture} />;
}

/** The portal itself is not "more". The family may call it by a shorter name ("Ship"), so its picture tells too. */
const others = (sites: readonly Site[], { name, picture }: PortalConfig) => sites.filter((f) => f.name !== name && f.picture !== picture);
const oneRow = <T,>(sites: readonly T[]) => (sites.length > ROW ? [...sites.slice(0, ROW - 1), ...sites.slice(-1)] : sites);

/** More of Flisk, as its pictures. A closed sidebar would stack them over the portal's own menu, so it leaves them out. */
function More({ config }: { config: PortalConfig }) {
  const { more } = useFamily();
  const { isCollapsed } = useSideNavCollapse();
  if (isCollapsed) return null;
  return (
    <MenuPart name="more">
      <Text type="supporting" color="secondary">More from Flisk</Text>
      <HStack hAlign="between" role="group" aria-label="More from Flisk">
        {oneRow(others(more, config)).map((f) => <IconButton key={f.name} label={f.name} tooltip={f.name} variant="ghost" href={f.href} icon={<Picture name={f.picture} label={f.name} />} />)}
      </HStack>
    </MenuPart>
  );
}

/** The bar on top of a phone and the drawer both draw footerIcons. The drawer has its own search button already. */
function BarSearch({ onSearch }: { onSearch: () => void }) {
  if (useSideNavRenderMode() === 'drawer') return null;
  return <IconButton label="Search" tooltip="Search" variant="ghost" icon={<Icon icon={MagnifyingGlassIcon} size="sm" />} onClick={onSearch} />;
}

/** The portal's name, with the list of portals under it, and the button that folds the menu. On a phone nothing folds. */
function Head({ config, isMobile }: { config: PortalConfig; isMobile: boolean }) {
  const { isCollapsed } = useSideNavCollapse();
  if (isCollapsed) return <SideNavCollapseButton />;
  const heading = <SideNavHeading heading={config.name} headingHref="/" icon={<Mark config={config} />} menu={<Switcher name={config.name} />} />;
  return isMobile ? heading : <MenuPart name="head">{heading}<SideNavCollapseButton /></MenuPart>;
}

export function Sidebar({ config, live, path, onSearch, hasHeading = true }: { config: PortalConfig; live: Live; path: string; onSearch: () => void; hasHeading?: boolean }) {
  // On a phone Astryx puts footerIcons in the bar on top, where search is worth more than pictures. Those move into the menu.
  const { isMobile, closeMobileNav } = useAppShellMobile();
  const search = () => { closeMobileNav(); onSearch(); };
  const create = useCreate(config);
  const { more: all } = useFamily();
  const more = others(all, config);
  const draw = (sections: MenuSection[]) => sections.map((section, i) => [
    i > 0 && section.isTitleHidden && <Divider key={`${section.title}-line`} />,
    <SideNavSection key={section.title} title={section.title} isHeaderHidden={section.isTitleHidden}><MenuItems items={section.items} path={path} /></SideNavSection>,
  ]);
  // Usage counts the whole account, so every signed-in portal has the row and no portal writes it (flisk-sh/.github ADR-0025).
  // A portal with its own screen called Usage keeps that one.
  const { who } = useSession();
  const labels = [...config.menu, ...(live.menu ?? []), ...(live.first ?? [])].flatMap((s) => s.items.map((i) => i.label));
  const usage = who && !labels.includes('Usage') && <UsageRow />;
  // With something chosen, its screens are the menu, and the rest of the portal stands quietly at the foot.
  const rest = [...config.menu, ...(live.menu ?? [])];
  const make = create && (live.scope || live.isLoading) && <SideNavSection key="create" title={create.label} isHeaderHidden><SideNavItem size="lg" label={create.label} icon={<Slot><Icon icon={PlusIcon} size="sm" /></Slot>} href={create.to} /></SideNavSection>;
  return (
    <SideNav collapsible={{ hasButton: !hasHeading }} resizable={{ defaultWidth: 272, minWidth: 220, maxWidth: 400, autoSaveId: `${config.slug}_sidebar` }}
      header={hasHeading ? <Head config={config} isMobile={isMobile} /> : undefined}
      topContent={<Top config={config} live={live} onSearch={search} />}
      footer={<>{usage}{!isMobile && <More config={config} />}<Account live={live} links={config.links} /></>}
      footerIcons={isMobile ? <BarSearch onSearch={onSearch} /> : undefined}>
      {live.first?.length
        ? <>{draw(live.first)}{live.alert && <Alert alert={live.alert} />}<MenuPart name="rest">{make}{draw(rest)}</MenuPart></>
        : <>{draw(rest)}{make}{live.alert && <Alert alert={live.alert} />}</>}
      {isMobile && <SideNavSection title="More from Flisk">{more.map((f) => <SideNavItem key={f.name} size="lg" label={f.name} icon={<Picture name={f.picture} label={f.name} />} href={f.href} />)}</SideNavSection>}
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
      endContent={<><IconButton label="Search" tooltip="Command or Ctrl + K" variant="ghost" icon={<Icon icon={MagnifyingGlassIcon} size="sm" />} onClick={onSearch} /><Account live={live} links={config.links} isInBar /></>} />
  );
}
