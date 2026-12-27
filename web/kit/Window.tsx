// Another Flisk app, whole, inside a screen. Only for an app that has a page made for it (chat.flisk.si/embed); a list, a number or a
// button is a screen of our own. This is the one file that may use a frame (docs/adr/0002-only-astryx.md).
// The app must allow this portal in its frame-ancestors, and the portal must name the app in the frame-src of public/_headers.
// They share no sign-in. `tell` is the only thing the app gets, so never put a token or a secret in it.
import { useEffect, useRef } from 'react';

export interface WindowProps {
  /** What is inside, for people who hear the page. */
  title: string;
  src: `https://${string}`;
  /** Sent to the app each time its page says it is ready (a message whose type ends with ":ready"), and when it changes. */
  tell?: { type: string } & Record<string, unknown>;
}

/** True for the message with which the app in the window says that it listens. */
export const isReady = (e: Pick<MessageEvent, 'origin' | 'source' | 'data'>, src: string, inside: unknown) =>
  e.source === inside && e.origin === new URL(src).origin && String((e.data as { type?: unknown } | null)?.type).endsWith(':ready');

/** Fills its parent. Put it in a <Page isFilled>. */
export function Window({ title, src, tell }: WindowProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const isListening = useRef(false);
  const said = JSON.stringify(tell);
  useEffect(() => {
    const send = () => { if (said) frame.current?.contentWindow?.postMessage(JSON.parse(said), new URL(src).origin); };
    const hear = (e: MessageEvent) => { if (isReady(e, src, frame.current?.contentWindow)) { isListening.current = true; send(); } };
    addEventListener('message', hear);
    if (isListening.current) send();
    return () => removeEventListener('message', hear);
  }, [src, said]);
  return <iframe ref={frame} title={title} src={src} width="100%" height="100%" frameBorder="0" allow="clipboard-write" referrerPolicy="strict-origin" />;
}
