import type { ReactNode } from 'react';
import i18n, { locale } from '../i18n';
import { Anchor, Box, Group, Paper, Skeleton, Stack, Text, ThemeIcon, Title } from '@mantine/core';

/** Page title, description and actions on the right. */
export function PageHeader({ title, description, actions, above }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; above?: ReactNode }) {
  return (
    <Group justify="space-between" align="flex-end" mb="lg" wrap="wrap" gap="md">
      <Stack gap={6} style={{ minWidth: 0, flex: '1 1 320px' }}>
        {above}
        {typeof title === 'string' ? <Title order={1}>{title}</Title> : title}
        {description && (
          <Text c="dimmed" size="sm" maw={720} component="div">
            {description}
          </Text>
        )}
      </Stack>
      {actions && (
        <Group gap="xs" wrap="wrap">
          {actions}
        </Group>
      )}
    </Group>
  );
}

/** Page with a max width and the default spacing. */
export function Page({ children, wide, narrow }: { children: ReactNode; wide?: boolean; narrow?: boolean }) {
  return (
    <Box px={{ base: 'md', sm: 'xl' }} py="xl" pb={80} maw={narrow ? 480 : wide ? 1600 : 1280} mx="auto">
      {children}
    </Box>
  );
}

/** Empty state: icon, title, explanation and an action. */
export function Empty({ icon, title, children, action }: { icon?: ReactNode; title?: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <Paper p="xl" withBorder className="empty-state">
      <Stack align="center" gap="sm" py="md">
        {icon && (
          <ThemeIcon size={52} radius="xl" variant="light" color="gray">
            {icon}
          </ThemeIcon>
        )}
        {title && (
          <Text fw={600} size="lg" ta="center">
            {title}
          </Text>
        )}
        {children && (
          <Text c="dimmed" size="sm" ta="center" maw={460} component="div">
            {children}
          </Text>
        )}
        {action && <Box mt={4}>{action}</Box>}
      </Stack>
    </Paper>
  );
}

/** Small section title (uppercase, muted), with an optional icon. */
export function SectionTitle({ children, icon, right }: { children: ReactNode; icon?: ReactNode; right?: ReactNode }) {
  return (
    <Group gap={6} mb={8} justify="space-between" wrap="nowrap">
      <Group gap={6} wrap="nowrap" c="dimmed">
        {icon}
        <Text size="xs" fw={700} c="dimmed" tt="uppercase" style={{ letterSpacing: '.06em' }}>
          {children}
        </Text>
      </Group>
      {right}
    </Group>
  );
}

/** Link that runs an action (without navigating). */
export function ActionLink({ onClick, children, size = 'sm' }: { onClick: () => void; children?: ReactNode; size?: string }) {
  return (
    <Anchor
      component="button"
      type="button"
      size={size}
      onClick={(e: React.MouseEvent) => {
        e.preventDefault();
        onClick();
      }}
    >
      {children}
    </Anchor>
  );
}

/** "Ghost" rows while the list loads. */
export function LoadingRows({ count = 6, height = 72 }: { count?: number; height?: number }) {
  return (
    <Stack gap="xs">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} height={height} radius="lg" />
      ))}
    </Stack>
  );
}

/** Site mark: a little grass block. */
export function BrandMark({ size = 26 }: { size?: number }) {
  return <Box className="brand-mark" w={size} h={size} />;
}

/** "5 min ago", "2 days ago"… in the current language. */
export function timeAgo(ts: number) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return i18n.t('common.justNow');
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto', style: 'short' });
  const m = Math.round(s / 60);
  if (m < 60) return rtf.format(-m, 'minute');
  const h = Math.round(m / 60);
  if (h < 24) return rtf.format(-h, 'hour');
  const d = Math.round(h / 24);
  if (d < 30) return rtf.format(-d, 'day');
  return new Date(ts).toLocaleDateString(locale());
}
