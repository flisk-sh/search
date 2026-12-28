// One site of a person: how to prove it, and then its pages, why one is left out, reading again, taking out and the sitemap.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { CodeBlock } from '@astryxdesign/core/CodeBlock';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { Params } from '../../kit/config.ts';
import { Page } from '../../kit/Page.tsx';
import { go } from '../../kit/router.ts';
import { call, wordsOf } from '../../kit/session.tsx';
import { Failed, LoadingRows } from '../../kit/states.tsx';
import { dateOf, pageLine, siteName, type MapAnswer, type PagesAnswer, type PageState, type Proof, type SeenPage, type Site as SiteAnswer, type SitePage } from '../api.ts';
import { menuChanged } from '../menu.ts';
import { Problem, useAsked } from '../parts.tsx';

const WAYS = { file: 'A file', meta: 'A tag on the page', dns: 'A DNS record' } as const;
const STATES = { all: 'All', in: 'In Search', waiting: 'Waiting', out: 'Left out' } as const;
type Shown = keyof typeof STATES;

/** One press at a time, with what went wrong. */
function useWork() {
  const [doing, setDoing] = useState('');
  const [problem, setProblem] = useState<unknown>(null);
  const run = async (name: string, work: () => Promise<void>) => {
    if (doing) return;
    setDoing(name);
    setProblem(null);
    try { await work(); } catch (e) { setProblem(e); }
    setDoing('');
  };
  return { doing, problem, run };
}

function How({ proof }: { proof: Proof }) {
  const { kind, address, value } = proof;
  if (kind === 'file') return (
    <VStack gap={3}>
      <Text>Put a text file at this address:</Text>
      <CodeBlock width="100%" isWrapped hasLanguageLabel={false} code={address} />
      <Text>With only this in it:</Text>
      <CodeBlock width="100%" isWrapped hasLanguageLabel={false} code={value} />
    </VStack>
  );
  return (
    <VStack gap={3}>
      <Text>{kind === 'meta' ? <>Put this tag into the head of <Link href={address} isExternalLink>the first page</Link>:</> : <>Add a TXT record for <Text weight="semibold" data-translate="no">{address}</Text> where you manage the domain:</>}</Text>
      <CodeBlock width="100%" isWrapped hasLanguageLabel={false} code={value} />
    </VStack>
  );
}

function Prove({ site, onProven }: { site: SiteAnswer; onProven: () => void }) {
  const [kind, setKind] = useState<Proof['kind']>('file');
  const { doing, problem, run } = useWork();
  const proofs = site.proofs ?? [];
  const proof = proofs.find((p) => p.kind === kind);
  return (
    <VStack gap={6}>
      <VStack gap={2}>
        <Heading level={2}>Show that this site is yours</Heading>
        <Text color="secondary">One of these is enough. Keep it in place: we look again every 30 days.</Text>
      </VStack>
      <SegmentedControl label="How to show it" value={kind} onChange={(k) => setKind(k as Proof['kind'])}>
        {proofs.map((p) => <SegmentedControlItem key={p.kind} value={p.kind} label={WAYS[p.kind]} />)}
      </SegmentedControl>
      {proof && <How proof={proof} />}
      <Problem of={problem} />
      <HStack><Button variant="primary" label="Check" isLoading={Boolean(doing)} onClick={() => { void run('check', async () => { await call(`/api/console/sites/${site.id}/proof`, { method: 'POST' }); onProven(); }); }} /></HStack>
    </VStack>
  );
}

function Look({ site }: { site: SiteAnswer }) {
  const [url, setUrl] = useState('');
  const [seen, setSeen] = useState<SeenPage | null>(null);
  const [said, setSaid] = useState('');
  const { doing, problem, run } = useWork();
  const base = `/api/console/sites/${site.id}`;
  const look = () => { if (url.trim()) void run('look', async () => { setSeen(null); setSaid(''); setSeen(await call<SeenPage>(`${base}/inspect`, { method: 'POST', body: { url: url.trim() } })); }); };
  const read = () => { if (url.trim()) void run('read', async () => { setSeen(null); setSaid(''); await call(`${base}/pages`, { method: 'POST', body: { url: url.trim() } }); setSaid('We read this page in the next minutes.'); }); };
  return (
    <VStack gap={4}>
      <VStack gap={2}>
        <Heading level={2}>Look at one page</Heading>
        <Text color="secondary">See what we saw on it, or ask us to read a new one.</Text>
      </VStack>
      <TextInput label="Address of the page" value={url} width="100%" type="url" autoComplete="off" onChange={setUrl} onEnter={look} placeholder={`${site.address}page`} />
      <HStack gap={2} wrap="wrap">
        <Button label="Look" isLoading={doing === 'look'} onClick={look} />
        <Button label="Read it now" isLoading={doing === 'read'} onClick={read} />
      </HStack>
      <Problem of={problem} />
      {said && <Banner status="success" title={said} />}
      {seen && (
        <VStack gap={2}>
          <Text weight="semibold" data-translate="no">{seen.title || siteName(seen.url)}</Text>
          <Text type="supporting" color="secondary">{pageLine(seen)}{seen.nextReadAt ? `. Next time ${dateOf(seen.nextReadAt)}` : ''}</Text>
          {seen.description && <Text data-translate="no">{seen.description}</Text>}
          <CodeBlock width="100%" isWrapped maxHeight={320} hasLanguageLabel={false} title="The text we keep" code={seen.text || 'We have no text of this page.'} />
        </VStack>
      )}
    </VStack>
  );
}

function Pages({ site, onChanged }: { site: SiteAnswer; onChanged: () => void }) {
  const [shown, setShown] = useState<Shown>('all');
  const [pages, setPages] = useState<SitePage[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [going, setGoing] = useState<SitePage | null>(null);
  const { doing, problem, run } = useWork();
  const base = `/api/console/sites/${site.id}/pages`;
  const part = useCallback((state: Shown, after: string | null) => {
    const query = new URLSearchParams({ ...(state === 'all' ? {} : { state }), ...(after ? { after } : {}) }).toString();
    return call<PagesAnswer>(query ? `${base}?${query}` : base);
  }, [base]);
  // Only the answer to the last question is shown: somebody can press another filter while one is under way.
  const asked = useRef(0);
  const load = useCallback(async (state: Shown, had: SitePage[] = [], after: string | null = null) => {
    const mine = ++asked.current;
    try {
      const got = await part(state, after);
      if (mine === asked.current) { setPages([...had, ...got.pages]); setNext(got.next); setError(''); }
    } catch (e) { if (mine === asked.current) setError(wordsOf(e)); }
  }, [part]);
  const open = useRef(shown);
  useEffect(() => {
    open.current = shown;
    setPages(null);
    setError('');
    void load(shown);
  }, [load, shown]);
  const changed = async () => { await load(open.current); onChanged(); };
  const count = (state: Shown) => (state === 'all' ? Object.values(site.pages ?? {}).reduce((a, b) => a + b, 0) : site.pages?.[state as PageState] ?? 0);
  const takeOut = () => {
    if (!going) return;
    void run('out', async () => { await call(`${base}?url=${encodeURIComponent(going.url)}`, { method: 'DELETE' }); await changed(); }).then(() => setGoing(null));
  };
  return (
    <VStack gap={4}>
      <Heading level={2}>Pages</Heading>
      <SegmentedControl label="Which pages" value={shown} onChange={(s) => setShown(s as Shown)}>
        {(Object.keys(STATES) as Shown[]).map((s) => <SegmentedControlItem key={s} value={s} label={`${STATES[s]} ${count(s)}`} />)}
      </SegmentedControl>
      <Problem of={problem} />
      {error && pages && <Banner status="error" title={error} />}
      {error && !pages && <Failed message={error} onRetry={() => { void load(shown); }} />}
      {!pages && !error && <LoadingRows label="Loading the pages" />}
      {pages && !pages.length && <Text color="secondary">{shown === 'all' ? 'No pages yet. We start with the first page, the links on it and the sitemap.' : 'No pages here.'}</Text>}
      {pages && pages.length > 0 && (
        <List hasDividers edge="flush">
          {pages.map((p) => (
            <ListItem key={p.url} label={<Link href={p.url} isExternalLink data-translate="no">{p.title || siteName(p.url)}</Link>}
              description={<VStack gap={0}>{p.title && <Text type="supporting" color="secondary" data-translate="no" wordBreak="break-all">{siteName(p.url)}</Text>}<Text type="supporting" color="secondary">{pageLine(p)}</Text></VStack>}
              endContent={p.state === 'waiting' ? undefined : (
                <HStack gap={2} wrap="wrap" hAlign="end">
                  <Button size="sm" label="Read again" aria-label={`Read ${siteName(p.url)} again`} isLoading={doing === p.url} onClick={() => { void run(p.url, async () => { await call(base, { method: 'POST', body: { url: p.url } }); await changed(); }); }} />
                  {p.reason !== 'removed' && <Button size="sm" label="Take out" aria-label={`Take ${siteName(p.url)} out`} onClick={() => setGoing(p)} />}
                </HStack>
              )} />
          ))}
        </List>
      )}
      {next && <HStack><Button label="Show more" isLoading={doing === 'more'} onClick={() => { void run('more', () => load(shown, pages ?? [], next)); }} /></HStack>}
      <AlertDialog isOpen={Boolean(going)} onOpenChange={(isOpen) => { if (!isOpen && !doing) setGoing(null); }} isActionLoading={doing === 'out'} onAction={takeOut}
        title="Take this page out of Search?" cancelLabel="Keep it" actionLabel="Take out" description={`${going ? siteName(going.url) : ''} leaves the results within minutes and stays out until you ask us to read it again.`} />
    </VStack>
  );
}

function Sitemap({ site }: { site: SiteAnswer }) {
  const path = `/api/console/sites/${site.id}/sitemaps`;
  const { data, error, load } = useAsked<MapAnswer>(path);
  const [url, setUrl] = useState('');
  const { doing, problem, run } = useWork();
  const name = (to: string | null) => { void run(to ? 'name' : 'forget', async () => { await call(path, { method: 'PUT', body: { url: to } }); setUrl(''); await load(); }); };
  const now = () => {
    if (error) return error;
    if (!data) return 'Loading…';
    if (data.sitemap) return data.isFound ? 'We read the sitemap that you named.' : 'We have not found the sitemap that you named yet.';
    return data.isFound ? 'We found your sitemap by ourselves.' : 'We have not found a sitemap yet. We look in robots.txt and at /sitemap.xml.';
  };
  return (
    <VStack gap={4}>
      <VStack gap={2}>
        <Heading level={2}>Sitemap</Heading>
        <Text color="secondary">{now()}</Text>
        {data?.sitemap && <HStack gap={2} vAlign="center" wrap="wrap"><Text data-translate="no" wordBreak="break-all">{data.sitemap}</Text><Button size="sm" label="Forget it" isLoading={doing === 'forget'} onClick={() => name(null)} /></HStack>}
      </VStack>
      <Problem of={problem} />
      <HStack gap={2} vAlign="end">
        <StackItem size="fill"><TextInput label="Address of the sitemap" value={url} width="100%" type="url" autoComplete="off" onChange={setUrl} onEnter={() => { if (url.trim()) name(url.trim()); }} placeholder={`${site.address}sitemap.xml`} /></StackItem>
        <Button label="Save" isLoading={doing === 'name'} onClick={() => { if (url.trim()) name(url.trim()); }} />
      </HStack>
    </VStack>
  );
}

export default function Site({ params }: { params: Params }) {
  const path = `/api/console/sites/${params.id}`;
  const { data: site, error, load } = useAsked<SiteAnswer>(path);
  const [isAsking, setIsAsking] = useState(false);
  const { doing, problem, run } = useWork();
  const trail = [{ label: 'Sites', to: '/console/sites' }];
  if (!site) return <Page title="Site" trail={trail} width="mixed">{error ? <Failed message={error} onRetry={() => { void load(); }} /> : <LoadingRows label="Loading the site" />}</Page>;
  const isApp = site.proof === 'ship';
  const isProven = site.state === 'proven';
  const remove = () => { void run('remove', async () => { await call(path, { method: 'DELETE' }); menuChanged(); go('/console/sites'); }).then(() => setIsAsking(false)); };
  return (
    <Page title={siteName(site.address)} trail={trail} isThing width="mixed" mark={isProven ? undefined : <Badge variant="warning" label="Not proven" />}
      actions={<Button label="Open the site" href={site.address} target="_blank" />}>
      <VStack gap={10}>
        <Problem of={problem} />
        {isProven ? <><Pages key={site.id} site={site} onChanged={() => { menuChanged(); void load(); }} /><Look site={site} /><Sitemap site={site} /></> : <Prove site={site} onProven={() => { menuChanged(); void load(); }} />}
        {isApp ? <Text color="secondary">This app comes from <Link href="https://ship.flisk.si" isExternalLink>Flisk Ship</Link>. To take it out of Search, turn off “Show in Flisk Search” there, under Links.</Text> : (
          <VStack gap={4}>
            <VStack gap={2}>
              <Heading level={2}>Remove this site</Heading>
              <Text color="secondary">{isProven ? 'All its pages leave Search. You can add it again later.' : 'It leaves your list. You can add it again later.'}</Text>
            </VStack>
            <HStack><Button variant="destructive" label="Remove the site" onClick={() => setIsAsking(true)} /></HStack>
          </VStack>
        )}
        <AlertDialog isOpen={isAsking} onOpenChange={(isOpen) => { if (!isOpen && !doing) setIsAsking(false); }} isActionLoading={doing === 'remove'} onAction={remove}
          title="Remove this site?" cancelLabel="Keep it" actionLabel="Remove" description={`${siteName(site.address)} leaves your list${isProven ? ', and its pages leave Search' : ''}.`} />
      </VStack>
    </Page>
  );
}
