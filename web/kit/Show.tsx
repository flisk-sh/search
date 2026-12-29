// The parts of a portal that are a picture more than a form: the coloured opening of the first page, the coloured top of every other page,
// and cards with a coloured cover (docs/adr/0006-a-coloured-opening.md). The look comes from Voto. Astryx has no component for it, so this is the one file of the kit
// with class names; their rules are in kit/show.css. Everything a person types into or presses is still Astryx.
import { useState, type ReactNode } from 'react';
import { Layout, LayoutContent } from '@astryxdesign/core/Layout';
import { Heading } from '@astryxdesign/core/Text';
import { Theme } from '@astryxdesign/core/theme';
import { COLORS, pictureUrl, type CoverColor, type Signal } from './config.ts';
import { useHere, useTitle } from './here.ts';
import { useBrand } from './look.tsx';

/** The same name always gets the same colour. */
export function colorOf(name: string): CoverColor {
  let n = 0;
  for (const ch of name) n = (n * 31 + (ch.codePointAt(0) ?? 0)) % 9973;
  return COLORS[n % COLORS.length] ?? 'blue';
}

/** One or two letters for a thing without a picture: "octo/shop" is S, "corner-bakery.com" is CB. */
export function lettersOf(name: string): string {
  const last = name.replace(/^https?:\/\/(www\.)?/, '').split('/').filter(Boolean).pop() ?? '';
  // The end of a domain says nothing: "corner-bakery.com" is its first part.
  const words = (last.split('.').find(Boolean) ?? '').match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.slice(0, 2).map((w) => [...w][0]).join('').toUpperCase() || '?';
}

export interface OpeningPageProps {
  title: string;
  lead: string;
  /** The address of a drawing: import it from an .svg file next to the page. It is decoration, so it is not read out. */
  picture: string;
  /** What a person does first: one box or one button. */
  action: ReactNode;
  /** Above the opening, for example a sign-in that did not finish. */
  notice?: ReactNode;
  children: ReactNode;
}

/** The first page for a visitor. The opening is bright in dark mode too, so what stands on it is drawn in the light theme. Every other page uses `Page`. */
export function OpeningPage({ title, lead, picture, action, notice, children }: OpeningPageProps) {
  const { color } = useHere();
  const theme = useBrand();
  useTitle(title);
  return (
    <Layout height="fill" content={(
      <LayoutContent padding={0}>
        <div className="show-page">
          {notice && <div className="show-notice">{notice}</div>}
          <Theme theme={theme} mode="light"><div className="show-opening" data-color={color}>
            <div className="show-opening-in">
              <div className="show-opening-text">
                <Heading level={1}>{title}</Heading>
                <p className="show-lead">{lead}</p>
                <div className="show-action">{action}</div>
              </div>
              <div className="show-picture" aria-hidden="true"><img src={picture} alt="" /></div>
            </div>
          </div></Theme>
          <div className="show-rest">{children}</div>
        </div>
      </LayoutContent>
    )} />
  );
}

export interface TopProps {
  /** The way back up. */
  trail?: ReactNode;
  title: string;
  /** A picture of the Flisk family by its file name. Without one, or when it does not load, the tile shows letters of the title. */
  picture?: string;
  mark?: ReactNode;
  about?: string;
  /** Who does the work of this page. */
  from?: string;
  actions?: ReactNode;
}

/** The coloured top of a page. As the opening, it is drawn in the light theme. */
export function Top({ trail, title, picture, mark, about, from, actions }: TopProps) {
  const { color } = useHere();
  const theme = useBrand();
  return (
    <Theme theme={theme} mode="light"><div className="show-top" data-color={color}>
      <div className="show-top-in">
        {trail && <div className="show-trail">{trail}</div>}
        <div className="show-top-row">
          <Tile title={title} picture={picture} />
          <div className="show-top-words">
            <div className="show-top-name"><Heading level={1}>{title}</Heading>{mark && <div className="show-mark">{mark}</div>}</div>
            {about && <p>{about}</p>}
            {from && <p data-translate="no">{from}</p>}
          </div>
          {actions && <div className="show-actions">{actions}</div>}
        </div>
      </div>
    </div></Theme>
  );
}

/** Under the top, and in view while the page scrolls: tabs, search, filters. */
export function Bar({ children }: { children: ReactNode }) {
  const { color } = useHere();
  const theme = useBrand();
  return <Theme theme={theme} mode="light"><div className="show-bar" data-color={color}><div className="show-bar-in">{children}</div></div></Theme>;
}

/** What is under the top. `width` keeps text and forms narrow. The left edge is the same on every page, so nothing jumps between them. */
export function Body({ width, children }: { width: 'full' | 'wide' | 'mixed' | 'text'; children: ReactNode }) {
  return <div className="show-body" data-width={width}><div className="show-body-in">{children}</div></div>;
}

/** The page around the top, the bar and the body: sizes follow its width. `isTop` is for a page that is filled by a window: only the top is in it, and it is as low as it can be. */
export const Sheet = ({ isTop, children }: { isTop?: boolean; children: ReactNode }) => <div className="show-page" data-top={isTop ? 'yes' : undefined}>{children}</div>;

/** A full page of colour with one card in the middle: a sign-in, an address that does not exist. */
export function Stage({ children }: { children: ReactNode }) {
  const { color } = useHere();
  const theme = useBrand();
  return <Theme theme={theme} mode="light"><div className="show-stage" data-color={color}><div className="show-stage-card">{children}</div></div></Theme>;
}

/** A part of the first page: a large heading, a line under it, and the cards or text. */
export function Part({ title, about, children }: { title: string; about?: string; children: ReactNode }) {
  return (
    <div className="show-part">
      <div className="show-part-head"><Heading level={2}>{title}</Heading>{about && <p className="show-about">{about}</p>}</div>
      {children}
    </div>
  );
}

/** Cards next to each other. When there is little room, each becomes a row. */
export function Covers({ columns = 3, children }: { columns?: 2 | 3 | 4; children: ReactNode }) {
  return <div className="show-covers"><div className="show-grid" data-columns={columns}>{children}</div></div>;
}

export interface CoverProps {
  title: string;
  /** Where the whole card leads. A card that only tells something has none. */
  href?: string;
  /** Says what opens, when the title alone does not: "Start with React". */
  label?: string;
  isExternal?: boolean;
  /** A picture of the Flisk family by its file name: 'ship'. Without one, or when it does not load, the card shows letters of the title. */
  picture?: string;
  color?: CoverColor;
  /** Next to the title: a status. */
  mark?: ReactNode;
  children?: ReactNode;
}

function Tile({ title, picture }: { title: string; picture?: string }) {
  const [lost, setLost] = useState('');
  return <span className="show-tile" aria-hidden="true">{picture && picture !== lost ? <img src={pictureUrl(picture)} alt="" onError={() => setLost(picture)} /> : lettersOf(title)}</span>;
}

export function Cover({ title, href, label, isExternal, picture, color, mark, children }: CoverProps) {
  return (
    <div className="show-card" data-link={href ? 'yes' : undefined}>
      <div className="show-cover" data-color={color ?? colorOf(title)} aria-hidden="true">
        <Tile title={title} picture={picture} />
      </div>
      <div className="show-words">
        <div className="show-name">
          <Heading level={3}>{href ? <a href={href} aria-label={label} {...(isExternal ? { target: '_blank', rel: 'noopener' } : {})}>{title}</a> : title}</Heading>
          {mark}
        </div>
        {children}
      </div>
    </div>
  );
}

/** A part of the menu (Menu.tsx) that is drawn by show.css: the card to choose from, the search field, the note about what needs the person. */
export const MenuPart = ({ name, children }: { name: 'head' | 'search' | 'choice' | 'alert' | 'rest' | 'more'; children: ReactNode }) => <div className="menu-part" data-part={name}>{children}</div>;

/** What a screen would answer, beside its row in the menu. */
export const Answer = ({ tone = 'quiet', children }: { tone?: Signal['tone']; children: string }) => <span className="menu-answer" data-tone={tone}>{children}</span>;

/** The first letter of the chosen thing, in its own colour. */
export const ThingTile = ({ name }: { name: string }) => <span className="menu-tile" data-color={colorOf(name)} aria-hidden="true">{lettersOf(name).slice(0, 1)}</span>;
