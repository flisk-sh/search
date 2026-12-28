// Signed out: what the API is. Signed in: a question, its answer, and the same call as code.
import { useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { CodeBlock } from '@astryxdesign/core/CodeBlock';
import { Grid } from '@astryxdesign/core/Grid';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Page } from '../../kit/Page.tsx';
import { call, signInUrl, useSession } from '../../kit/session.tsx';
import { OpeningPage, Part } from '../../kit/Show.tsx';
import { LoadingRows } from '../../kit/states.tsx';
import { curlOf, dateOf, jsOf, type Question, type SearchAnswer } from '../api.ts';
import { menuChanged } from '../menu.ts';
import picture from '../opening.svg';
import { Problem } from '../parts.tsx';

const SAMPLE: Question = { query: 'how to deploy a react app', numResults: 5, contents: { highlights: true } };

const GOOD_TO_KNOW = [
  { label: 'What it costs', about: 'Nothing. You get 200 calls a day, and everybody together 5,000.' },
  { label: 'What we keep', about: 'A count of your calls for each day. We never store what you asked.' },
  { label: 'How it finds pages', about: 'It asks Wikipedia, GitHub, Stack Overflow, Hacker News and arXiv, and ranks the pages by the words of your question. It does not know the whole web.' },
  { label: 'For AI agents', about: 'The MCP server at search.flisk.si/mcp needs no key.' },
];

/** The same call in two languages. */
function Code({ question }: { question: Question }) {
  const [lang, setLang] = useState('curl');
  return (
    <VStack gap={3}>
      <SegmentedControl label="Language of the code" value={lang} onChange={setLang}><SegmentedControlItem value="curl" label="curl" /><SegmentedControlItem value="js" label="JavaScript" /></SegmentedControl>
      <CodeBlock width="100%" isWrapped language={lang === 'curl' ? 'bash' : 'javascript'} code={lang === 'curl' ? curlOf(question) : jsOf(question)} />
    </VStack>
  );
}

function Start() {
  const isFailed = new URLSearchParams(location.search).get('signin') === 'failed';
  return (
    <OpeningPage title="Search and read the web from your code" lead="One call finds pages, another reads the text of any public page. For your app, your script or your AI agent." picture={picture}
      notice={isFailed ? <Banner status="error" title="The sign-in did not finish. Try again." /> : undefined}
      action={<Button label="Get a free key" variant="primary" size="lg" href={signInUrl('/console/keys')} />}>
      <Part title="Ask a question, get pages back" about="You sign in with GitHub to get a key. Then this works."><Code question={SAMPLE} /></Part>
      <Part title="Good to know">
        <Grid columns={{ minWidth: 280, max: 2 }} gap={8}>
          {GOOD_TO_KNOW.map((k) => <VStack key={k.label} gap={1}><Heading level={3}>{k.label}</Heading><Text color="secondary">{k.about}</Text></VStack>)}
        </Grid>
      </Part>
    </OpeningPage>
  );
}

function Results({ answer }: { answer: SearchAnswer }) {
  if (!answer.results.length) return <Text>No pages were found. Try other words.</Text>;
  return (
    <VStack gap={3}>
      {answer.degraded && <Banner status="warning" title="One of the places we search did not answer, so pages may be missing." />}
      {answer.shownFor && <Text color="secondary">Nothing was found for your question. These pages are for “{answer.shownFor}”.</Text>}
      <List hasDividers edge="flush" header={<Heading level={2}>Pages</Heading>}>
        {answer.results.map((r) => (
          <ListItem key={r.url} label={<Link href={r.url} isExternalLink>{r.title}</Link>}
            description={(
              <VStack gap={1}>
                <Text type="supporting" color="secondary" wordBreak="break-word">{[new URL(r.url).hostname, r.publishedDate && dateOf(r.publishedDate)].filter(Boolean).join(', ')}</Text>
                {r.highlights?.map((h, i) => <Text key={i} wordBreak="break-word">{h}</Text>)}
              </VStack>
            )} />
        ))}
      </List>
    </VStack>
  );
}

function Ask() {
  const [query, setQuery] = useState('');
  const [withPassages, setWithPassages] = useState(true);
  const [answer, setAnswer] = useState<SearchAnswer | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [isBusy, setIsBusy] = useState(false);
  const question: Question = { query: query.trim() || SAMPLE.query, numResults: 5, ...(withPassages ? { contents: { highlights: true } } : {}) };
  const ask = async () => {
    if (!query.trim() || isBusy) return;
    setIsBusy(true);
    setProblem(null);
    try { setAnswer(await call<SearchAnswer>('/api/console/try', { method: 'POST', body: question })); menuChanged(); } catch (x) { setProblem(x); setAnswer(null); }
    setIsBusy(false);
  };
  return (
    <Page title="Try it" about="Ask as your code would. It counts as one of your calls today." width="mixed">
      <VStack gap={8}>
        <VStack gap={3}>
          <HStack gap={2} vAlign="end">
            <StackItem size="fill"><TextInput label="Your question" value={query} width="100%" onChange={(text) => setQuery(text.slice(0, 200))} onEnter={() => { void ask(); }} placeholder={SAMPLE.query} /></StackItem>
            <Button variant="primary" label="Search" isLoading={isBusy} onClick={() => { void ask(); }} />
          </HStack>
          <CheckboxInput label="Read the pages and show passages that fit" value={withPassages} onChange={setWithPassages} />
        </VStack>
        <Problem of={problem} />
        {isBusy ? <LoadingRows label="Searching" /> : answer && <Results answer={answer} />}
        <VStack gap={3}>
          <Heading level={2}>The same call as code</Heading>
          <Code question={question} />
          <Text color="secondary">You need a <Link href="/console/keys">key</Link>. Every field is in the <Link href="/openapi.json" isExternalLink>API description</Link>.</Text>
        </VStack>
      </VStack>
    </Page>
  );
}

export default function Try() {
  const { who } = useSession();
  if (who === undefined) return <Page title="Try it" width="mixed"><LoadingRows /></Page>;
  return who ? <Ask /> : <Start />;
}
