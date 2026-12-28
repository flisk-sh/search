// Keys of the API. A new key is shown once and kept nowhere: we store only its hash.
import { useState } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { CodeBlock } from '@astryxdesign/core/CodeBlock';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Page } from '../../kit/Page.tsx';
import { call } from '../../kit/session.tsx';
import { Cover, Covers, Part } from '../../kit/Show.tsx';
import { Failed, LoadingRows } from '../../kit/states.tsx';
import { curlOf, dateOf, type Key, type KeysAnswer } from '../api.ts';
import { menuChanged } from '../menu.ts';
import { Problem, useAsked } from '../parts.tsx';

const MAX_NAME = 40;
const SAMPLE = { query: 'how to deploy a react app', numResults: 5, contents: { highlights: true } };
const STEPS = [
  { title: '1. Make a key', picture: 'login', color: 'yellow', about: 'Press Create. Copy the key then, because it is not shown again.' },
  { title: '2. Keep it on your server', picture: 'host', color: 'green', about: 'Put it in an environment variable named SEARCH_KEY. Never in the code of a page.' },
  { title: '3. Ask your first question', picture: 'search', color: 'blue', about: 'Run the call below. You get pages back, with the passages that fit.' },
] as const;

export default function Keys() {
  const { data, error, load } = useAsked<KeysAnswer>('/api/console/keys');
  const [name, setName] = useState('');
  const [fresh, setFresh] = useState<(Key & { key: string }) | null>(null);
  const [going, setGoing] = useState<Key | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<unknown>(null);
  // An account that just made its first key still needs steps 2 and 3.
  const [isNew, setIsNew] = useState(false);
  const run = async (work: () => Promise<void>) => {
    if (isBusy) return;
    setIsBusy(true);
    setProblem(null);
    try { await work(); menuChanged(); await load(); } catch (e) { setProblem(e); }
    setIsBusy(false);
  };
  const make = () => {
    if (data && !data.keys.length) setIsNew(true);
    void run(async () => { setFresh(await call('/api/console/keys', { method: 'POST', body: { name: name.trim() || 'My key' } })); setName(''); });
  };
  const remove = () => {
    if (!going) return;
    void run(async () => { await call(`/api/console/keys/${going.id}`, { method: 'DELETE' }); if (fresh?.id === going.id) setFresh(null); }).then(() => setGoing(null));
  };
  return (
    <Page title="Keys" about="One key for each app, so you can remove one without stopping the others." width="mixed">
      {!data ? (error ? <Failed message={error} onRetry={() => { void load(); }} /> : <LoadingRows label="Loading your keys" />) : (
        <VStack gap={8}>
          <Problem of={problem} />
          {fresh && (
            <Banner status="success" title="Your new key. Copy it now: it is not shown again" description="Keep it on your server, in an environment variable. Never put it in the code of a page." collapsible={false}>
              <CodeBlock width="100%" isWrapped hasLanguageLabel={false} code={fresh.key} />
            </Banner>
          )}
          {data.keys.length < data.max && (
            <HStack gap={2} vAlign="end">
              <StackItem size="fill"><TextInput label="Name of the new key" value={name} width="100%" autoComplete="off" onChange={(text) => setName(text.slice(0, MAX_NAME))} onEnter={make} placeholder="My key" /></StackItem>
              <Button variant={fresh ? 'secondary' : 'primary'} label="Create" isLoading={isBusy && !going} onClick={make} />
            </HStack>
          )}
          {data.keys.length > 0 && (
            <List hasDividers edge="flush" header={<Heading level={2}>Your keys</Heading>}>
              {data.keys.map((k) => (
                <ListItem key={k.id} label={<Text weight="semibold" data-translate="no">{k.name}</Text>}
                  description={<Text type="supporting" color="secondary" hasTabularNumbers>{`search_…${k.last4}. ${k.lastUsed ? `Last used ${dateOf(k.lastUsed)}` : 'Not used yet'}`}</Text>}
                  endContent={<Button size="sm" label="Remove" aria-label={`Remove ${k.name}`} onClick={() => setGoing(k)} />} />
              ))}
            </List>
          )}
          {(isNew || !data.keys.length) && (
            <Part title="Your first answer in three steps">
              <Covers>{STEPS.map((s) => <Cover key={s.title} title={s.title} picture={s.picture} color={s.color}><Text color="secondary">{s.about}</Text></Cover>)}</Covers>
              <CodeBlock width="100%" isWrapped language="bash" code={curlOf(SAMPLE)} />
              <Text color="secondary">No code at hand? <Link href="/console">Try a question here</Link> first.</Text>
            </Part>
          )}
          {data.keys.length >= data.max && <Text color="secondary">You have {data.max} keys, which is the most. Remove one to make another.</Text>}
          <AlertDialog isOpen={Boolean(going)} onOpenChange={(isOpen) => { if (!isOpen && !isBusy) setGoing(null); }} isActionLoading={isBusy} onAction={remove}
            title="Remove this key?" cancelLabel="Keep it" actionLabel="Remove" description={`Apps that use ${going?.name ?? ''} stop getting answers at once. It cannot be undone.`} />
        </VStack>
      )}
    </Page>
  );
}
