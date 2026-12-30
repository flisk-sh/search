// Requests of today and of the last two weeks, and which key made them.
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import Chart from '../../kit/Chart.tsx';
import { Page } from '../../kit/Page.tsx';
import { Failed, LoadingRows } from '../../kit/states.tsx';
import { byKey, hourOf, lastDays, shortDay, type UseAnswer } from '../api.ts';
import { useAsked } from '../parts.tsx';

const requests = (n: number) => `${n} ${n === 1 ? 'request' : 'requests'}`;

export default function Use() {
  const { data, error, load } = useAsked<UseAnswer>('/api/console/use');
  const body = () => {
    if (!data) return error ? <Failed message={error} onRetry={() => { void load(); }} /> : <LoadingRows label="Loading your requests" />;
    const { today } = data;
    const keys = byKey(data);
    return (
      <VStack gap={8}>
        <VStack gap={1}>
          <Heading level={2}>{`${today.left} of ${today.limit} requests left today`}</Heading>
          <Text color="secondary">{`All your keys share them. Counting starts again at ${hourOf(today.resetsAt)}.`}</Text>
        </VStack>
        {data.days.length > 0 && <Chart kind="bar" label="Requests on each of the last 14 days" series={[{ key: 'calls', label: 'Requests' }]} rows={lastDays(data.days, today.day).map((d) => ({ at: shortDay(d.day), calls: d.calls }))} />}
        {keys.length > 0 && (
          <List hasDividers edge="flush" header={<Heading level={2}>The last 30 days</Heading>}>
            {keys.map((k) => <ListItem key={k.id} label={<Text>{k.name}</Text>} endContent={<Text hasTabularNumbers>{requests(k.calls)}</Text>} />)}
          </List>
        )}
        <Text color="secondary"><Link href="https://platform.flisk.si/usage" isExternalLink>Your usage across all of Flisk</Link></Text>
        {!data.days.length && <Text color="secondary">You have made no requests yet.</Text>}
      </VStack>
    );
  };
  return <Page title="Usage" about="We count your requests. We do not keep what you asked." width="mixed">{body()}</Page>;
}
