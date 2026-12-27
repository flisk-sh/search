// Calls of today and of the last two weeks, and which key made them.
import { List, ListItem } from '@astryxdesign/core/List';
import { VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import Chart from '../../kit/Chart.tsx';
import { Page } from '../../kit/Page.tsx';
import { Failed, LoadingRows } from '../../kit/states.tsx';
import { byKey, hourOf, lastDays, shortDay, type UseAnswer } from '../api.ts';
import { useAsked } from '../parts.tsx';

const calls = (n: number) => `${n} ${n === 1 ? 'call' : 'calls'}`;

export default function Use() {
  const { data, error, load } = useAsked<UseAnswer>('/api/console/use');
  const body = () => {
    if (!data) return error ? <Failed message={error} onRetry={() => { void load(); }} /> : <LoadingRows label="Loading your calls" />;
    const { today } = data;
    const keys = byKey(data);
    return (
      <VStack gap={8}>
        <VStack gap={1}>
          <Heading level={2}>{`${today.left} of ${today.limit} calls left today`}</Heading>
          <Text color="secondary">{`All your keys share them. Counting starts again at ${hourOf(today.resetsAt)}.`}</Text>
        </VStack>
        {data.days.length > 0 && <Chart kind="bar" label="Calls on each of the last 14 days" series={[{ key: 'calls', label: 'Calls' }]} rows={lastDays(data.days, today.day).map((d) => ({ at: shortDay(d.day), calls: d.calls }))} />}
        {keys.length > 0 && (
          <List hasDividers edge="flush" header={<Heading level={2}>The last 30 days</Heading>}>
            {keys.map((k) => <ListItem key={k.id} label={<Text>{k.name}</Text>} endContent={<Text hasTabularNumbers>{calls(k.calls)}</Text>} />)}
          </List>
        )}
        {!data.days.length && <Text color="secondary">You have made no calls yet.</Text>}
      </VStack>
    );
  };
  return <Page title="Use" about="We count your calls. We do not keep what you asked." width="mixed">{body()}</Page>;
}
