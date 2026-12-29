// The whole portal around the screens. src/main.tsx gives it portal.config.tsx and nothing else.
import { Fragment, StrictMode, Suspense, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from '@astryxdesign/core/AppShell';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { LayerProvider } from '@astryxdesign/core/Layer';
import { useHotkeys } from '@astryxdesign/core/hooks';
import { findScreen, type Live, type PortalConfig } from './config.ts';
import { Finder } from './Finder.tsx';
import { Guard, LastGuard, reloadOnMissingFile } from './Guard.tsx';
import { LookProvider, useLook } from './look.tsx';
import { Sidebar, TopBar } from './Menu.tsx';
import { HereContext, pictureAt } from './here.ts';
import { Page } from './Page.tsx';
import { listenToLinks, useRoute } from './router.ts';
import { SessionProvider, useSession } from './session.tsx';
import { LoadingRows, Missing, SignIn } from './states.tsx';

const Waiting = ({ title }: { title: string }) => <Page title={title}><LoadingRows label={`Loading ${title}`} /></Page>;

function Screens({ config, path }: { config: PortalConfig; path: string }) {
  const { who, switched } = useSession();
  const found = findScreen(config.screens, path);
  // The rest belongs to the account this tab was opened with, so it goes away.
  if (switched) return <Page title={config.name} width="text"><Banner status="warning" title={switched} endContent={<Button size="sm" label="Reload" onClick={() => location.assign('/')} />} /></Page>;
  if (!found) return <Missing />;
  const { screen, params } = found;
  if (screen.needsSignIn && who === undefined) return <Waiting title={screen.title} />;
  if (screen.needsSignIn && !who) return <SignIn name={config.name} title={screen.title} icon={config.icon} />;
  const Screen = screen.page;
  return <Guard key={path} title={screen.title}><Suspense fallback={<Waiting title={screen.title} />}><Screen params={params} /></Suspense></Guard>;
}

const nothing: Live = {};
const useNothing = () => nothing;

function Shell({ config }: { config: PortalConfig }) {
  const { useLive = useNothing } = config;
  const live = useLive();
  const { path } = useRoute();
  const { frame } = useLook();
  const [isFinding, setIsFinding] = useState(false);
  const here = useMemo(() => ({ name: config.name, color: config.color ?? 'blue', picture: pictureAt([...live.first ?? [], ...config.menu, ...live.menu ?? []], path) ?? config.picture }), [config, live, path]);
  const search = () => setIsFinding(true);
  useHotkeys([{ keys: 'mod+k', onPress: () => setIsFinding((o) => !o), allowInInputs: true }]);
  useEffect(() => listenToLinks((to) => Boolean(findScreen(config.screens, to))), [config]);
  return (
    <>
      <AppShell variant={frame.background} contentPadding={0}
        topNav={frame.menu === 'side' ? undefined : <TopBar config={config} live={live} path={path} onSearch={search} hasMenu={frame.menu === 'top'} />}
        sideNav={frame.menu === 'top' ? undefined : <Sidebar config={config} live={live} path={path} onSearch={search} hasHeading={frame.menu === 'side'} />}>
        <HereContext value={here}><Screens config={config} path={path} /></HereContext>
      </AppShell>
      <Finder config={config} live={live} isOpen={isFinding} setIsOpen={setIsFinding} />
    </>
  );
}

export function openPortal(config: PortalConfig) {
  const root = document.getElementById('root');
  if (!root) throw new Error('index.html has no #root.');
  const Around = config.around ?? Fragment;
  reloadOnMissingFile();
  createRoot(root).render(
    <StrictMode>
      <LookProvider slug={config.slug} brand={config.theme}><LayerProvider><LastGuard><SessionProvider hasSignIn={!config.hasNoSignIn} whoCookieOf={config.whoFromCookie ? config.slug : undefined}><Around><Shell config={config} /></Around></SessionProvider></LastGuard></LayerProvider></LookProvider>
    </StrictMode>,
  );
}
