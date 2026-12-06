import { useMemo, useState, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import i18n from '../i18n';
import {
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Box,
  Button,
  Card,
  Code,
  CopyButton,
  Grid,
  Group,
  List,
  Menu,
  Modal,
  Paper,
  SegmentedControl,
  Stack,
  Tabs,
  Text,
  Textarea,
  TextInput,
  ThemeIcon,
  Tooltip,
} from '@mantine/core';
import {
  IconAlertTriangle,
  IconDownload,
  IconArrowBackUp,
  IconArrowRight,
  IconArrowUp,
  IconCheck,
  IconCopy,
  IconDots,
  IconFileText,
  IconHistory,
  IconLink,
  IconMinus,
  IconPlus,
  IconRefresh,
  IconRocket,
  IconServer,
  IconStar,
} from '@tabler/icons-react';
import type { ModInfo, ModVersion, Pack } from '../lib/types';
import {
  diffSize,
  deliverableFile,
  diffVersions,
  kitUrl,
  manifestUrl,
  prismUrl,
  syncJarUrl,
  MAX_NOTES,
  MAX_NUMBER,
  promoteVersion,
  publishVersion,
  regenerateShareToken,
  restoreVersion,
  suggestBump,
  suggestNumber,
  usePackVersions,
  type Bump,
  type PackVersion,
  type VersionChannel,
  type VersionDiff,
  type VersionSnapshot,
} from '../lib/packVersions';
import { loaderLabel } from '../lib/packCheck';
import { useVersionsById } from '../lib/mods';
import { DevModeSection } from './DevMode';
import { PackFilesCard } from './PackFiles';
import { InstanceSettingsCard } from './InstanceSettingsCard';
import { gb, prelaunchCommand } from '../../shared/instance';
import { isOwnModId, ownModsMissingLink } from '../../shared/ownMods';
import { ActivityCard, EditorsCard } from './Editors';
import { confirmAction, notifyError, notifyOk } from '../lib/notify';
import { Empty, LoadingRows, SectionTitle, timeAgo } from './ui';

const CHANNEL_COLOR: Record<VersionChannel, string> = { stable: 'grass', test: 'yellow' };
const channelLabel = (c: VersionChannel) => i18n.t(`packVersions.channel.${c}`);

/** The pack's "Versions" tab: draft vs latest version, publishing, history and how to use it in the launcher. */
export function PackVersions({
  pack,
  mods,
  resolved,
  pending,
  errors,
}: {
  pack: Pack;
  mods: Map<string, ModInfo>;
  resolved: Map<string, ModVersion | null>;
  /** mods whose versions are still loading */
  pending: number;
  /** problems (not dismissed) found by the check */
  errors: number;
}) {
  const { t } = useTranslation();
  const { versions, error } = usePackVersions(pack.id);
  const [publishing, setPublishing] = useState(false);
  const latest = versions?.[0];

  const draft: VersionSnapshot = useMemo(
    () => ({
      mcVersion: pack.mcVersion,
      loader: pack.loader,
      loaderVersion: pack.loaderVersion.trim(),
      mods: [
        ...pack.modIds.map((id) => {
          const v = resolved.get(id);
          return { modId: id, name: mods.get(id)?.name ?? id, versionId: v?.id ?? '', versionNumber: v?.versionNumber ?? '?' };
        }),
        ...(pack.ownMods ?? []).map((m) => ({ modId: m.id, name: m.name, versionId: m.file.sha512, versionNumber: m.version || m.file.filename })),
      ],
      files: pack.files ?? [],
      instance: pack.instanceSettings ?? {},
    }),
    [pack, mods, resolved],
  );
  const draftDiff = useMemo(() => diffVersions(latest ?? null, draft), [latest, draft]);

  if (error)
    return (
      <Alert color="red" variant="light" icon={<IconAlertTriangle size={18} />}>
        {error}
      </Alert>
    );
  if (!versions) return <LoadingRows count={3} height={110} />;

  const changes = diffSize(draftDiff);

  return (
    <Grid gap="lg" align="flex-start">
      <Grid.Col span={{ base: 12, lg: 7 }}>
        <Stack gap="lg">
          <Card p="md">
            <Group justify="space-between" align="flex-start" wrap="nowrap" mb="sm">
              <Box>
                <Text fw={700}>{t('packVersions.draft.title')}</Text>
                <Text size="sm" c="dimmed">
                  {!latest
                    ? t('packVersions.draft.nothingPublished')
                    : changes
                      ? t('packVersions.draft.changes', { count: changes, number: latest.number })
                      : t('packVersions.draft.same', { number: latest.number })}
                </Text>
              </Box>
              <Button leftSection={<IconRocket size={16} />} onClick={() => setPublishing(true)} disabled={!pack.modIds.length && !pack.ownMods?.length} style={{ flexShrink: 0 }}>
                {t('packVersions.draft.publish')}
              </Button>
            </Group>
            {latest && changes > 0 && <DiffList diff={draftDiff} />}
          </Card>

          <PackFilesCard pack={pack} />
          <InstanceSettingsCard pack={pack} />

          <Box>
            <SectionTitle icon={<IconHistory size={14} />}>{t('packVersions.history.title')}</SectionTitle>
            {!versions.length ? (
              <Empty icon={<IconHistory size={26} />} title={t('packVersions.history.emptyTitle')}>
                {t('packVersions.history.empty')}
              </Empty>
            ) : (
              <Stack gap="sm">
                {versions.map((v, i) => (
                  <VersionCard key={v.id} pack={pack} version={v} prev={versions[i + 1] ?? null} isLatest={i === 0} />
                ))}
              </Stack>
            )}
          </Box>
        </Stack>
      </Grid.Col>

      <Grid.Col span={{ base: 12, lg: 5 }}>
        <Stack gap="lg">
          <LauncherCard pack={pack} versions={versions} />
          <EditorsCard pack={pack} />
          <ActivityCard pack={pack} />
        </Stack>
      </Grid.Col>

      <PublishModal
        opened={publishing}
        onClose={() => setPublishing(false)}
        pack={pack}
        versions={versions}
        diff={draftDiff}
        draft={draft}
        resolved={resolved}
        mods={mods}
        pending={pending}
        errors={errors}
      />
    </Grid>
  );
}

// ---------------------------------------------------------------- list of changes

function DiffLine({ icon, color, children }: { icon: ReactNode; color: string; children: ReactNode }) {
  return (
    <Group gap={8} wrap="nowrap" align="flex-start">
      <ThemeIcon size={18} radius="xl" variant="light" color={color} mt={1}>
        {icon}
      </ThemeIcon>
      <Text size="sm">{children}</Text>
    </Group>
  );
}

const Arrow = () => <IconArrowRight size={12} style={{ verticalAlign: 'middle', margin: '0 4px', opacity: 0.6 }} />;

/** Changes between two versions, in plain words. */
function DiffList({ diff, limit = 12 }: { diff: VersionDiff; limit?: number }) {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  const lines: ReactNode[] = [];
  if (diff.mc)
    lines.push(
      <DiffLine key="mc" icon={<IconArrowUp size={12} />} color="violet">
        Minecraft {diff.mc[0]}
        <Arrow />
        {diff.mc[1]}
      </DiffLine>,
    );
  if (diff.loader)
    lines.push(
      <DiffLine key="loader" icon={<IconArrowUp size={12} />} color="violet">
        {t('packVersions.diff.loader')} {loaderLabel(diff.loader[0])}
        <Arrow />
        {loaderLabel(diff.loader[1])}
      </DiffLine>,
    );
  if (diff.loaderVersion)
    lines.push(
      <DiffLine key="lv" icon={<IconArrowUp size={12} />} color="violet">
        {t('packVersions.diff.loaderVersion')} {diff.loaderVersion[0] || '—'}
        <Arrow />
        {diff.loaderVersion[1] || '—'}
      </DiffLine>,
    );
  for (const m of diff.added)
    lines.push(
      <DiffLine key={`+${m.modId}`} icon={<IconPlus size={12} />} color="grass">
        <b>{m.name}</b>{' '}
        <Text span size="xs" c="dimmed">
          {m.versionNumber}
        </Text>
      </DiffLine>,
    );
  for (const m of diff.updated)
    lines.push(
      <DiffLine key={`^${m.modId}`} icon={<IconArrowUp size={12} />} color="blue">
        <b>{m.name}</b>{' '}
        <Text span size="xs" c="dimmed">
          {m.from}
          <Arrow />
          {m.to}
        </Text>
      </DiffLine>,
    );
  for (const m of diff.removed)
    lines.push(
      <DiffLine key={`-${m.modId}`} icon={<IconMinus size={12} />} color="red">
        <Text span size="sm" td="line-through" c="dimmed">
          {m.name}
        </Text>
      </DiffLine>,
    );
  if (diff.instance) {
    const [a, b] = diff.instance;
    if ((a.memoryMb ?? 0) !== (b.memoryMb ?? 0) || (a.minMemoryMb ?? 0) !== (b.minMemoryMb ?? 0))
      lines.push(
        <DiffLine key="mem" icon={<IconArrowUp size={12} />} color="violet">
          {t('packVersions.diff.memory')} {gb(a.memoryMb)}
          {a.minMemoryMb ? t('packVersions.diff.min', { value: gb(a.minMemoryMb) }) : ''}
          <Arrow />
          {gb(b.memoryMb)}
          {b.minMemoryMb ? t('packVersions.diff.min', { value: gb(b.minMemoryMb) }) : ''}
        </DiffLine>,
      );
    if ((a.javaArgs ?? '') !== (b.javaArgs ?? ''))
      lines.push(
        <DiffLine key="args" icon={<IconArrowUp size={12} />} color="violet">
          {t('packVersions.diff.javaArgs')}{' '}
          <Text span size="xs" c="dimmed" ff="monospace">
            {b.javaArgs || t('packVersions.diff.none')}
          </Text>
        </DiffLine>,
      );
  }
  const f = diff.files;
  if (f) {
    const fileLine = (key: string, color: string, icon: ReactNode, path: string, label: string, gone = false) =>
      lines.push(
        <DiffLine key={key} icon={icon} color={color}>
          <Text span size="sm" ff="monospace" td={gone ? 'line-through' : undefined} c={gone ? 'dimmed' : undefined}>
            {path}
          </Text>{' '}
          <Text span size="xs" c="dimmed">
            {label}
          </Text>
        </DiffLine>,
      );
    for (const p of f.added) fileLine(`f+${p}`, 'grass', <IconFileText size={12} />, p, t('packVersions.diff.newConfig'));
    for (const p of f.changed) fileLine(`f^${p}`, 'blue', <IconFileText size={12} />, p, t('packVersions.diff.changedConfig'));
    for (const p of f.removed) fileLine(`f-${p}`, 'red', <IconFileText size={12} />, p, t('packVersions.diff.removedConfig'), true);
  }
  if (!lines.length) return null;
  return (
    <Stack gap={6}>
      {all ? lines : lines.slice(0, limit)}
      {lines.length > limit && (
        <Anchor component="button" type="button" size="xs" ta="left" onClick={() => setAll(!all)}>
          {all ? t('packVersions.diff.showLess') : t('packVersions.diff.showMore', { count: lines.length - limit })}
        </Anchor>
      )}
    </Stack>
  );
}

function DiffSummary({ diff }: { diff: VersionDiff }) {
  const { t } = useTranslation();
  const parts: ReactNode[] = [];
  if (diff.added.length)
    parts.push(
      <Text key="a" span c="grass.4">
        +{diff.added.length}
      </Text>,
    );
  if (diff.updated.length)
    parts.push(
      <Text key="u" span c="blue.4">
        ↑{diff.updated.length}
      </Text>,
    );
  if (diff.removed.length)
    parts.push(
      <Text key="r" span c="red.4">
        −{diff.removed.length}
      </Text>,
    );
  const files = (diff.files?.added.length ?? 0) + (diff.files?.changed.length ?? 0) + (diff.files?.removed.length ?? 0);
  if (files)
    parts.push(
      <Text key="f" span c="gray.5">
        {t('packVersions.diff.configs', { count: files })}
      </Text>,
    );
  if (diff.mc || diff.loader || diff.loaderVersion || diff.instance)
    parts.push(
      <Text key="l" span c="violet.4">
        loader/MC
      </Text>,
    );
  if (!parts.length) return null;
  return (
    <Group gap={8} fz="xs" fw={600}>
      {parts}
    </Group>
  );
}

// ---------------------------------------------------------------- one version in the history

function VersionCard({ pack, version: v, prev, isLatest }: { pack: Pack; version: PackVersion; prev: PackVersion | null; isLatest: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(isLatest);
  const diff = useMemo(() => diffVersions(prev, v), [prev, v]);

  const restore = () =>
    confirmAction({
      title: t('packVersions.card.restoreTitle', { number: v.number }),
      message: t('packVersions.card.restoreMsg'),
      confirmLabel: t('packVersions.card.restore'),
      onConfirm: () =>
        restoreVersion(pack.id, v.id).then(
          () => notifyOk(t('packVersions.card.restored', { number: v.number }), t('packVersions.card.restoredTitle')),
          (e) => notifyError((e as Error).message),
        ),
    });
  const promote = () =>
    confirmAction({
      title: t('packVersions.card.promoteTitle', { number: v.number }),
      message: t('packVersions.card.promoteMsg'),
      confirmLabel: t('packVersions.card.promote'),
      onConfirm: () =>
        promoteVersion(pack.id, v.id).then(
          () => notifyOk(t('packVersions.card.promoted', { number: v.number })),
          (e) => notifyError((e as Error).message),
        ),
    });
  const copyLink = () => navigator.clipboard.writeText(manifestUrl(pack, v.id)).then(() => notifyOk(t('packVersions.card.linkCopied')));

  return (
    <Paper withBorder p="md">
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <Box style={{ minWidth: 0 }}>
          <Group gap="xs">
            <Text fw={700} size="lg">
              {v.number}
            </Text>
            <Badge variant="light" color={CHANNEL_COLOR[v.channel]} size="sm">
              {channelLabel(v.channel)}
            </Badge>
            {isLatest && (
              <Badge variant="outline" color="gray" size="sm">
                {t('packVersions.card.latest')}
              </Badge>
            )}
          </Group>
          <Text size="xs" c="dimmed">
            {t('packVersions.card.meta', { when: timeAgo(v.createdAt), mc: v.mcVersion, loader: loaderLabel(v.loader), loaderVersion: v.loaderVersion, mods: v.mods.length })}
            {v.files?.length ? ` · ${t('packVersions.diff.configs', { count: v.files.length })}` : ''}
          </Text>
        </Box>
        <Menu position="bottom-end" width={240}>
          <Menu.Target>
            <ActionIcon variant="subtle" color="gray" aria-label={t('packVersions.card.actions')}>
              <IconDots size={18} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item leftSection={<IconLink size={16} />} onClick={copyLink}>
              {t('packVersions.card.copyLink')}
            </Menu.Item>
            {v.channel === 'test' && (
              <Menu.Item leftSection={<IconStar size={16} />} onClick={promote}>
                {t('packVersions.card.promote')}
              </Menu.Item>
            )}
            <Menu.Item leftSection={<IconArrowBackUp size={16} />} onClick={restore}>
              {t('packVersions.card.restoreAsDraft')}
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </Group>

      {v.notes && (
        <Text size="sm" mt="sm" style={{ whiteSpace: 'pre-wrap' }}>
          {v.notes}
        </Text>
      )}

      <Group justify="space-between" mt="sm">
        {prev ? (
          <DiffSummary diff={diff} />
        ) : (
          <Text size="xs" c="dimmed">
            {t('packVersions.card.first')}
          </Text>
        )}
        {prev && diffSize(diff) > 0 && (
          <Anchor component="button" type="button" size="xs" onClick={() => setOpen(!open)}>
            {open ? t('packVersions.card.hideChanges') : t('packVersions.card.showChanges')}
          </Anchor>
        )}
      </Group>
      {prev && open && diffSize(diff) > 0 && (
        <Box mt="sm">
          <DiffList diff={diff} />
        </Box>
      )}
    </Paper>
  );
}

// ---------------------------------------------------------------- publish

function PublishModal({
  opened,
  onClose,
  pack,
  versions,
  diff,
  draft,
  resolved,
  mods,
  pending,
  errors,
}: {
  opened: boolean;
  onClose: () => void;
  pack: Pack;
  versions: PackVersion[];
  diff: VersionDiff;
  draft: VersionSnapshot;
  resolved: Map<string, ModVersion | null>;
  mods: Map<string, ModInfo>;
  pending: number;
  errors: number;
}) {
  const { t } = useTranslation();
  const latest = versions[0];
  const [bump, setBump] = useState<Bump>('patch');
  const [number, setNumber] = useState('');
  const [channel, setChannel] = useState<VersionChannel>('stable');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  // on open, suggest the kind of change and the number
  const [lastOpen, setLastOpen] = useState(false);
  if (opened !== lastOpen) {
    setLastOpen(opened);
    if (opened) {
      const b = suggestBump(diff);
      setBump(b);
      setNumber(suggestNumber(latest?.number, b));
      setNotes('');
    }
  }

  const missing = pack.modIds.filter((id) => !deliverableFile(resolved.get(id)?.file)).map((id) => mods.get(id)?.name ?? id);
  const n = number.trim();
  const duplicate = versions.some((v) => v.number === n);
  const noLink = ownModsMissingLink(pack.ownMods ?? []);
  const blockers = [
    ...(pending ? [t('packVersions.publish.waitPending', { count: pending })] : []),
    ...(!pack.loaderVersion.trim() ? [t('packVersions.publish.noLoaderVersion')] : []),
    ...(missing.length && !pending
      ? [t('packVersions.publish.noFile', { list: missing.slice(0, 6).join(', ') + (missing.length > 6 ? t('packVersions.publish.andMore', { count: missing.length - 6 }) : '') })]
      : []),
    ...(noLink.length ? [t('packVersions.publish.missingLink', { list: noLink.join(', ') })] : []),
  ];
  const canPublish = !blockers.length && !!n && n.length <= MAX_NUMBER && !duplicate && !busy;

  const submit = async () => {
    setBusy(true);
    try {
      const versionsMap = Object.fromEntries(draft.mods.filter((m) => m.versionId && !isOwnModId(m.modId)).map((m) => [m.modId, m.versionId]));
      const v = await publishVersion(pack.id, { number: n, channel, notes: notes.trim(), versions: versionsMap });
      notifyOk(t('packVersions.publish.published', { channel: channelLabel(channel), number: v.number }), t('packVersions.publish.publishedTitle', { number: v.number }));
      onClose();
    } catch (e) {
      notifyError((e as Error).message, t('packVersions.publish.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} title={<Text fw={700}>{t('packVersions.publish.title')}</Text>} size="lg">
      <Stack gap="md">
        {latest && (
          <Box>
            <Text size="sm" fw={500} mb={6}>
              {t('packVersions.publish.bump')}
            </Text>
            <SegmentedControl
              fullWidth
              value={bump}
              onChange={(b) => {
                setBump(b as Bump);
                const s = suggestNumber(latest.number, b as Bump);
                if (s) setNumber(s);
              }}
              data={(['patch', 'minor', 'major'] as Bump[]).map((b) => ({ value: b, label: t(`packVersions.bump.${b}`) }))}
            />
          </Box>
        )}
        <Group grow align="flex-start">
          <TextInput
            label={t('packVersions.publish.number')}
            description={latest ? t('packVersions.publish.previous', { number: latest.number }) : t('packVersions.publish.firstHint')}
            value={number}
            onChange={(e) => setNumber(e.currentTarget.value)}
            maxLength={MAX_NUMBER}
            error={duplicate ? t('packVersions.publish.duplicate') : undefined}
            data-autofocus
          />
          <Box>
            <Text size="sm" fw={500}>
              {t('packVersions.publish.channel')}
            </Text>
            <Text size="xs" c="dimmed" mb={6}>
              {channel === 'stable' ? t('packVersions.publish.stableHint') : t('packVersions.publish.testHint')}
            </Text>
            <SegmentedControl
              fullWidth
              value={channel}
              onChange={(c) => setChannel(c as VersionChannel)}
              data={[
                { value: 'stable', label: channelLabel('stable') },
                { value: 'test', label: channelLabel('test') },
              ]}
            />
          </Box>
        </Group>
        <Textarea
          label={t('packVersions.publish.notes')}
          description={t('packVersions.publish.notesHint')}
          placeholder={t('packVersions.publish.notesPlaceholder')}
          autosize
          minRows={3}
          maxRows={8}
          maxLength={MAX_NOTES}
          value={notes}
          onChange={(e) => setNotes(e.currentTarget.value)}
        />

        <Paper withBorder p="sm" bg="dark.7">
          <Text size="sm" fw={600} mb={6}>
            {latest
              ? t('packVersions.publish.whatChanges', { number: latest.number })
              : t('packVersions.publish.firstSummary', { mods: draft.mods.length }) + (draft.files.length ? ` · ${t('packVersions.diff.configs', { count: draft.files.length })}` : '')}
          </Text>
          {latest ? (
            diffSize(diff) ? (
              <DiffList diff={diff} limit={8} />
            ) : (
              <Text size="sm" c="dimmed">
                {t('packVersions.publish.nothingChanged')}
              </Text>
            )
          ) : (
            <Text size="sm" c="dimmed">
              Minecraft {pack.mcVersion} · {loaderLabel(pack.loader)} {pack.loaderVersion || t('packVersions.publish.noVersion')}
            </Text>
          )}
        </Paper>

        {blockers.length > 0 && (
          <Alert color="red" variant="light" icon={<IconAlertTriangle size={18} />} title={t('packVersions.publish.blockersTitle')}>
            <List size="sm" spacing={4}>
              {blockers.map((b) => (
                <List.Item key={b}>{b}</List.Item>
              ))}
            </List>
          </Alert>
        )}
        {!blockers.length && errors > 0 && (
          <Alert color="yellow" variant="light" icon={<IconAlertTriangle size={18} />}>
            {t('packVersions.publish.problems', { count: errors })}
          </Alert>
        )}

        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button leftSection={<IconRocket size={16} />} onClick={submit} disabled={!canPublish} loading={busy}>
            {n ? t('packVersions.publish.submit', { number: n }) : t('packVersions.publish.submitEmpty')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

// ---------------------------------------------------------------- use in the launcher

function CopyField({ value, label }: { value: string; label?: string }) {
  const { t } = useTranslation();
  return (
    <Group gap={6} wrap="nowrap" align="flex-start">
      <Code block style={{ flex: 1, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }} aria-label={label}>
        {value}
      </Code>
      <CopyButton value={value}>
        {({ copied, copy }) => (
          <Tooltip label={copied ? t('common.copied') : t('common.copy')}>
            <ActionIcon variant={copied ? 'light' : 'default'} color={copied ? 'grass' : undefined} onClick={copy} size="lg" aria-label={t('common.copy')}>
              {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
            </ActionIcon>
          </Tooltip>
        )}
      </CopyButton>
    </Group>
  );
}

function LauncherCard({ pack, versions }: { pack: Pack; versions: PackVersion[] }) {
  const { t } = useTranslation();
  const [channel, setChannel] = useState<VersionChannel>('test');
  const [how, setHow] = useState<string | null>('prism');
  const url = manifestUrl(pack, channel);
  const current = channel === 'stable' ? versions.find((v) => v.channel === 'stable') : versions[0];
  const mc = current?.mcVersion ?? pack.mcVersion;
  const loader = current?.loader ?? pack.loader;
  // the published version doesn't record whether the CurseForge author allows downloads by other apps: ask now
  const cfFiles = useVersionsById(current?.mods.filter((m) => m.modId.startsWith('cf-')).map((m) => m.versionId) ?? []);
  const manual =
    current?.mods.filter((m) => {
      const f = cfFiles.get(m.versionId)?.file;
      return f && !f.url && f.manualUrl;
    }) ?? [];

  const regenerate = () =>
    confirmAction({
      title: t('packVersions.launcher.regenerateTitle'),
      message: t('packVersions.launcher.regenerateMsg'),
      confirmLabel: t('packVersions.launcher.regenerate'),
      danger: true,
      onConfirm: () =>
        regenerateShareToken(pack.id).then(
          () => notifyOk(t('packVersions.launcher.regenerated')),
          (e) => notifyError((e as Error).message),
        ),
    });

  return (
    <Card p="md">
      <SectionTitle icon={<IconLink size={14} />}>{t('packVersions.launcher.title')}</SectionTitle>
      <Text size="sm" c="dimmed" mb="md">
        <Trans i18nKey="packVersions.launcher.intro" components={{ b: <b /> }} />
      </Text>

      <SegmentedControl
        fullWidth
        mb={6}
        value={channel}
        onChange={(c) => setChannel(c as VersionChannel)}
        data={[
          { value: 'test', label: t('packVersions.launcher.channelTest') },
          { value: 'stable', label: t('packVersions.launcher.channelStable') },
        ]}
      />
      <Text size="xs" c="dimmed" mb="sm">
        {channel === 'test' ? t('packVersions.launcher.testHint') : t('packVersions.launcher.stableHint')} {current ? t('packVersions.launcher.nowDelivers', { number: current.number }) : ''}
      </Text>
      {manual.length > 0 && (
        <Alert color="blue" variant="light" p="xs" mb="sm" icon={<IconDownload size={16} />}>
          <Text size="xs">
            {t('packVersions.launcher.manual', {
              count: manual.length,
              list:
                manual
                  .slice(0, 5)
                  .map((m) => m.name)
                  .join(', ') + (manual.length > 5 ? t('packVersions.publish.andMore', { count: manual.length - 5 }) : ''),
            })}
          </Text>
        </Alert>
      )}
      {!current && (
        <Alert color="gray" variant="light" p="xs" mb="sm">
          <Text size="xs">{channel === 'stable' ? t('packVersions.launcher.noStable') : t('packVersions.launcher.noVersion')}</Text>
        </Alert>
      )}

      <Tabs value={how} onChange={setHow} mt="md" variant="outline">
        <Tabs.List grow>
          <Tabs.Tab value="prism">{t('packVersions.launcher.tabPrism')}</Tabs.Tab>
          <Tabs.Tab value="existing">{t('packVersions.launcher.tabExisting')}</Tabs.Tab>
          <Tabs.Tab value="mod">{t('packVersions.launcher.tabOther')}</Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="prism" pt="sm">
          <List type="ordered" size="sm" spacing={8}>
            <List.Item>
              {t('packVersions.launcher.prism.step1')}
              <Box mt={6}>
                <Button component="a" href={prismUrl(pack, channel)} download size="xs" leftSection={<IconDownload size={14} />} disabled={!current}>
                  {t('packVersions.launcher.prism.download', { channel: channelLabel(channel) })}
                </Button>
              </Box>
            </List.Item>
            <List.Item>
              <Trans
                i18nKey="packVersions.launcher.prism.step2"
                values={{
                  mc,
                  loader: loaderLabel(loader),
                  loaderVersion: current?.loaderVersion ?? pack.loaderVersion,
                  memory: current?.instance?.memoryMb ? t('packVersions.launcher.prism.memory', { value: gb(current.instance.memoryMb) }) : '',
                }}
                components={{ b: <b /> }}
              />
            </List.Item>
            <List.Item>{t('packVersions.launcher.prism.step3')}</List.Item>
          </List>
          <Text size="xs" c="dimmed" mt="sm">
            <Trans i18nKey="packVersions.launcher.prism.note" components={{ code: <Code /> }} />
          </Text>
        </Tabs.Panel>

        <Tabs.Panel value="existing" pt="sm">
          <List type="ordered" size="sm" spacing={8}>
            <List.Item>
              <Trans i18nKey="packVersions.launcher.existing.step1" components={{ link: <Anchor href={syncJarUrl} size="sm" download />, code: <Code /> }} />
            </List.Item>
            <List.Item>
              <Trans i18nKey="packVersions.launcher.existing.step2" components={{ b: <b /> }} />
              <Box mt={6}>
                <CopyField value={prelaunchCommand(url)} label={t('packVersions.launcher.existing.commandLabel')} />
              </Box>
            </List.Item>
            <List.Item>{t('packVersions.launcher.existing.step3', { mc, loader: loaderLabel(loader) })}</List.Item>
          </List>
        </Tabs.Panel>

        <Tabs.Panel value="mod" pt="sm">
          {loader !== 'neoforge' && (
            <Alert color="yellow" variant="light" icon={<IconAlertTriangle size={18} />} mb="sm">
              {t('packVersions.launcher.mod.onlyNeoforge', { loader: loaderLabel(loader) })}
            </Alert>
          )}
          <Text size="xs" c="dimmed" mb="xs">
            {t('packVersions.launcher.mod.intro')}
          </Text>
          <List type="ordered" size="sm" spacing={8}>
            <List.Item>
              <Trans i18nKey="packVersions.launcher.mod.step1" values={{ mc, loader: loaderLabel(loader), loaderVersion: current?.loaderVersion ?? pack.loaderVersion }} components={{ b: <b /> }} />
            </List.Item>
            <List.Item>
              <Trans i18nKey="packVersions.launcher.mod.step2" components={{ code: <Code /> }} />
              <Box mt={6}>
                <Button component="a" href={kitUrl(pack, channel)} download size="xs" variant="light" leftSection={<IconDownload size={14} />} disabled={!current}>
                  {t('packVersions.launcher.mod.download', { channel: channelLabel(channel) })}
                </Button>
              </Box>
            </List.Item>
            <List.Item>{t('packVersions.launcher.mod.step3')}</List.Item>
          </List>
          <Text size="xs" c="dimmed" mt="sm" mb={6}>
            <Trans i18nKey="packVersions.launcher.mod.jarOnly" components={{ link: <Anchor href={syncJarUrl} size="xs" download />, code: <Code /> }} />
          </Text>
          <CopyField value={url} label={t('packVersions.launcher.mod.linkLabel')} />
        </Tabs.Panel>
      </Tabs>

      <Group gap={6} mt="lg" mb={4}>
        <IconServer size={16} />
        <Text size="sm" fw={600}>
          {t('packVersions.launcher.server')}
        </Text>
      </Group>
      <Text size="xs" c="dimmed">
        {t('packVersions.launcher.serverHint')}
      </Text>

      <DevModeSection pack={pack} />

      {pack.role === 'owner' && (
        <Button variant="subtle" color="red" size="compact-sm" mt="lg" leftSection={<IconRefresh size={14} />} onClick={regenerate}>
          {t('packVersions.launcher.regenerate')}
        </Button>
      )}
    </Card>
  );
}
