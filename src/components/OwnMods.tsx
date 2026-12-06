import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionIcon, Badge, Box, Button, Card, FileButton, Group, Paper, Select, Stack, Text, TextInput, Tooltip } from '@mantine/core';
import { IconDownload, IconPackage, IconTrash, IconUpload } from '@tabler/icons-react';
import { updatePack, uploadOwnMod } from '../lib/packs';
import { confirmAction, notifyError, notifyOk } from '../lib/notify';
import type { Pack } from '../lib/types';
import { fileSize } from './PackFiles';
import { MAX_OWN_JAR, OWN_DELIVERIES, validHttpsUrl, type OwnDelivery, type OwnMod, type OwnSide } from '../../shared/ownMods';

const SIDES: OwnSide[] = ['both', 'client', 'server'];

/**
 * Custom mods: .jar files that are on neither Modrinth nor CurseForge. They come in through the instance (developer mode) or
 * by upload here; the dev chooses how each one reaches players.
 */
export function OwnModsCard({ pack }: { pack: Pack }) {
  const { t } = useTranslation();
  const own = pack.ownMods ?? [];
  const [busy, setBusy] = useState(false);

  const upload = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    try {
      for (const f of files) {
        if (f.size > MAX_OWN_JAR) {
          notifyError(t('team.own.tooBig', { name: f.name, max: MAX_OWN_JAR / 1024 / 1024 }));
          continue;
        }
        const r = await uploadOwnMod(pack.id, f);
        if (r.warning) notifyOk(r.warning);
        else notifyOk(t('team.own.inDraft', { name: r.mod.name, version: r.mod.version }));
      }
    } catch (e) {
      notifyError((e as Error).message, t('team.own.uploadFailed'));
    } finally {
      setBusy(false);
    }
  };

  const change = (id: string, patch: Partial<OwnMod>) => updatePack(pack.id, { ownMods: own.map((m) => (m.id === id ? { ...m, ...patch } : m)) });
  const remove = (m: OwnMod) =>
    confirmAction({
      title: t('team.own.remove'),
      message: t('team.own.removeMsg', { name: m.name }),
      confirmLabel: t('team.own.removeConfirm'),
      danger: true,
      onConfirm: () => updatePack(pack.id, { ownMods: own.filter((x) => x.id !== m.id) }),
    });

  return (
    <Card p="md">
      <Group justify="space-between" align="flex-start" wrap="nowrap" mb={own.length ? 'sm' : 0}>
        <Box>
          <Group gap={6}>
            <IconPackage size={16} />
            <Text fw={700}>{t('team.own.title')}</Text>
            {own.length > 0 && (
              <Badge size="sm" variant="light" color="gray">
                {own.length}
              </Badge>
            )}
          </Group>
          <Text size="xs" c="dimmed" mt={2}>
            {t('team.own.hint')}
          </Text>
        </Box>
        <FileButton onChange={upload} accept=".jar,application/java-archive" multiple>
          {(props) => (
            <Button {...props} size="xs" variant="light" leftSection={<IconUpload size={14} />} loading={busy} style={{ flexShrink: 0 }}>
              {t('team.own.upload')}
            </Button>
          )}
        </FileButton>
      </Group>

      {own.length > 0 && (
        <Stack gap="xs">
          {own.map((m) => (
            <OwnModRow key={m.id} pack={pack} mod={m} onChange={(p) => change(m.id, p)} onRemove={() => remove(m)} />
          ))}
        </Stack>
      )}
    </Card>
  );
}

function OwnModRow({ pack, mod: m, onChange, onRemove }: { pack: Pack; mod: OwnMod; onChange: (p: Partial<OwnMod>) => void; onRemove: () => void }) {
  const { t } = useTranslation();
  // the link is saved when leaving the field, and only if valid (or empty): while typing, it stays here
  const [url, setUrl] = useState(m.url);
  useEffect(() => setUrl(m.url), [m.url]);
  const urlOk = !url || validHttpsUrl(url);

  return (
    <Paper withBorder p="sm" radius="md">
      <Group justify="space-between" wrap="nowrap" align="flex-start" gap="sm">
        <Box style={{ minWidth: 0, flex: 1 }}>
          <Group gap={6} wrap="nowrap">
            <Text fw={600} truncate>
              {m.name}
            </Text>
            {m.version && (
              <Text size="sm" c="dimmed" style={{ flexShrink: 0 }}>
                {m.version}
              </Text>
            )}
          </Group>
          <Text size="xs" c="dimmed" truncate title={m.file.filename}>
            {m.file.filename} · {fileSize(m.file.size)}
            {m.modKey && ` · ${t('team.own.modId', { id: m.modKey })}`}
          </Text>
        </Box>
        <Group gap={4} wrap="nowrap" style={{ flexShrink: 0 }}>
          <Tooltip label={t('team.own.download')}>
            <ActionIcon variant="subtle" color="gray" component="a" href={`/api/packs/${pack.id}/own-mods/${m.id}/file`} aria-label={t('team.own.downloadName', { name: m.name })}>
              <IconDownload size={16} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label={t('team.own.remove')}>
            <ActionIcon variant="subtle" color="red" onClick={onRemove} aria-label={t('team.own.removeName', { name: m.name })}>
              <IconTrash size={16} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </Group>
      <Group grow gap="xs" mt="xs" align="flex-start">
        <Select
          size="xs"
          label={t('team.own.delivery.label')}
          allowDeselect={false}
          data={OWN_DELIVERIES.map((d) => ({ value: d, label: t(`team.own.delivery.${d}`) }))}
          value={m.delivery}
          onChange={(v) => v && onChange({ delivery: v as OwnDelivery, url: v === 'url' ? m.url : '' })}
        />
        <Select
          size="xs"
          label={t('team.own.side.label')}
          allowDeselect={false}
          data={SIDES.map((s) => ({ value: s, label: t(`team.own.side.${s}`) }))}
          value={m.side}
          onChange={(v) => v && onChange({ side: v as OwnSide })}
        />
      </Group>
      {m.delivery === 'url' && (
        <TextInput
          size="xs"
          mt="xs"
          placeholder={t('team.own.urlPlaceholder')}
          value={url}
          onChange={(e) => setUrl(e.currentTarget.value.trim())}
          onBlur={() => url !== m.url && urlOk && onChange({ url })}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          error={!urlOk ? t('team.own.urlHttps') : !url ? t('team.own.urlMissing') : undefined}
        />
      )}
      <Text size="xs" c="dimmed" mt={6}>
        {t(`team.own.deliveryHint.${m.delivery}`)}
      </Text>
    </Paper>
  );
}
