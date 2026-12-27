// What a screen shows when it has nothing to show: still loading, failed, empty, missing, signed out. One look everywhere.
import type { ReactNode } from 'react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Button } from '@astryxdesign/core/Button';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Icon, type IconType } from '@astryxdesign/core/Icon';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { ArrowPathIcon, ExclamationTriangleIcon, MapIcon } from '@heroicons/react/24/outline';
import { signInUrl } from './session.tsx';
import { Stage } from './Show.tsx';

/** The shape of rows while they load, so the page does not jump when they arrive. */
export function LoadingRows({ rows = 5, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <VStack gap={3} role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} width="100%" height={40} index={i} />)}
    </VStack>
  );
}

/** Says what went wrong and always offers a way on. */
export function Failed({ title = 'This did not load', message, onRetry }: { title?: string; message: string; onRetry: () => void }) {
  return (
    <EmptyState icon={<Icon icon={ExclamationTriangleIcon} size="lg" />} title={title} description={message} headingLevel={2}
      actions={<Button label="Try again" icon={<Icon icon={ArrowPathIcon} size="sm" />} onClick={onRetry} />} />
  );
}

/** Nothing here yet. Name the first thing to do, and give it a button. */
export function Empty({ icon, title, message, action }: { icon: IconType; title: string; message: string; action?: ReactNode }) {
  return <EmptyState icon={<Icon icon={icon} size="lg" />} title={title} description={message} headingLevel={2} actions={action} />;
}

export function Missing() {
  return (
    <Stage>
      <EmptyState icon={<Icon icon={MapIcon} size="lg" />} title="There is no page here" headingLevel={1}
        description="The address may have a typing mistake, or the page moved." actions={<Button variant="primary" label="Go home" href="/" />} />
    </Stage>
  );
}

/** In place of a page for signed-in people. `title` is that page, so a person who pressed Deploy reads what the sign-in is for. */
export function SignIn({ name, title, icon }: { name: string; title: string; icon: IconType }) {
  return (
    <Stage>
      <VStack gap={6} hAlign="center">
        <Icon icon={icon} size="lg" />
        <VStack gap={2} hAlign="center">
          <Heading level={1} justify="center">{title}</Heading>
          <Text color="secondary" justify="center">{`Sign in to ${name} to open this page. You need a GitHub account. We see your name there, never your password or email.`}</Text>
        </VStack>
        <Button label="Continue with GitHub" variant="primary" size="lg" width="100%" href={signInUrl()} />
      </VStack>
    </Stage>
  );
}

export const PersonPicture = ({ login }: { login: string }) => <Avatar src={`https://github.com/${login}.png?size=48`} name={login} size="xsm" tooltip={false} />;
