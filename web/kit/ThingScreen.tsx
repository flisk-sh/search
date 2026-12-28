// The pages around a chosen thing: finding it for a screen, and choosing one when the address names none (docs/adr/0005).
import { useEffect, type ComponentType, type ReactNode } from 'react';
import { Text } from '@astryxdesign/core/Text';
import type { Params } from './config.ts';
import { Page } from './Page.tsx';
import { go, useRoute } from './router.ts';
import { Cover, Covers } from './Show.tsx';
import { Failed, LoadingRows, Missing } from './states.tsx';
import type { Things } from './things.ts';

export interface ThingPages<T> {
  things: Things;
  /** Everything the person has. `all` is null while it is read. */
  useAll: () => { all: readonly T[] | null; error: string; load: () => Promise<void> };
  nameOf: (t: T) => string;
  aboutOf?: (t: T) => string;
  /** The page with the list: the way back up. */
  list: { label: string; to: string };
  words: { loading: string; loadingAll: string; choose: string };
  /** Shown to a person who has none, with the way to the first one. */
  empty: ReactNode;
}

/** `screen` makes the page of one screen. `Choose` is the page for an address without a thing, such as /deploy, where another site can lead. */
export function thingPages<T extends { id: string }>({ things, useAll, nameOf, aboutOf, list, words, empty }: ThingPages<T>) {
  const trail = [list];
  const screen = (title: string, One: ComponentType<{ one: T }>) => function ThingScreen({ params }: { params: Params }) {
    const { all, error, load } = useAll();
    if (!all) return <Page title={title} trail={trail} width="mixed"><LoadingRows label={words.loading} /></Page>;
    const one = all.find((t) => t.id === params.id);
    if (one) return <One key={one.id} one={one} />;
    return error ? <Page title={title} trail={trail}><Failed message={error} onRetry={() => { void load(); }} /></Page> : <Missing />;
  };

  function Choose() {
    const { path } = useRoute();
    const { all, error, load } = useAll();
    const open = things.screens.find((s) => s.part && s.part === path.split('/')[1]) ?? things.screens[0];
    const part = open?.part ?? '';
    // With one there is nothing to choose.
    const only = all?.length === 1 ? all[0]?.id : undefined;
    useEffect(() => { if (only) go(things.path(only, part), { replace: true }); }, [only, part]);
    const body = () => {
      if (!all || only) return <LoadingRows label={words.loadingAll} />;
      if (error && !all.length) return <Failed message={error} onRetry={() => { void load(); }} />;
      if (!all.length) return empty;
      return (
        <Covers columns={4}>
          {all.map((t) => <Cover key={t.id} title={nameOf(t)} href={things.path(t.id, part)}>{aboutOf && <Text color="secondary">{aboutOf(t)}</Text>}</Cover>)}
        </Covers>
      );
    };
    return <Page title={open?.label ?? ''} about={words.choose} width="wide">{body()}</Page>;
  }

  /** The way back up from a screen: the list, then the thing. */
  const trailOf = (t: T) => [...trail, { label: nameOf(t), to: things.path(t.id) }];
  return { screen, Choose, trailOf };
}

const kept = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };

/** The address the menu is about, for `things.live`. On a screen about no thing it stays about the last one opened here, else the first,
 *  so the menu always has its answers. `slug` is the portal's. The open address still decides which row is lit. */
export function useAbout(things: Things, all: readonly { id: string }[] | null, path: string, slug: string): string {
  const key = [slug, 'last'].join('_');
  const open = things.read(path);
  const known = all?.find((t) => t.id === open?.id)?.id;
  useEffect(() => { if (known) try { localStorage.setItem(key, known); } catch { /* storage is blocked: the first one is shown */ } }, [key, known]);
  // A screen that asks which one (/deploy) keeps asking.
  if (open || !all?.length || things.screens.some((s) => s.part && path === `/${s.part}`)) return path;
  const last = kept(key);
  return things.path((all.find((t) => t.id === last) ?? all[0]!).id);
}
