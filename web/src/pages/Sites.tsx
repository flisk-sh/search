// The sites of a person in our own index: add one, and see how many of its pages are in Search.
import { useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Page } from '../../kit/Page.tsx';
import { go } from '../../kit/router.ts';
import { call } from '../../kit/session.tsx';
import { Failed, LoadingRows } from '../../kit/states.tsx';
import { siteName, type Site, type SitesAnswer } from '../api.ts';
import { menuChanged } from '../menu.ts';
import { Problem, useAsked } from '../parts.tsx';

const lineOf = ({ state, proof, pages }: Site) => {
  if (state === 'unproven') return 'Not read yet: show first that it is yours';
  const counts = pages && [`${pages.in} in Search`, pages.waiting && `${pages.waiting} waiting`, pages.out && `${pages.out} left out`].filter(Boolean).join(', ');
  return [counts, proof === 'ship' && 'from Flisk Ship'].filter(Boolean).join(', ');
};

export default function Sites() {
  const { data, error, load } = useAsked<SitesAnswer>('/api/console/sites');
  const [url, setUrl] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<unknown>(null);
  const add = async () => {
    if (isBusy || !url.trim()) return;
    setIsBusy(true);
    setProblem(null);
    try {
      const site = await call<Site>('/api/console/sites', { method: 'POST', body: { url: url.trim() } });
      menuChanged();
      go(`/console/sites/${site.id}`);
    } catch (e) { setProblem(e); }
    setIsBusy(false);
  };
  const isFull = data && data.sites.filter((s) => s.proof !== 'ship').length >= data.max;
  return (
    <Page title="Sites" about="Add your site, and people find its pages in Flisk Search and in its API." width="mixed">
      {!data ? (error ? <Failed message={error} onRetry={() => { void load(); }} /> : <LoadingRows label="Loading your sites" />) : (
        <VStack gap={8}>
          <Problem of={problem} />
          {isFull ? <Text color="secondary">You have {data.max} sites, which is the most. Remove one to add another.</Text> : (
            <HStack gap={2} vAlign="end">
              <StackItem size="fill"><TextInput label="Address of your site" value={url} width="100%" type="url" autoComplete="url" onChange={setUrl} onEnter={() => { void add(); }} placeholder="https://example.com" hasAutoFocus={!data.sites.length} /></StackItem>
              <Button variant="primary" label="Add" isLoading={isBusy} onClick={() => { void add(); }} />
            </HStack>
          )}
          {data.sites.length > 0 ? (
            <List hasDividers edge="flush" header={<Heading level={2}>Your sites</Heading>}>
              {data.sites.map((s) => (
                <ListItem key={s.id} href={`/console/sites/${s.id}`} label={<Text weight="semibold" data-translate="no">{siteName(s.address)}</Text>}
                  description={<Text type="supporting" color="secondary" hasTabularNumbers>{lineOf(s)}</Text>}
                  endContent={s.state === 'unproven' ? <Badge variant="warning" label="Not proven" /> : undefined} />
              ))}
            </List>
          ) : <Text color="secondary">You have no sites yet. Type an address above, then show that the site is yours.</Text>}
          <Text color="secondary">Apps on Flisk Ship need no proof: turn on “Show in Flisk Search” for an app on <Link href="https://ship.flisk.si" isExternalLink>Flisk Ship</Link>, under Links. What we read and what we skip is on the <Link href="/bot">page about our robot</Link>.</Text>
        </VStack>
      )}
    </Page>
  );
}
