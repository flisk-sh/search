// What a person sees when a screen cannot be shown. Without this, React takes the whole page away and leaves it blank.
import { Component, type ReactNode } from 'react';
import { Page } from './Page.tsx';
import { Failed, LoadingRows } from './states.tsx';
import { Stage } from './Show.tsx';

const KEY = 'portal_reloaded';
const PAUSE = 60_000;

/** One reload a minute at most, so a file that stays missing cannot make the page reload forever. */
export const mayReload = (last: string | null, now: number) => !last || !(now - Number(last) < PAUSE);

let isReloading = false;

/** After a deploy, an open tab asks for script files that are gone. A reload gets the new ones. */
export function reloadOnMissingFile() {
  addEventListener('vite:preloadError', () => {
    try {
      if (!mayReload(sessionStorage.getItem(KEY), Date.now())) return;
      sessionStorage.setItem(KEY, String(Date.now()));
    } catch { return; /* storage is blocked, so nothing would stop a second reload: the person decides */ }
    isReloading = true;
    location.reload();
  });
}

export class Guard extends Component<{ title: string; children: ReactNode }, { isBroken: boolean }> {
  override state = { isBroken: false };
  static getDerivedStateFromError() { return { isBroken: true }; }
  override render() {
    const { title, children } = this.props;
    if (!this.state.isBroken) return children;
    return (
      <Page title={title}>
        {isReloading ? <LoadingRows label={`Loading ${title}`} />
          : <Failed title="This page did not open" message="Flisk may have a new version, or your connection dropped." onRetry={() => location.reload()} />}
      </Page>
    );
  }
}

/** Around the menu and everything else that no screen's Guard covers. It names the error, so a person can send it to us. */
export class LastGuard extends Component<{ children: ReactNode }, { error: string }> {
  override state = { error: '' };
  static getDerivedStateFromError(e: unknown) { return { error: String(e).slice(0, 300) }; }
  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return <Stage><Failed title="This page did not open" message={error} onRetry={() => location.reload()} /></Stage>;
  }
}
