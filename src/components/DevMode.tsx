import { useCallback, useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Badge, Box, Button, Code, Group, List, Text } from '@mantine/core';
import { IconCode, IconDownload, IconPlugOff } from '@tabler/icons-react';
import { api } from '../lib/api';
import { refreshPack } from '../lib/packs';
import { confirmAction, notifyError, notifyOk } from '../lib/notify';
import type { Pack } from '../lib/types';
import { timeAgo } from './ui';

type DevKey = { active: false } | { active: true; createdAt: number; lastUsedAt: number | null };

/**
 * Developer mode: a kit with a key that lets the Workbench Sync in your instance send the mod list
 * to this pack's draft. The version is still published here on the site.
 */
export function DevModeSection({ pack }: { pack: Pack }) {
  const { t } = useTranslation();
  const [key, setKey] = useState<DevKey | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<DevKey>(`/packs/${pack.id}/dev-key`).then(setKey, () => setKey(null));
  }, [pack.id]);
  useEffect(load, [load]);

  // coming back from the game to the site shows the draft the instance sent
  useEffect(() => {
    if (!key?.active) return;
    const onFocus = () => {
      void refreshPack(pack.id);
      load();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [key?.active, pack.id, load]);

  const download = async (format: 'prism' | 'kit') => {
    setBusy(true);
    try {
      const res = await fetch(`/api/packs/${pack.id}/dev-kit${format === 'prism' ? '?format=prism' : ''}`, { method: 'POST', credentials: 'include' });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? t('common.errors.http', { status: res.status }));
      const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'dev-kit.zip';
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      load();
      notifyOk(format === 'prism' ? t('versions.dev.prismDownloaded') : t('versions.dev.kitDownloaded'));
    } catch (e) {
      notifyError((e as Error).message, t('versions.dev.kitFailed'));
    }
    setBusy(false);
  };

  const askDownload = (format: 'prism' | 'kit') =>
    key?.active
      ? confirmAction({
          title: t('versions.dev.newKeyTitle'),
          message: t('versions.dev.newKeyMsg'),
          confirmLabel: t('versions.dev.newKeyConfirm'),
          onConfirm: () => download(format),
        })
      : void download(format);

  const revoke = () =>
    confirmAction({
      title: t('versions.dev.turnOffTitle'),
      message: t('versions.dev.turnOffMsg'),
      confirmLabel: t('versions.dev.turnOff'),
      danger: true,
      onConfirm: async () => {
        try {
          await api(`/packs/${pack.id}/dev-key`, { method: 'DELETE' });
          load();
          notifyOk(t('versions.dev.turnedOff'));
        } catch (e) {
          notifyError((e as Error).message);
        }
      },
    });

  return (
    <Box mt="lg">
      <Group gap={6} mb={4}>
        <IconCode size={16} />
        <Text size="sm" fw={600}>
          {t('versions.dev.title')}
        </Text>
        {key?.active && (
          <Badge size="xs" color="grass" variant="light">
            {t('versions.dev.on')}
          </Badge>
        )}
      </Group>
      <Text size="xs" c="dimmed" mb={6}>
        <Trans i18nKey="versions.dev.intro" components={{ code: <Code /> }} />
      </Text>
      <List size="xs" c="dimmed" spacing={2} mb="sm">
        <List.Item>{t('versions.dev.bullet1')}</List.Item>
        <List.Item>{t('versions.dev.bullet2')}</List.Item>
        <List.Item>{t('versions.dev.bullet3')}</List.Item>
      </List>
      <Group gap="xs">
        <Button size="xs" variant="light" leftSection={<IconDownload size={14} />} loading={busy} onClick={() => askDownload('prism')}>
          {t('versions.dev.prism')}
        </Button>
        {pack.loader === 'neoforge' && (
          <Button size="xs" variant="subtle" loading={busy} onClick={() => askDownload('kit')}>
            {t('versions.dev.kit')}
          </Button>
        )}
        {key?.active && (
          <Button size="xs" variant="subtle" color="red" leftSection={<IconPlugOff size={14} />} onClick={revoke}>
            {t('versions.dev.turnOff')}
          </Button>
        )}
      </Group>
      {key?.active && (
        <Text size="xs" c="dimmed" mt={6}>
          {t('versions.dev.kitCreated', { when: timeAgo(key.createdAt) })}
          {key.lastUsedAt ? t('versions.dev.lastUsed', { when: timeAgo(key.lastUsedAt) }) : t('versions.dev.notUsed')}.
        </Text>
      )}
    </Box>
  );
}
