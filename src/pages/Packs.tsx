import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ActionIcon,
  Alert,
  Anchor,
  Avatar,
  Badge,
  Box,
  Button,
  Card,
  Checkbox,
  Grid,
  Group,
  Menu,
  Modal,
  Paper,
  SegmentedControl,
  Select,
  SimpleGrid,
  Skeleton,
  Stack,
  Tabs,
  Text,
  TextInput,
  ThemeIcon,
  Title,
  Tooltip,
} from '@mantine/core';
import {
  IconAlertTriangle,
  IconArrowLeft,
  IconArrowsExchange,
  IconCheck,
  IconCircleCheck,
  IconCopy,
  IconDoorExit,
  IconDots,
  IconDownload,
  IconFileTypeCsv,
  IconFileTypography,
  IconHierarchy3,
  IconHistory,
  IconList,
  IconInfoCircle,
  IconLock,
  IconLogin2,
  IconPackageExport,
  IconPackages,
  IconPencil,
  IconPlus,
  IconSearch,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import { depModId, ENV_LABEL, LOADERS, modEnv, type Loader, type ModEnv, type ModVersion, type Pack } from '../lib/types';
import { EnvBadge, ModIcon, SourceBadge } from '../components/common';
import { CTagChip, ModTagChips } from '../components/community';
import { ModBrowser } from '../components/ModBrowser';
import { ModDrawer } from '../components/ModDrawer';
import { PackGraph } from '../components/PackGraph';
import { PackVersions } from '../components/PackVersions';
import { OwnModsCard } from '../components/OwnMods';
import { LoaderVersionSelect } from '../components/LoaderVersionSelect';
import { acceptedTags, createPair, useModTags, usePairs, useTagIndex, votePair } from '../lib/community';
import { goLogin, useCurrentUser } from '../lib/auth';
import { addToPack, createPack, deletePack, duplicatePack, forgetPack, updatePack, usePack, usePacks } from '../lib/packs';
import { removeMember } from '../lib/members';
import { reloadVersions, useGameVersions, useModVersions, useMods, useVersionsById } from '../lib/mods';
import { checkPack, exactRequirements, loaderLabel, resolveVersions, versionTarget, type PackWarning } from '../lib/packCheck';
import { extraLoaders, GUEST_SUBSTITUTES, LOADER_BRIDGES } from '../../shared/bridges';
import { loaderMatches } from '../lib/versions';
import { exportCsv, exportMarkdown, exportMrpack } from '../lib/export';
import { go } from '../lib/router';
import { confirmAction, notifyError, notifyOk } from '../lib/notify';
import { Empty, LoadingRows, Page, PageHeader, SectionTitle, timeAgo } from '../components/ui';
import { LEVEL_COLOR } from '../theme';

function LoginNeeded() {
  return (
    <Empty
      icon={<IconLock size={26} />}
      title="Seus packs ficam na sua conta"
      action={
        <Button leftSection={<IconLogin2 size={16} />} onClick={goLogin}>
          Entrar
        </Button>
      }
    >
      Entre para criar packs, salvar as versões escolhidas e exportar para o launcher.
    </Empty>
  );
}

const LOADER_OPTIONS = LOADERS.map((l) => ({ value: l, label: loaderLabel(l) }));

// ---------------------------------------------------------------- lista de packs

export function PacksPage() {
  const { user, loading } = useCurrentUser();
  const { packs, state, error } = usePacks();
  const [creating, setCreating] = useState(false);
  // ícones dos primeiros mods de cada pack
  const previewIds = useMemo(() => [...new Set((packs ?? []).flatMap((p) => p.modIds.slice(0, 5)))], [packs]);
  const previews = useMods(previewIds);

  return (
    <Page>
      <PageHeader
        title="Meus modpacks"
        description="Monte packs com checagem de versões, dependências e mods que fazem a mesma coisa — e exporte direto para o launcher."
        actions={
          user && (
            <Button leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)}>
              Novo pack
            </Button>
          )
        }
      />
      {loading ? null : !user ? (
        <LoginNeeded />
      ) : (
        <>
          {state === 'error' && (
            <Alert color="red" variant="light" mb="md" icon={<IconAlertTriangle size={18} />}>
              {error}
            </Alert>
          )}
          {!packs ? (
            <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }}>
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} height={150} radius="lg" />
              ))}
            </SimpleGrid>
          ) : packs.length === 0 ? (
            <Empty
              icon={<IconPackages size={26} />}
              title="Nenhum modpack ainda"
              action={
                <Button leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)}>
                  Criar meu primeiro pack
                </Button>
              }
            >
              Escolha a versão do Minecraft e o loader, depois adicione mods pelo catálogo. O site avisa sobre dependências faltando e incompatibilidades.
            </Empty>
          ) : (
            <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }}>
              {packs.map((p) => (
                <PackCard key={p.id} pack={p} icons={p.modIds.slice(0, 5).map((id) => previews.get(id))} />
              ))}
              <Paper withBorder p="lg" className="hover-card clickable empty-state" onClick={() => setCreating(true)}>
                <Stack align="center" justify="center" h="100%" gap={6} mih={118}>
                  <ThemeIcon variant="light" size={40} radius="xl">
                    <IconPlus size={20} />
                  </ThemeIcon>
                  <Text size="sm" c="dimmed">
                    Novo pack
                  </Text>
                </Stack>
              </Paper>
            </SimpleGrid>
          )}
        </>
      )}
      <NewPackModal opened={creating} onClose={() => setCreating(false)} />
    </Page>
  );
}

function PackCard({ pack: p, icons }: { pack: Pack; icons: ({ iconUrl: string | null; name: string } | undefined)[] }) {
  const { user } = useCurrentUser();
  return (
    <Paper withBorder p="lg" className="hover-card clickable" onClick={() => go(`packs/${p.id}`)}>
      <Stack gap="sm">
        <Group justify="space-between" wrap="nowrap" align="flex-start">
          <Box style={{ minWidth: 0 }}>
            <Text fw={700} size="lg" truncate>
              {p.name}
            </Text>
            <Group gap={6} mt={4}>
              <Badge variant="default">MC {p.mcVersion}</Badge>
              <Badge variant="light">{loaderLabel(p.loader)}</Badge>
              {p.role === 'editor' && (
                <Badge variant="outline" color="gray" tt="none">
                  de {p.ownerName}
                </Badge>
              )}
            </Group>
          </Box>
          <Menu position="bottom-end" withinPortal>
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" onClick={(e) => e.stopPropagation()} aria-label="Ações do pack">
                <IconDots size={18} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown onClick={(e) => e.stopPropagation()}>
              <Menu.Item
                leftSection={<IconCopy size={16} />}
                onClick={() =>
                  duplicatePack(p)
                    .then(() => notifyOk(`“${p.name}” duplicado.`))
                    .catch((e) => notifyError(e.message))
                }
              >
                Duplicar
              </Menu.Item>
              {p.role === 'editor' ? (
                <Menu.Item
                  color="red"
                  leftSection={<IconDoorExit size={16} />}
                  onClick={() =>
                    confirmAction({
                      title: 'Sair do pack',
                      message: `Você deixa de editar “${p.name}”. Para voltar, precisa de um convite novo de ${p.ownerName}.`,
                      confirmLabel: 'Sair',
                      danger: true,
                      onConfirm: () =>
                        user &&
                        removeMember(p.id, user.id)
                          .then(() => forgetPack(p.id))
                          .catch((e) => notifyError(e.message)),
                    })
                  }
                >
                  Sair do pack
                </Menu.Item>
              ) : (
                <Menu.Item
                  color="red"
                  leftSection={<IconTrash size={16} />}
                  onClick={() =>
                    confirmAction({
                      title: 'Excluir pack',
                      message: `O pack “${p.name}” será excluído da sua conta. Não dá para desfazer.`,
                      confirmLabel: 'Excluir',
                      danger: true,
                      onConfirm: () => deletePack(p.id).catch((e) => notifyError(e.message)),
                    })
                  }
                >
                  Excluir
                </Menu.Item>
              )}
            </Menu.Dropdown>
          </Menu>
        </Group>
        <Group justify="space-between" align="flex-end">
          {icons.length ? (
            <Avatar.Group spacing="sm">
              {icons.map((m, i) => (
                <Avatar key={i} src={m?.iconUrl || null} size={30} radius="sm" color="gray">
                  {m?.name.slice(0, 1)}
                </Avatar>
              ))}
              {p.modIds.length > icons.length && (
                <Avatar size={30} radius="sm">
                  +{p.modIds.length - icons.length}
                </Avatar>
              )}
            </Avatar.Group>
          ) : (
            <Text size="xs" c="dimmed">
              Sem mods ainda
            </Text>
          )}
          <Stack gap={0} align="flex-end">
            <Text size="sm" fw={600}>
              {p.modIds.length + (p.ownMods?.length ?? 0)} mod{p.modIds.length + (p.ownMods?.length ?? 0) === 1 ? '' : 's'}
            </Text>
            <Text size="xs" c="dimmed">
              {timeAgo(p.updatedAt)}
            </Text>
          </Stack>
        </Group>
      </Stack>
    </Paper>
  );
}

function NewPackModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const versions = useGameVersions();
  const [name, setName] = useState('');
  const [mc, setMc] = useState('1.21.1');
  const [loader, setLoader] = useState<Loader>('neoforge');
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true);
    try {
      const p = await createPack({ name: name.trim() || 'Novo modpack', mcVersion: mc, loader });
      setName('');
      onClose();
      go(`packs/${p.id}`);
    } catch (e) {
      notifyError((e as Error).message, 'Não foi possível criar o pack');
    }
    setBusy(false);
  };
  return (
    <Modal opened={opened} onClose={onClose} title={<Text fw={700}>Novo modpack</Text>}>
      <Stack
        component="form"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <TextInput label="Nome" placeholder="Ex.: Survival tranquilo" value={name} onChange={(e) => setName(e.currentTarget.value)} data-autofocus />
        <Group grow>
          <McSelect label="Versão do Minecraft" value={mc} onChange={setMc} options={versions} />
          <Select label="Loader" allowDeselect={false} data={LOADER_OPTIONS} value={loader} onChange={(v) => v && setLoader(v as Loader)} />
        </Group>
        <Text size="xs" c="dimmed">
          Dá para trocar a versão e o loader depois — o site mostra quantos mods têm versão para cada combinação.
        </Text>
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" loading={busy}>
            Criar pack
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function McSelect({ value, onChange, options, label, size, w }: { value: string; onChange: (v: string) => void; options: string[]; label?: string; size?: 'xs' | 'sm'; w?: number }) {
  const list = options.includes(value) || !value ? options : [value, ...options];
  if (!list.length) return <TextInput label={label} size={size} value={value} onChange={(e) => onChange(e.currentTarget.value)} w={w} />;
  return <Select label={label} size={size} w={w} searchable allowDeselect={false} data={list} value={value} onChange={(v) => v && onChange(v)} />;
}

// ---------------------------------------------------------------- montador

export type PackView = 'list' | 'graph' | 'versions';

const LEVEL_ICON: Record<string, ReactNode> = {
  error: <IconX size={16} />,
  warn: <IconAlertTriangle size={16} />,
  info: <IconInfoCircle size={16} />,
};

export function PackBuilderPage({ packId, view = 'list' }: { packId: string; view?: PackView }) {
  const { user, loading } = useCurrentUser();
  const { pack, state } = usePack(packId);
  const ids = useMemo(() => pack?.modIds ?? [], [pack?.modIds]);
  // versões do loader do pack e dos loaders que uma ponte poderia carregar (ex.: Fabric via Sinytra Connector)
  const versionLoaders = pack ? [pack.loader, ...extraLoaders(pack.loader)].join(',') : 'neoforge';
  const { versions: versionsByMod, pending } = useModVersions(ids, versionLoaders);
  // versões exatas que camadas de tradução exigem (ex.: Roxy → voxy para Fabric 1.21.11)
  const exactIds = useMemo(() => (pack ? [...exactRequirements(pack, versionsByMod).values()].map((r) => r.versionId) : []), [pack, versionsByMod]);
  const exactVersions = useVersionsById(exactIds);
  // como ficaria cada mod sem versão fixada (para o rótulo "auto")
  const auto = useMemo(() => (pack ? resolveVersions({ ...pack, pinned: {} }, versionsByMod, exactVersions) : null), [pack, versionsByMod, exactVersions]);

  // dependências das versões escolhidas também precisam de nome
  const depIds = useMemo(() => {
    if (!pack) return [];
    const out = new Set<string>();
    for (const v of resolveVersions(pack, versionsByMod, exactVersions).resolved.values()) v?.deps.forEach((d) => depModId(d) && out.add(depModId(d)!));
    for (const s of GUEST_SUBSTITUTES) out.add(s.by);
    return [...out].filter((x) => !ids.includes(x));
  }, [pack, ids, versionsByMod, exactVersions]);
  const mods = useMods(useMemo(() => [...ids, ...depIds], [ids, depIds]));

  const index = useTagIndex();
  const modTags = useModTags(ids);
  const pairs = usePairs(ids, 'within');
  const gameVersions = useGameVersions();
  const [showIgnored, setShowIgnored] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [exportMsg, setExportMsg] = useState('');
  const [filter, setFilter] = useState('');
  const [envFilter, setEnvFilter] = useState<ModEnv | 'all'>('all');
  const [tab, setTab] = useState<'pack' | 'add' | null>(null);
  // decide a aba inicial uma vez (pack vazio → "Adicionar"), e não muda sozinha depois
  useEffect(() => {
    if (pack && tab === null) setTab(pack.modIds.length ? 'pack' : 'add');
  }, [pack, tab]);

  const result = useMemo(
    () => (pack ? checkPack({ pack, mods, versionsByMod, exactVersions, pending, community: { tagById: index.byId, modTags, pairs } }) : null),
    [pack, mods, versionsByMod, exactVersions, pending, index, modTags, pairs],
  );
  if (loading) return null;
  if (!user)
    return (
      <Page>
        <LoginNeeded />
      </Page>
    );
  if (!pack || !result)
    return (
      <Page wide>
        {state === 'loading' || state === 'idle' ? (
          <Stack>
            <Skeleton height={40} width={320} />
            <LoadingRows count={6} />
          </Stack>
        ) : (
          <Empty
            icon={<IconPackages size={26} />}
            title="Pack não encontrado"
            action={
              <Button variant="default" leftSection={<IconArrowLeft size={16} />} onClick={() => go('packs')}>
                Voltar para meus packs
              </Button>
            }
          >
            Ele pode ter sido excluído, ou pertence a outra conta.
          </Empty>
        )}
      </Page>
    );

  const update = (patch: Parameters<typeof updatePack>[1]) => updatePack(pack.id, patch);
  const addMods = (newIds: string[]) => addToPack(pack, newIds);
  const removeMod = (id: string) => update({ modIds: pack.modIds.filter((x) => x !== id) });
  const applyFix = (w: PackWarning) => w.fix && addMods([w.fix.modId]);

  const activeTab = tab ?? (pack.modIds.length ? 'pack' : 'add');
  const ignored = new Set(pack.ignoredWarnings);
  const visible = result.warnings.filter((w) => (showIgnored || !ignored.has(w.id)) && (showInfo || w.level !== 'info'));
  const optionalCount = result.warnings.filter((w) => w.kind === 'optional').length;
  const errors = result.warnings.filter((w) => w.level === 'error' && !ignored.has(w.id)).length;
  const warns = result.warnings.filter((w) => w.level === 'warn' && !ignored.has(w.id)).length;
  const modWarnLevel = new Map<string, string>();
  for (const w of result.warnings) if (!ignored.has(w.id) && w.level !== 'info') for (const id of w.modIds) if (modWarnLevel.get(id) !== 'error') modWarnLevel.set(id, w.level);

  // cobertura de tags no pack (tags aceitas pela comunidade)
  const coverageMap = new Map<string, string[]>();
  for (const id of pack.modIds) for (const s of acceptedTags(modTags.get(id))) coverageMap.set(s.tagId, [...(coverageMap.get(s.tagId) ?? []), id]);
  const coverage = [...coverageMap.entries()]
    .filter(([t]) => index.active(t))
    .map(([t, list]) => ({ tag: index.byId.get(t)!, mods: list }))
    .sort((a, b) => Number(b.tag.kind === 'capability') - Number(a.tag.kind === 'capability') || b.mods.length - a.mods.length);
  const vote = async (fn: () => Promise<unknown>) => (user ? fn() : goLogin());
  const f = filter.trim().toLowerCase();
  // lado de cada mod (cliente / servidor / ambos)
  const envOf = (id: string): ModEnv => {
    const m = mods.get(id);
    return m ? modEnv(m) : 'unknown';
  };
  const envCount = { client: 0, server: 0, both: 0, unknown: 0 } as Record<ModEnv, number>;
  for (const id of pack.modIds) envCount[envOf(id)]++;
  const sortedIds = [...pack.modIds]
    .filter((id) => envFilter === 'all' || envOf(id) === envFilter)
    .filter((id) => !f || (mods.get(id)?.name ?? id).toLowerCase().includes(f))
    .sort((a, b) => (mods.get(a)?.name ?? '').localeCompare(mods.get(b)?.name ?? ''));

  const status = !pack.modIds.length
    ? { color: 'gray', icon: <IconPackages size={18} />, text: 'Pack vazio', sub: 'Adicione mods para começar' }
    : pending.size
      ? { color: 'blue', icon: <IconDownload size={18} />, text: 'Verificando…', sub: `Baixando versões de ${pending.size} mod(s)` }
      : errors
        ? { color: 'red', icon: <IconX size={18} />, text: `${errors} problema${errors > 1 ? 's' : ''} para resolver`, sub: 'O pack pode não abrir assim' }
        : warns
          ? { color: 'yellow', icon: <IconAlertTriangle size={18} />, text: `Pronto, com ${warns} aviso${warns > 1 ? 's' : ''}`, sub: 'Vale dar uma olhada' }
          : { color: 'grass', icon: <IconCircleCheck size={18} />, text: 'Tudo certo', sub: 'Pronto para exportar' };

  const doExport = async () => {
    const r = await exportMrpack(pack, mods, result.resolved);
    setExportMsg(
      `.mrpack exportado com ${r.exported} mods.` +
        (r.skipped.length ? ` Fora do arquivo (sem versão resolvida): ${r.skipped.join(', ')}.` : '') +
        (pack.loaderVersion ? '' : ' Atenção: sem versão do loader — alguns launchers exigem.'),
    );
  };

  return (
    <Page wide>
      <PageHeader
        above={
          <Anchor href="#/packs" size="sm" c="dimmed">
            <Group gap={4}>
              <IconArrowLeft size={14} /> Meus modpacks
            </Group>
          </Anchor>
        }
        title={
          <TextInput
            variant="unstyled"
            value={pack.name}
            onChange={(e) => update({ name: e.currentTarget.value })}
            rightSection={<IconPencil size={16} color="var(--mantine-color-dimmed)" />}
            rightSectionPointerEvents="none"
            w={`min(100%, ${Math.max(160, pack.name.length * 15 + 44)}px)`}
            styles={{ input: { fontSize: 26, fontWeight: 700, height: 'auto', padding: 0 } }}
            aria-label="Nome do pack"
          />
        }
        actions={
          <>
            <SegmentedControl
              value={view}
              onChange={(v) => go(v === 'list' ? `packs/${pack.id}` : `packs/${pack.id}/${v}`)}
              data={[
                {
                  value: 'list',
                  label: (
                    <Group gap={6} wrap="nowrap">
                      <IconList size={16} /> Lista
                    </Group>
                  ),
                },
                {
                  value: 'graph',
                  label: (
                    <Group gap={6} wrap="nowrap">
                      <IconHierarchy3 size={16} /> Grafo
                    </Group>
                  ),
                },
                {
                  value: 'versions',
                  label: (
                    <Group gap={6} wrap="nowrap">
                      <IconHistory size={16} /> Versões
                    </Group>
                  ),
                },
              ]}
            />
            <Menu position="bottom-end" width={240}>
              <Menu.Target>
                <Button leftSection={<IconPackageExport size={16} />} disabled={pending.size > 0 || !pack.modIds.length}>
                  Exportar
                </Button>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item leftSection={<IconPackageExport size={16} />} onClick={doExport}>
                  <Text size="sm">Modrinth (.mrpack)</Text>
                  <Text size="xs" c="dimmed">
                    Abre no Prism, ATLauncher, Modrinth App…
                  </Text>
                </Menu.Item>
                <Menu.Item leftSection={<IconFileTypography size={16} />} onClick={() => exportMarkdown(pack, mods, result.resolved)}>
                  Lista em Markdown (.md)
                </Menu.Item>
                <Menu.Item leftSection={<IconFileTypeCsv size={16} />} onClick={() => exportCsv(pack, mods, result.resolved)}>
                  Planilha (.csv)
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </>
        }
      />

      {/* configuração + status */}
      <Paper withBorder p="md" mb="lg">
        <Group justify="space-between" gap="lg" wrap="wrap">
          <Group gap="sm" wrap="wrap" align="flex-end">
            <McSelect label="Minecraft" size="xs" w={120} value={pack.mcVersion} onChange={(mcVersion) => update({ mcVersion })} options={gameVersions} />
            <Select label="Loader" size="xs" w={130} allowDeselect={false} data={LOADER_OPTIONS} value={pack.loader} onChange={(v) => v && update({ loader: v as Loader })} />
            <LoaderVersionSelect loader={pack.loader} mc={pack.mcVersion} value={pack.loaderVersion} onChange={(loaderVersion) => update({ loaderVersion })} />
          </Group>
          <Group gap="sm" wrap="nowrap">
            <ThemeIcon size={40} radius="xl" variant="light" color={status.color}>
              {status.icon}
            </ThemeIcon>
            <Box>
              <Text fw={700}>{status.text}</Text>
              <Text size="xs" c="dimmed">
                {pack.modIds.length} mod{pack.modIds.length === 1 ? '' : 's'}
                {pack.ownMods?.length ? ` + ${pack.ownMods.length} próprio${pack.ownMods.length === 1 ? '' : 's'}` : ''} · {status.sub}
              </Text>
              {pack.modIds.length > 0 && (
                <Text size="xs" c="dimmed">
                  {envCount.both} nos dois · {envCount.client} só cliente · {envCount.server} só servidor
                  {envCount.unknown > 0 && ` · ${envCount.unknown} sem informação`}
                </Text>
              )}
            </Box>
          </Group>
        </Group>
      </Paper>

      {exportMsg && (
        <Alert color="blue" variant="light" mb="md" withCloseButton onClose={() => setExportMsg('')} icon={<IconPackageExport size={18} />}>
          {exportMsg}
        </Alert>
      )}

      {view === 'versions' ? (
        <PackVersions pack={pack} mods={mods} resolved={result.resolved} pending={pending.size} errors={errors} />
      ) : view === 'graph' ? (
        <Card p="md">
          <PackGraph pack={pack} mods={mods} resolved={result.resolved} warnLevel={modWarnLevel} onOpen={setEditing} />
        </Card>
      ) : (
        <Grid gap="lg" align="flex-start">
          <Grid.Col span={{ base: 12, lg: 7 }}>
            <Stack gap="lg">
              <Card p="md">
                <Tabs value={activeTab} onChange={(v) => v && setTab(v as 'pack' | 'add')} mb="md">
                  <Tabs.List>
                    <Tabs.Tab value="pack" leftSection={<IconPackages size={16} />}>
                      No pack ({pack.modIds.length})
                    </Tabs.Tab>
                    <Tabs.Tab value="add" leftSection={<IconPlus size={16} />}>
                      Adicionar mods
                    </Tabs.Tab>
                  </Tabs.List>
                </Tabs>
                {activeTab === 'add' ? (
                  <ModBrowser pack={pack} onAdd={(id) => addMods([id])} onOpen={setEditing} />
                ) : !pack.modIds.length ? (
                  <Empty
                    icon={<IconPackages size={26} />}
                    title="Pack vazio"
                    action={
                      <Button leftSection={<IconPlus size={16} />} onClick={() => setTab('add')}>
                        Adicionar mods
                      </Button>
                    }
                  >
                    Busque mods filtrados para {pack.mcVersion} / {loaderLabel(pack.loader)}.
                  </Empty>
                ) : (
                  <Stack gap="xs">
                    <Group gap="xs" wrap="wrap">
                      <SegmentedControl
                        size="xs"
                        value={envFilter}
                        onChange={(v) => setEnvFilter(v as ModEnv | 'all')}
                        data={[
                          { value: 'all', label: `Todos (${pack.modIds.length})` },
                          ...(['client', 'server', 'both', 'unknown'] as ModEnv[])
                            .filter((e) => e !== 'unknown' || envCount.unknown > 0)
                            .map((e) => ({ value: e, label: `${ENV_LABEL[e]} (${envCount[e]})` })),
                        ]}
                      />
                      {pack.modIds.length > 8 && (
                        <TextInput
                          size="xs"
                          style={{ flex: 1, minWidth: 160 }}
                          leftSection={<IconSearch size={14} />}
                          placeholder="Filtrar por nome…"
                          value={filter}
                          onChange={(e) => setFilter(e.currentTarget.value)}
                        />
                      )}
                    </Group>
                    {sortedIds.map((id) => {
                      const m = mods.get(id);
                      const v = result.resolved.get(id);
                      const how = result.via.get(id);
                      const vs = versionsByMod.get(id) ?? [];
                      const autoV = auto?.resolved.get(id);
                      // versões do MC + loader do pack; depois as que uma camada de tradução carrega; depois as demais (fixar à mão)
                      const fits = (x: ModVersion) => x.gameVersions.includes(pack.mcVersion) && loaderMatches(x.loaders, pack.loader);
                      const byDate = (a: ModVersion, b: ModVersion) => b.datePublished.localeCompare(a.datePublished);
                      const keep = (x: ModVersion, i: number) => i < 40 || x.id === pack.pinned[id] || x.id === autoV?.id;
                      const native = vs.filter(fits).sort(byDate).filter(keep);
                      const extra = [...vs.filter((x) => !fits(x)), ...(autoV && !vs.some((x) => x.id === autoV.id) ? [autoV] : [])].sort(byDate).filter(keep);
                      const options = [...native, ...extra];
                      const viaName = how?.kind === 'exact' ? mods.get(how.by)?.name : how?.kind === 'bridge' ? LOADER_BRIDGES.find((b) => b.modId === how.bridge)?.name : undefined;
                      const lvl = pending.has(id) ? 'pending' : (modWarnLevel.get(id) ?? 'ok');
                      return (
                        <Paper key={id} withBorder p="xs" pl="sm" className="hover-card">
                          <Group gap="sm" wrap="nowrap">
                            <Tooltip label={lvl === 'error' ? 'Tem problema — veja a verificação' : lvl === 'warn' ? 'Tem aviso' : lvl === 'pending' ? 'Verificando…' : 'OK'}>
                              <ThemeIcon size={22} radius="xl" variant="light" color={lvl === 'error' ? 'red' : lvl === 'warn' ? 'yellow' : lvl === 'pending' ? 'gray' : 'grass'}>
                                {lvl === 'error' ? <IconX size={13} /> : lvl === 'warn' ? <IconAlertTriangle size={13} /> : lvl === 'pending' ? <IconDownload size={13} /> : <IconCheck size={13} />}
                              </ThemeIcon>
                            </Tooltip>
                            {m ? <ModIcon mod={m} /> : <Skeleton height={30} width={30} />}
                            <Box style={{ flex: 1, minWidth: 0 }} className="clickable" onClick={() => setEditing(id)}>
                              <Group gap={6} wrap="nowrap">
                                <Text fw={600} size="sm" truncate className="mod-name">
                                  {m?.name ?? id}
                                </Text>
                                {m && <EnvBadge mod={m} size="xs" />}
                                {m?.source === 'curseforge' && <SourceBadge mod={m} />}
                                {v && (how?.kind === 'exact' || how?.kind === 'bridge') && (
                                  <Tooltip
                                    multiline
                                    w={280}
                                    label={`Versão ${v.versionNumber} para ${versionTarget(v)}. ${how.kind === 'exact' ? `É a versão que o ${viaName} exige: ele faz este mod rodar no ${loaderLabel(pack.loader)} ${pack.mcVersion}.` : `O ${viaName} carrega mods ${v.loaders.map(loaderLabel).join('/')} no ${loaderLabel(pack.loader)}.`}`}
                                  >
                                    <Badge size="xs" variant="light" color="violet" leftSection={<IconArrowsExchange size={11} />}>
                                      via {viaName}
                                    </Badge>
                                  </Tooltip>
                                )}
                                {how?.kind === 'foreign' && (
                                  <Badge size="xs" variant="light" color="yellow">
                                    fora do pack
                                  </Badge>
                                )}
                              </Group>
                              <ModTagChips index={index} scores={modTags.get(id)} max={3} quiet />
                            </Box>
                            {options.length > 1 ? (
                              <Select
                                size="xs"
                                w={170}
                                allowDeselect={false}
                                comboboxProps={{ width: 'max-content' }}
                                value={pack.pinned[id] ?? ''}
                                data={[
                                  { value: '', label: `auto: ${autoV?.versionNumber ?? '?'}` },
                                  ...(native.length
                                    ? [{ group: `${loaderLabel(pack.loader)} ${pack.mcVersion}`, items: native.map((o) => ({ value: o.id, label: `${o.versionNumber} (${o.versionType})` })) }]
                                    : []),
                                  ...(extra.length ? [{ group: 'Outros loaders / MC', items: extra.map((o) => ({ value: o.id, label: `${o.versionNumber} · ${versionTarget(o)}` })) }] : []),
                                ]}
                                onChange={(val) => {
                                  const pinned = { ...pack.pinned };
                                  if (val) pinned[id] = val;
                                  else delete pinned[id];
                                  update({ pinned });
                                }}
                              />
                            ) : (
                              <Text size="xs" c="dimmed" w={170} truncate>
                                {v?.versionNumber ?? (pending.has(id) ? '…' : 'sem versão')}
                              </Text>
                            )}
                            <Tooltip label="Remover do pack">
                              <ActionIcon className="row-actions" variant="subtle" color="red" onClick={() => removeMod(id)} aria-label="Remover do pack">
                                <IconTrash size={16} />
                              </ActionIcon>
                            </Tooltip>
                          </Group>
                        </Paper>
                      );
                    })}
                    {!sortedIds.length && (
                      <Text size="sm" c="dimmed" ta="center" py="md">
                        Nenhum mod do pack com esse filtro.
                      </Text>
                    )}
                  </Stack>
                )}
              </Card>
              <OwnModsCard pack={pack} />
            </Stack>
          </Grid.Col>

          <Grid.Col span={{ base: 12, lg: 5 }}>
            <Stack className="sticky-col">
              <Card p="md">
                <Group justify="space-between" mb="sm">
                  <Title order={2}>Verificação</Title>
                  <Group gap={6}>
                    <Badge color={errors ? 'red' : 'gray'} variant={errors ? 'filled' : 'default'}>
                      {errors} erro(s)
                    </Badge>
                    <Badge color={warns ? 'yellow' : 'gray'} variant={warns ? 'light' : 'default'}>
                      {warns} aviso(s)
                    </Badge>
                  </Group>
                </Group>
                <Group gap="md" mb="sm">
                  <Checkbox size="xs" checked={showInfo} onChange={(e) => setShowInfo(e.currentTarget.checked)} label={`integrações opcionais (${optionalCount})`} />
                  {pack.ignoredWarnings.length > 0 && (
                    <Checkbox
                      size="xs"
                      checked={showIgnored}
                      onChange={(e) => setShowIgnored(e.currentTarget.checked)}
                      label={`ignorados (${result.warnings.filter((w) => ignored.has(w.id)).length})`}
                    />
                  )}
                </Group>
                {visible.length === 0 ? (
                  <Group gap="sm" py="sm">
                    <ThemeIcon variant="light" color={!pack.modIds.length ? 'gray' : pending.size ? 'blue' : 'grass'} radius="xl">
                      {!pack.modIds.length ? <IconPackages size={16} /> : pending.size ? <IconDownload size={16} /> : <IconCheck size={16} />}
                    </ThemeIcon>
                    <Text size="sm" c="dimmed">
                      {!pack.modIds.length ? 'Adicione mods para verificar.' : pending.size ? 'Verificando…' : 'Nenhum problema encontrado.'}
                    </Text>
                  </Group>
                ) : (
                  <Stack gap={8}>
                    {visible.map((w) => (
                      <Alert key={w.id} color={LEVEL_COLOR[w.level]} variant="light" p="sm" icon={LEVEL_ICON[w.level]} style={{ opacity: ignored.has(w.id) ? 0.5 : 1 }}>
                        <Text size="sm" fw={500}>
                          {w.title}
                        </Text>
                        {w.detail && (
                          <Text size="xs" c="dimmed" mt={2}>
                            {w.detail}
                          </Text>
                        )}
                        <Group gap={6} mt={8}>
                          {w.fix && (
                            <Button size="compact-sm" leftSection={<IconPlus size={14} />} onClick={() => applyFix(w)}>
                              {w.fix.label}
                            </Button>
                          )}
                          {w.kind === 'unsynced' && (
                            <Button size="compact-sm" variant="default" onClick={() => reloadVersions(w.modIds, versionLoaders)}>
                              Tentar de novo
                            </Button>
                          )}
                          {w.pair && (
                            <>
                              <Button size="compact-sm" variant="default" onClick={() => vote(() => createPair(w.pair!.a, w.pair!.b, 'redundant'))}>
                                São redundantes
                              </Button>
                              <Button size="compact-sm" variant="default" onClick={() => vote(() => createPair(w.pair!.a, w.pair!.b, 'complementary'))}>
                                São complementares
                              </Button>
                            </>
                          )}
                          {w.claimId && (
                            <Button size="compact-sm" variant="subtle" color="gray" onClick={() => vote(() => votePair(w.claimId!, -1))}>
                              Discordo
                            </Button>
                          )}
                          {(w.kind === 'overlap' || w.kind === 'possible-overlap') &&
                            w.modIds.map((id) => (
                              <Button key={id} size="compact-sm" variant="subtle" color="gray" leftSection={<IconTrash size={13} />} onClick={() => removeMod(id)}>
                                {mods.get(id)?.name}
                              </Button>
                            ))}
                          {w.level !== 'info' && (
                            <Button
                              size="compact-sm"
                              variant="subtle"
                              color="gray"
                              onClick={() => update({ ignoredWarnings: ignored.has(w.id) ? pack.ignoredWarnings.filter((x) => x !== w.id) : [...pack.ignoredWarnings, w.id] })}
                            >
                              {ignored.has(w.id) ? 'Reativar' : 'Ignorar'}
                            </Button>
                          )}
                        </Group>
                      </Alert>
                    ))}
                  </Stack>
                )}
              </Card>

              {coverage.length > 0 && (
                <Card p="md">
                  <SectionTitle>O que o pack cobre</SectionTitle>
                  <Text size="xs" c="dimmed" mb="sm">
                    Tags dos mods. Duas ou mais na mesma ◆ capacidade podem ser redundantes.
                  </Text>
                  <Stack gap={6}>
                    {coverage.map(({ tag, mods: list }) => (
                      <Group key={tag.id} gap="xs" wrap="nowrap" align="flex-start">
                        <CTagChip index={index} tagId={tag.id} onClick={() => go(`tags/${tag.id}`)} />
                        <Text size="xs" c={tag.kind === 'capability' && list.length > 1 ? 'yellow' : 'dimmed'} style={{ flex: 1 }}>
                          {list.map((id) => mods.get(id)?.name).join(', ')}
                        </Text>
                      </Group>
                    ))}
                  </Stack>
                </Card>
              )}
            </Stack>
          </Grid.Col>
        </Grid>
      )}
      <ModDrawer modId={editing} onClose={() => setEditing(null)} onOpen={setEditing} />
    </Page>
  );
}
