// The person's repositories under a box that asks for one: press a row and it is chosen. Typing narrows the list (docs/adr/0013).
// Signed out, or when GitHub does not answer, nothing is shown and the box works as before.
import { useEffect, useRef, useState } from 'react';
import { List, ListItem } from '@astryxdesign/core/List';
import { Spinner } from '@astryxdesign/core/Spinner';
import { VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { matching, myRepos, namedOwner, reposOf, type Repo } from './repos.ts';
import { useSession } from './session.tsx';
import { LoadingRows } from './states.tsx';

interface Props {
  /** What is in the box now. */
  query: string;
  /** Gets owner/name. A promise keeps the row busy until it ends. */
  onPick: (repo: string) => void | Promise<void>;
  label?: string;
}

export function RepoPicks({ query, onPick, label = 'Your repositories' }: Props) {
  const { who } = useSession();
  const login = who?.login ?? '';
  const owner = namedOwner(query);
  // null while the first answer is on its way.
  const [mine, setMine] = useState<Repo[] | null>(null);
  const [theirs, setTheirs] = useState<{ owner: string; repos: Repo[] }>({ owner: '', repos: [] });
  const [picked, setPicked] = useState('');
  const isBusy = useRef(false);
  useEffect(() => {
    if (!login) return;
    let isHere = true;
    myRepos(login).then((r) => { if (isHere) setMine(r); }, () => { if (isHere) setMine([]); });
    return () => { isHere = false; };
  }, [login]);
  // Another account named before the slash. One call, when the slash is typed.
  useEffect(() => {
    if (!login || !owner || mine === null || mine.some((r) => r.name.toLowerCase().startsWith(`${owner}/`))) return;
    let isHere = true;
    reposOf(owner).then((repos) => { if (isHere) setTheirs({ owner, repos }); }, () => {});
    return () => { isHere = false; };
  }, [login, owner, mine]);
  if (!login) return null;
  if (mine === null) return <LoadingRows rows={3} label="Loading your repositories" />;
  const rows = matching(owner && theirs.owner === owner ? [...mine, ...theirs.repos] : mine, query);
  if (!rows.length) return null;
  const pick = async (name: string) => {
    if (isBusy.current) return;
    isBusy.current = true;
    setPicked(name);
    try { await onPick(name); } finally { isBusy.current = false; setPicked(''); }
  };
  return (
    <VStack gap={1}>
      <List hasDividers header={<Text type="supporting" color="secondary">{label}</Text>}>
        {rows.map((r) => <ListItem key={r.name} label={r.name} description={r.description || undefined} onClick={() => { void pick(r.name); }}
          endContent={picked === r.name ? <Spinner size="sm" aria-label="Working" /> : undefined} />)}
      </List>
      <Text type="supporting" color="secondary">A private repository is not listed here. Type its name.</Text>
    </VStack>
  );
}
