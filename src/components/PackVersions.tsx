import { useMemo, useState, type ReactNode } from 'react';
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
  BUMP_LABEL,
  CHANNEL_LABEL,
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
import { isOwnModId, ownModProblems } from '../../shared/ownMods';
import { ActivityCard, EditorsCard } from './Editors';
import { confirmAction, notifyError, notifyOk } from '../lib/notify';
import { Empty, LoadingRows, SectionTitle, timeAgo } from './ui';

const CHANNEL_COLOR: Record<VersionChannel, string> = { stable: 'grass', test: 'yellow' };

/** Aba "Versões" do pack: rascunho x última versão, publicar, histórico e como usar no launcher. */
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
  /** mods com versões ainda carregando */
  pending: number;
  /** problemas (não ignorados) na verificação */
  errors: number;
}) {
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
                <Text fw={700}>Rascunho atual</Text>
                <Text size="sm" c="dimmed">
                  {!latest
                    ? 'Nada publicado ainda. Publique a primeira versão para o launcher poder instalar o pack.'
                    : changes
                      ? `${changes} mudança${changes > 1 ? 's' : ''} desde a ${latest.number}`
                      : `Igual à ${latest.number} — nada novo para publicar.`}
                </Text>
              </Box>
              <Button leftSection={<IconRocket size={16} />} onClick={() => setPublishing(true)} disabled={!pack.modIds.length && !pack.ownMods?.length} style={{ flexShrink: 0 }}>
                Publicar versão
              </Button>
            </Group>
            {latest && changes > 0 && <DiffList diff={draftDiff} />}
          </Card>

          <PackFilesCard pack={pack} />
          <InstanceSettingsCard pack={pack} />

          <Box>
            <SectionTitle icon={<IconHistory size={14} />}>Histórico</SectionTitle>
            {!versions.length ? (
              <Empty icon={<IconHistory size={26} />} title="Nenhuma versão publicada">
                Cada versão é um retrato fixo do pack: os mods, as versões exatas e o loader. Quem instalou pelo link recebe a nova versão na próxima vez que abrir o jogo.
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

// ---------------------------------------------------------------- lista de mudanças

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

/** Mudanças entre duas versões, em linguagem de gente. */
function DiffList({ diff, limit = 12 }: { diff: VersionDiff; limit?: number }) {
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
        Loader {loaderLabel(diff.loader[0])}
        <Arrow />
        {loaderLabel(diff.loader[1])}
      </DiffLine>,
    );
  if (diff.loaderVersion)
    lines.push(
      <DiffLine key="lv" icon={<IconArrowUp size={12} />} color="violet">
        Versão do loader {diff.loaderVersion[0] || '—'}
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
          Memória recomendada {gb(a.memoryMb)}
          {a.minMemoryMb ? ` (mín. ${gb(a.minMemoryMb)})` : ''}
          <Arrow />
          {gb(b.memoryMb)}
          {b.minMemoryMb ? ` (mín. ${gb(b.minMemoryMb)})` : ''}
        </DiffLine>,
      );
    if ((a.javaArgs ?? '') !== (b.javaArgs ?? ''))
      lines.push(
        <DiffLine key="args" icon={<IconArrowUp size={12} />} color="violet">
          Argumentos Java{' '}
          <Text span size="xs" c="dimmed" ff="monospace">
            {b.javaArgs || 'nenhum'}
          </Text>
        </DiffLine>,
      );
  }
  const f = diff.files;
  if (f) {
    const fileLine = (key: string, color: string, icon: ReactNode, path: string, label: string) =>
      lines.push(
        <DiffLine key={key} icon={icon} color={color}>
          <Text span size="sm" ff="monospace" td={label === 'sai do pack' ? 'line-through' : undefined} c={label === 'sai do pack' ? 'dimmed' : undefined}>
            {path}
          </Text>{' '}
          <Text span size="xs" c="dimmed">
            {label}
          </Text>
        </DiffLine>,
      );
    for (const p of f.added) fileLine(`f+${p}`, 'grass', <IconFileText size={12} />, p, 'config novo');
    for (const p of f.changed) fileLine(`f^${p}`, 'blue', <IconFileText size={12} />, p, 'config mudou');
    for (const p of f.removed) fileLine(`f-${p}`, 'red', <IconFileText size={12} />, p, 'sai do pack');
  }
  if (!lines.length) return null;
  return (
    <Stack gap={6}>
      {all ? lines : lines.slice(0, limit)}
      {lines.length > limit && (
        <Anchor component="button" type="button" size="xs" ta="left" onClick={() => setAll(!all)}>
          {all ? 'Mostrar menos' : `Mostrar mais ${lines.length - limit}`}
        </Anchor>
      )}
    </Stack>
  );
}

function DiffSummary({ diff }: { diff: VersionDiff }) {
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
        {files} config{files > 1 ? 's' : ''}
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

// ---------------------------------------------------------------- uma versão no histórico

function VersionCard({ pack, version: v, prev, isLatest }: { pack: Pack; version: PackVersion; prev: PackVersion | null; isLatest: boolean }) {
  const [open, setOpen] = useState(isLatest);
  const diff = useMemo(() => diffVersions(prev, v), [prev, v]);

  const restore = () =>
    confirmAction({
      title: `Restaurar a ${v.number}?`,
      message: 'O rascunho do pack volta a ter exatamente os mods, as versões e o loader desta versão (as versões dos mods ficam fixadas). As versões publicadas não mudam.',
      confirmLabel: 'Restaurar',
      onConfirm: () =>
        restoreVersion(pack.id, v.id).then(
          () => notifyOk(`O rascunho agora é igual à ${v.number}.`, 'Restaurado'),
          (e) => notifyError((e as Error).message),
        ),
    });
  const promote = () =>
    confirmAction({
      title: `Marcar a ${v.number} como estável?`,
      message: 'Ela passa a ser entregue também no canal Estável (para os jogadores), se for a estável mais recente.',
      confirmLabel: 'Marcar como estável',
      onConfirm: () =>
        promoteVersion(pack.id, v.id).then(
          () => notifyOk(`${v.number} agora é estável.`),
          (e) => notifyError((e as Error).message),
        ),
    });
  const copyLink = () => navigator.clipboard.writeText(manifestUrl(pack, v.id)).then(() => notifyOk('Link desta versão copiado.'));

  return (
    <Paper withBorder p="md">
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <Box style={{ minWidth: 0 }}>
          <Group gap="xs">
            <Text fw={700} size="lg">
              {v.number}
            </Text>
            <Badge variant="light" color={CHANNEL_COLOR[v.channel]} size="sm">
              {CHANNEL_LABEL[v.channel]}
            </Badge>
            {isLatest && (
              <Badge variant="outline" color="gray" size="sm">
                mais recente
              </Badge>
            )}
          </Group>
          <Text size="xs" c="dimmed">
            {timeAgo(v.createdAt)} · Minecraft {v.mcVersion} · {loaderLabel(v.loader)} {v.loaderVersion} · {v.mods.length} mods
            {v.files?.length ? ` · ${v.files.length} config${v.files.length > 1 ? 's' : ''}` : ''}
          </Text>
        </Box>
        <Menu position="bottom-end" width={240}>
          <Menu.Target>
            <ActionIcon variant="subtle" color="gray" aria-label="Ações da versão">
              <IconDots size={18} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item leftSection={<IconLink size={16} />} onClick={copyLink}>
              Copiar link desta versão
            </Menu.Item>
            {v.channel === 'test' && (
              <Menu.Item leftSection={<IconStar size={16} />} onClick={promote}>
                Marcar como estável
              </Menu.Item>
            )}
            <Menu.Item leftSection={<IconArrowBackUp size={16} />} onClick={restore}>
              Restaurar como rascunho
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
            Primeira versão
          </Text>
        )}
        {prev && diffSize(diff) > 0 && (
          <Anchor component="button" type="button" size="xs" onClick={() => setOpen(!open)}>
            {open ? 'Esconder mudanças' : 'Ver mudanças'}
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

// ---------------------------------------------------------------- publicar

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
  const latest = versions[0];
  const [bump, setBump] = useState<Bump>('patch');
  const [number, setNumber] = useState('');
  const [channel, setChannel] = useState<VersionChannel>('stable');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  // ao abrir, sugere o tipo de mudança e o número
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
  const blockers = [
    ...(pending ? [`Ainda carregando as versões de ${pending} mod(s) — espere terminar.`] : []),
    ...(!pack.loaderVersion.trim() ? ['Falta a versão do loader (campo "Versão do loader", no topo). O launcher precisa dela.'] : []),
    ...(missing.length && !pending
      ? [`Sem versão para baixar: ${missing.slice(0, 6).join(', ')}${missing.length > 6 ? ` e mais ${missing.length - 6}` : ''}. Troque a versão do mod ou tire-o do pack.`]
      : []),
    ...(ownModProblems(pack.ownMods ?? []).length
      ? [`Mod próprio sem link: ${ownModProblems(pack.ownMods).join(', ')}. Cole o link no cartão “Mods próprios” (na Lista) ou troque o jeito de entregar.`]
      : []),
  ];
  const canPublish = !blockers.length && !!n && n.length <= MAX_NUMBER && !duplicate && !busy;

  const submit = async () => {
    setBusy(true);
    try {
      const versionsMap = Object.fromEntries(draft.mods.filter((m) => m.versionId && !isOwnModId(m.modId)).map((m) => [m.modId, m.versionId]));
      const v = await publishVersion(pack.id, { number: n, channel, notes: notes.trim(), versions: versionsMap });
      notifyOk(`Quem usa o link do canal ${CHANNEL_LABEL[channel]} recebe a ${v.number} na próxima abertura do jogo.`, `Versão ${v.number} publicada`);
      onClose();
    } catch (e) {
      notifyError((e as Error).message, 'Não foi possível publicar');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} title={<Text fw={700}>Publicar versão</Text>} size="lg">
      <Stack gap="md">
        {latest && (
          <Box>
            <Text size="sm" fw={500} mb={6}>
              Tipo de mudança
            </Text>
            <SegmentedControl
              fullWidth
              value={bump}
              onChange={(b) => {
                setBump(b as Bump);
                const s = suggestNumber(latest.number, b as Bump);
                if (s) setNumber(s);
              }}
              data={(['patch', 'minor', 'major'] as Bump[]).map((b) => ({ value: b, label: BUMP_LABEL[b] }))}
            />
          </Box>
        )}
        <Group grow align="flex-start">
          <TextInput
            label="Número da versão"
            description={latest ? `Anterior: ${latest.number}` : 'A primeira costuma ser 1.0.0'}
            value={number}
            onChange={(e) => setNumber(e.currentTarget.value)}
            maxLength={MAX_NUMBER}
            error={duplicate ? 'Já existe uma versão com esse número' : undefined}
            data-autofocus
          />
          <Box>
            <Text size="sm" fw={500}>
              Canal
            </Text>
            <Text size="xs" c="dimmed" mb={6}>
              {channel === 'stable' ? 'Vai para todos (jogadores e testadores).' : 'Só para quem usa o link de teste.'}
            </Text>
            <SegmentedControl
              fullWidth
              value={channel}
              onChange={(c) => setChannel(c as VersionChannel)}
              data={[
                { value: 'stable', label: 'Estável' },
                { value: 'test', label: 'Teste' },
              ]}
            />
          </Box>
        </Group>
        <Textarea
          label="Notas"
          description="Opcional. A lista de mods que mudaram é gerada sozinha."
          placeholder="Ex.: nova dimensão com o Twilight Forest; corrigido crash ao abrir o mapa."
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
              ? `O que muda desde a ${latest.number}`
              : `Primeira versão · ${draft.mods.length} mods${draft.files.length ? ` · ${draft.files.length} config${draft.files.length > 1 ? 's' : ''}` : ''}`}
          </Text>
          {latest ? (
            diffSize(diff) ? (
              <DiffList diff={diff} limit={8} />
            ) : (
              <Text size="sm" c="dimmed">
                Nada mudou nos mods ou no loader. Dá para publicar mesmo assim (ex.: só notas novas).
              </Text>
            )
          ) : (
            <Text size="sm" c="dimmed">
              Minecraft {pack.mcVersion} · {loaderLabel(pack.loader)} {pack.loaderVersion || '(sem versão)'}
            </Text>
          )}
        </Paper>

        {blockers.length > 0 && (
          <Alert color="red" variant="light" icon={<IconAlertTriangle size={18} />} title="Antes de publicar">
            <List size="sm" spacing={4}>
              {blockers.map((b) => (
                <List.Item key={b}>{b}</List.Item>
              ))}
            </List>
          </Alert>
        )}
        {!blockers.length && errors > 0 && (
          <Alert color="yellow" variant="light" icon={<IconAlertTriangle size={18} />}>
            A verificação encontrou {errors} problema{errors > 1 ? 's' : ''} no pack. Dá para publicar mesmo assim — talvez como versão de Teste.
          </Alert>
        )}

        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Cancelar
          </Button>
          <Button leftSection={<IconRocket size={16} />} onClick={submit} disabled={!canPublish} loading={busy}>
            Publicar {n || 'versão'}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

// ---------------------------------------------------------------- usar no launcher

function CopyField({ value, label }: { value: string; label?: string }) {
  return (
    <Group gap={6} wrap="nowrap" align="flex-start">
      <Code block style={{ flex: 1, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }} aria-label={label}>
        {value}
      </Code>
      <CopyButton value={value}>
        {({ copied, copy }) => (
          <Tooltip label={copied ? 'Copiado' : 'Copiar'}>
            <ActionIcon variant={copied ? 'light' : 'default'} color={copied ? 'grass' : undefined} onClick={copy} size="lg" aria-label="Copiar">
              {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
            </ActionIcon>
          </Tooltip>
        )}
      </CopyButton>
    </Group>
  );
}

function LauncherCard({ pack, versions }: { pack: Pack; versions: PackVersion[] }) {
  const [channel, setChannel] = useState<VersionChannel>('test');
  const [how, setHow] = useState<string | null>('prism');
  const url = manifestUrl(pack, channel);
  const current = channel === 'stable' ? versions.find((v) => v.channel === 'stable') : versions[0];
  const mc = current?.mcVersion ?? pack.mcVersion;
  const loader = current?.loader ?? pack.loader;
  // a versão publicada não guarda se o autor do CurseForge permite download por outros apps: pergunta agora
  const cfFiles = useVersionsById(current?.mods.filter((m) => m.modId.startsWith('cf-')).map((m) => m.versionId) ?? []);
  const manual =
    current?.mods.filter((m) => {
      const f = cfFiles.get(m.versionId)?.file;
      return f && !f.url && f.manualUrl;
    }) ?? [];

  const regenerate = () =>
    confirmAction({
      title: 'Gerar um novo link?',
      message: 'O link atual para de funcionar: quem instalou por ele deixa de receber atualizações até trocar pelo novo. Use se o link vazou para quem não devia.',
      confirmLabel: 'Gerar novo link',
      danger: true,
      onConfirm: () =>
        regenerateShareToken(pack.id).then(
          () => notifyOk('Novo link gerado.'),
          (e) => notifyError((e as Error).message),
        ),
    });

  return (
    <Card p="md">
      <SectionTitle icon={<IconLink size={14} />}>Usar no launcher</SectionTitle>
      <Text size="sm" c="dimmed" mb="md">
        O <b>Workbench Sync</b> deixa a instância igual à versão publicada: ele confere o pack e, se houver versão nova, pergunta se você quer atualizar. O link é secreto: quem tiver ele instala o
        pack.
      </Text>

      <SegmentedControl
        fullWidth
        mb={6}
        value={channel}
        onChange={(c) => setChannel(c as VersionChannel)}
        data={[
          { value: 'test', label: 'Teste (você e testadores)' },
          { value: 'stable', label: 'Estável (jogadores)' },
        ]}
      />
      <Text size="xs" c="dimmed" mb="sm">
        {channel === 'test' ? 'Recebe toda versão nova, de teste ou estável.' : 'Recebe só versões marcadas como estáveis.'} {current ? `Agora entrega a ${current.number}.` : ''}
      </Text>
      {manual.length > 0 && (
        <Alert color="blue" variant="light" p="xs" mb="sm" icon={<IconDownload size={16} />}>
          <Text size="xs">
            {manual
              .slice(0, 5)
              .map((m) => m.name)
              .join(', ')}
            {manual.length > 5 ? ` e mais ${manual.length - 5}` : ''} {manual.length === 1 ? 'é do CurseForge e o autor não permite' : 'são do CurseForge e os autores não permitem'} download por
            outros apps. Na hora de atualizar, o Workbench Sync abre a página de cada um; o jogador clica em baixar e o mod pega o arquivo da pasta Downloads sozinho.
          </Text>
        </Alert>
      )}
      {!current && (
        <Alert color="gray" variant="light" p="xs" mb="sm">
          <Text size="xs">Ainda não há versão {channel === 'stable' ? 'estável ' : ''}publicada — o kit e o link passam a funcionar na primeira.</Text>
        </Alert>
      )}

      <Tabs value={how} onChange={setHow} mt="md" variant="outline">
        <Tabs.List grow>
          <Tabs.Tab value="prism">Prism</Tabs.Tab>
          <Tabs.Tab value="existing">Instância que já existe</Tabs.Tab>
          <Tabs.Tab value="mod">Outros launchers</Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="prism" pt="sm">
          <List type="ordered" size="sm" spacing={8}>
            <List.Item>
              Baixe a instância pronta.
              <Box mt={6}>
                <Button component="a" href={prismUrl(pack, channel)} download size="xs" leftSection={<IconDownload size={14} />} disabled={!current}>
                  Baixar instância para o Prism ({channel === 'stable' ? 'Estável' : 'Teste'})
                </Button>
              </Box>
            </List.Item>
            <List.Item>
              No Prism: <b>Adicionar instância → Importar</b> e escolha o zip. Ela já vem com Minecraft {mc}, {loaderLabel(loader)} {current?.loaderVersion ?? pack.loaderVersion}
              {current?.instance?.memoryMb ? `, ${gb(current.instance.memoryMb)} de memória` : ''} e o Workbench Sync ligado.
            </List.Item>
            <List.Item>Clique em Jogar. Antes de o jogo abrir, o Workbench Sync baixa o pack; depois, só quando houver versão nova. O jogo já abre atualizado, sem precisar reabrir.</List.Item>
          </List>
          <Text size="xs" c="dimmed" mt="sm">
            Funciona também no MultiMC. O Workbench Sync roda como comando de pré-lançamento (fora da pasta <Code>mods</Code>), então serve para qualquer loader.
          </Text>
        </Tabs.Panel>

        <Tabs.Panel value="existing" pt="sm">
          <List type="ordered" size="sm" spacing={8}>
            <List.Item>
              Baixe o{' '}
              <Anchor href={syncJarUrl} size="sm" download>
                workbench-sync.jar
              </Anchor>{' '}
              e coloque na pasta <Code>minecraft</Code> da instância (a que tem <Code>mods</Code> e <Code>config</Code>), não dentro de <Code>mods</Code>. Mantenha o nome do arquivo.
            </List.Item>
            <List.Item>
              No Prism: <b>Editar instância → Configurações → Comandos personalizados</b>. Marque a caixa e cole em <b>Comando de pré-lançamento</b>:
              <Box mt={6}>
                <CopyField value={prelaunchCommand(url)} label="Comando de pré-lançamento" />
              </Box>
            </List.Item>
            <List.Item>
              Clique em Jogar. Os mods que já são do pack são reconhecidos e não são baixados de novo; o que não é do pack fica como está. Confira se a instância está no Minecraft {mc} com{' '}
              {loaderLabel(loader)}.
            </List.Item>
          </List>
        </Tabs.Panel>

        <Tabs.Panel value="mod" pt="sm">
          {loader !== 'neoforge' && (
            <Alert color="yellow" variant="light" icon={<IconAlertTriangle size={18} />} mb="sm">
              Como mod, o Workbench Sync só roda no NeoForge. Para {loaderLabel(loader)}, use o Prism ou o MultiMC.
            </Alert>
          )}
          <Text size="xs" c="dimmed" mb="xs">
            Para launchers sem comando de pré-lançamento (app do CurseForge, launcher oficial): o Workbench Sync vai como mod e confere o pack com o jogo já abrindo. Quando há versão nova, o jogo
            fecha para trocar os arquivos e você abre de novo.
          </Text>
          <List type="ordered" size="sm" spacing={8}>
            <List.Item>
              Crie a instância no launcher com <b>Minecraft {mc}</b> e{' '}
              <b>
                {loaderLabel(loader)} {current?.loaderVersion ?? pack.loaderVersion}
              </b>
              .
            </List.Item>
            <List.Item>
              Baixe o kit e extraia na pasta <Code>minecraft</Code> da instância (onde ficam <Code>mods</Code> e <Code>config</Code>). Ele traz o mod e a configuração já com o link deste canal.
              <Box mt={6}>
                <Button component="a" href={kitUrl(pack, channel)} download size="xs" variant="light" leftSection={<IconDownload size={14} />} disabled={!current}>
                  Baixar kit ({channel === 'stable' ? 'Estável' : 'Teste'})
                </Button>
              </Box>
            </List.Item>
            <List.Item>Abra o jogo. Na primeira vez o Workbench Sync baixa os mods do pack e pede para abrir de novo; depois, só quando houver versão nova.</List.Item>
          </List>
          <Text size="xs" c="dimmed" mt="sm" mb={6}>
            Ou ponha só o{' '}
            <Anchor href={syncJarUrl} size="xs" download>
              .jar do Workbench Sync
            </Anchor>{' '}
            na pasta <Code>mods</Code>: na primeira vez que o jogo abre, ele pede o link.
          </Text>
          <CopyField value={url} label="Link do pack" />
        </Tabs.Panel>
      </Tabs>

      <Group gap={6} mt="lg" mb={4}>
        <IconServer size={16} />
        <Text size="sm" fw={600}>
          No servidor
        </Text>
      </Group>
      <Text size="xs" c="dimmed">
        Com o kit (como mod), o servidor só avisa no log quando há versão nova (por enquanto ele não se atualiza sozinho).
      </Text>

      <DevModeSection pack={pack} />

      <Button variant="subtle" color="red" size="compact-sm" mt="lg" leftSection={<IconRefresh size={14} />} onClick={regenerate}>
        Gerar novo link
      </Button>
    </Card>
  );
}
