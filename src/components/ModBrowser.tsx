import { useEffect, useMemo, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import i18n from '../i18n';
import { Alert, Badge, Box, Button, CloseButton, Group, Loader, Paper, SegmentedControl, Select, Stack, Text, TextInput, Tooltip } from '@mantine/core';
import {
  IconAlertTriangle,
  IconBox,
  IconCheck,
  IconConfetti,
  IconDevicesPc,
  IconDownload,
  IconFilterOff,
  IconHash,
  IconPlus,
  IconPuzzle,
  IconRefresh,
  IconSearch,
  IconSearchOff,
  IconTag,
} from '@tabler/icons-react';
import type { ModInfo, ModSource, Pack } from '../lib/types';
import { ENVS, LOADERS, type KnownEnv } from '../lib/types';
import { envLabel } from '../lib/labels';
import { lookupCurseforgeMod, parseCurseforgeId, searchMods, useCurseforgeConfig, useGameVersions } from '../lib/mods';
import { acceptedTags, useModTags, usePairs, useTagIndex } from '../lib/community';
import { loaderLabel } from '../lib/packCheck';
import { isAccepted } from '../../shared/community';
import { activeBridges } from '../../shared/bridges';
import { ENV_ICON, EnvBadge, fmtDownloads, ModIcon, SourceBadge } from './common';
import { AddToPackMenu } from './AddToPack';
import { ModTagChips } from './community';
import { Empty, LoadingRows } from './ui';

const PAGE = 20;

interface Hint {
  level: 'error' | 'warn' | 'ok';
  text: string;
}
const HINT_COLOR = { error: 'red', warn: 'yellow', ok: 'grass' };

/**
 * Mod search: text and filters go to Modrinth or CurseForge (source picker); filtering by
 * tag (or "no tag") uses the server's catalog, with both sources. Community tags show on top of each result.
 * With `pack`, it becomes the pack builder's picker: filters by the pack's version/loader and shows warnings.
 */
export function ModBrowser({ pack, onOpen, onAdd, initialTag }: { pack?: Pack; onOpen: (id: string) => void; onAdd?: (id: string) => void; initialTag?: string }) {
  const { t: tr } = useTranslation();
  const index = useTagIndex();
  const gameVersions = useGameVersions();
  const [q, setQ] = useState('');
  const cfConfig = useCurseforgeConfig();
  const curseforge = cfConfig && cfConfig.enabled;
  const [source, setSource] = useState<ModSource>('modrinth');
  const [tag, setTag] = useState(initialTag ?? '');
  // without CurseForge search, the text field takes the project ID (the tag filter still uses the server's catalog)
  const idMode = source === 'curseforge' && cfConfig?.search === false && !tag;
  // in a pack, the loader filter includes the loaders a bridge in the pack can load (e.g. NeoForge + Fabric with Sinytra Connector)
  const bridges = pack ? activeBridges(pack.loader, pack.modIds) : [];
  const packLoader = pack ? [...new Set([pack.loader, ...bridges.flatMap((b) => b.guests)])].join(',') : '';
  const [loader, setLoader] = useState<string>(packLoader);
  const [mc, setMc] = useState(pack?.mcVersion ?? '');
  const [env, setEnv] = useState<KnownEnv | ''>('');
  const [hits, setHits] = useState<ModInfo[]>([]);
  const [total, setTotal] = useState(0);
  const [from, setFrom] = useState<'modrinth' | 'curseforge' | 'server'>('modrinth');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  // in a pack, follow the version/loader if the pack changes
  useEffect(() => {
    if (pack) {
      setLoader(packLoader);
      setMc(pack.mcVersion);
    }
  }, [packLoader, pack?.mcVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const params = useMemo(
    () => ({ q: q.trim(), source, loader, mc, env: env || undefined, tag: tag && tag !== '__none' ? tag : undefined, untagged: tag === '__none' }),
    [q, source, loader, mc, env, tag],
  );

  useEffect(() => {
    let stale = false;
    const t = setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        if (idMode) {
          const id = parseCurseforgeId(params.q);
          if (id === 'slug-link') throw new Error(i18n.t('browser.errors.slugLink'));
          if (params.q && id === null) throw new Error(i18n.t('browser.errors.notAnId'));
          const mod = id === null ? undefined : await lookupCurseforgeMod(id);
          if (stale) return;
          if (id !== null && !mod) throw new Error(i18n.t('browser.errors.noCfMod', { id }));
          setHits(mod ? [mod] : []);
          setTotal(mod ? 1 : 0);
          setFrom('curseforge');
          setLoading(false);
          return;
        }
        const r = await searchMods({ ...params, limit: PAGE });
        if (stale) return;
        setHits(r.hits);
        setTotal(r.total);
        setFrom(r.from);
      } catch (e) {
        if (!stale) {
          setError((e as Error).message);
          if (idMode) {
            setHits([]);
            setTotal(0);
          }
        }
      }
      if (!stale) setLoading(false);
    }, 300);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [params, retry, idMode]);

  const loadMore = async () => {
    setLoading(true);
    try {
      const r = await searchMods({ ...params, limit: PAGE, offset: hits.length });
      setHits((h) => [...h, ...r.hits.filter((x) => !h.some((y) => y.id === x.id))]);
      setTotal(r.total);
    } catch (e) {
      setError((e as Error).message);
    }
    setLoading(false);
  };

  // tags of the results and of the pack
  const ids = useMemo(() => [...new Set([...hits.map((h) => h.id), ...(pack?.modIds ?? [])])], [hits, pack?.modIds]);
  const modTags = useModTags(ids);
  const pairs = usePairs(pack?.modIds ?? [], 'involving');
  const inPack = useMemo(() => new Set(pack?.modIds ?? []), [pack?.modIds]);

  // accepted capability -> how many mods of the pack already have it
  const covered = useMemo(() => {
    const map = new Map<string, number>();
    for (const id of pack?.modIds ?? []) for (const s of acceptedTags(modTags.get(id))) if (index.byId.get(s.tagId)?.kind === 'capability') map.set(s.tagId, (map.get(s.tagId) ?? 0) + 1);
    return map;
  }, [pack?.modIds, modTags, index]);

  // hints per candidate from the voted relations with mods of the pack
  const pairHints = useMemo(() => {
    const out = new Map<string, Hint[]>();
    for (const c of pairs) {
      if (!isAccepted(c.up, c.down)) continue;
      const [cand, otherName] = inPack.has(c.modA) && !inPack.has(c.modB) ? [c.modB, c.nameA] : inPack.has(c.modB) && !inPack.has(c.modA) ? [c.modA, c.nameB] : [null, null];
      if (!cand) continue;
      const level: Hint['level'] = c.kind === 'incompatible' ? 'error' : c.kind === 'complementary' ? 'ok' : 'warn';
      out.set(cand, [...(out.get(cand) ?? []), { level, text: i18n.t('browser.pairWith', { kind: i18n.t(`community.pair.${c.kind}.short`), mod: otherName }) }]);
    }
    return out;
  }, [pairs, inPack]);

  const tagOptions = useMemo(
    () =>
      index.tags
        .filter((t) => t.status === 'approved' || t.status === 'proposed')
        .map((t) => ({ id: t.id, label: index.path(t.id), count: t.modCount, category: t.kind === 'category' }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [index],
  );

  const sel = { comboboxProps: { width: 'max-content' as const } };
  const filtered = !!tag || !!env || (pack ? loader !== packLoader || mc !== pack.mcVersion : !!loader || !!mc);
  const clear = () => {
    setTag('');
    setLoader(packLoader);
    setMc(pack?.mcVersion ?? '');
    setEnv('');
  };
  const firstLoad = loading && hits.length === 0;

  return (
    <Stack gap="md">
      <Stack gap="xs">
        <TextInput
          size={pack ? 'sm' : 'md'}
          leftSection={idMode ? <IconHash size={18} /> : <IconSearch size={18} />}
          placeholder={idMode ? tr('browser.placeholder.cfId') : pack ? tr('browser.placeholder.pack') : tr('browser.placeholder.catalog')}
          value={q}
          onChange={(e) => setQ(e.currentTarget.value)}
          autoFocus={!pack}
          rightSection={loading ? <Loader size={16} /> : q ? <CloseButton size="sm" onClick={() => setQ('')} aria-label={tr('browser.clearSearch')} /> : null}
        />
        <Group gap="xs" wrap="wrap">
          <Tooltip label={tr('browser.noCfKey')} disabled={curseforge !== false}>
            <SegmentedControl
              size="xs"
              value={source}
              onChange={(v) => setSource(v as ModSource)}
              data={[
                { value: 'modrinth', label: 'Modrinth' },
                { value: 'curseforge', label: 'CurseForge', disabled: !curseforge },
              ]}
            />
          </Tooltip>
          <Select
            {...sel}
            w={250}
            size="xs"
            leftSection={<IconTag size={14} />}
            searchable
            allowDeselect={false}
            value={tag}
            onChange={(v) => setTag(v ?? '')}
            nothingFoundMessage={tr('browser.noTag')}
            data={[
              { value: '', label: tr('browser.allTags') },
              { value: '__none', label: tr('browser.untagged') },
              ...tagOptions.map((t) => ({ value: t.id, label: t.category ? t.label : `${t.label} (${t.count})` })),
            ]}
          />
          <Select
            {...sel}
            w={160}
            size="xs"
            leftSection={<IconPuzzle size={14} />}
            allowDeselect={false}
            value={loader}
            onChange={(v) => setLoader(v ?? '')}
            data={[
              { value: '', label: tr('browser.anyLoader') },
              ...(packLoader.includes(',')
                ? [{ value: packLoader, label: tr('browser.viaBridge', { loaders: packLoader.split(',').map(loaderLabel).join(' + '), bridges: bridges.map((b) => b.name).join(', ') }) }]
                : []),
              ...LOADERS.map((l) => ({ value: l, label: loaderLabel(l) })),
            ]}
          />
          <Select
            {...sel}
            w={150}
            size="xs"
            leftSection={<IconBox size={14} />}
            searchable
            allowDeselect={false}
            value={mc}
            onChange={(v) => setMc(v ?? '')}
            data={[{ value: '', label: tr('browser.anyVersion') }, ...(mc && !gameVersions.includes(mc) ? [mc, ...gameVersions] : gameVersions).map((v) => ({ value: v, label: v }))]}
          />
          <Select
            {...sel}
            w={150}
            size="xs"
            leftSection={(() => {
              const I = env ? ENV_ICON[env] : IconDevicesPc;
              return <I size={14} />;
            })()}
            allowDeselect={false}
            value={env}
            onChange={(v) => setEnv((v ?? '') as KnownEnv | '')}
            data={[{ value: '', label: tr('browser.anySide') }, ...ENVS.map((e) => ({ value: e, label: envLabel(e) }))]}
          />
          {filtered && (
            <Button size="xs" variant="subtle" color="gray" leftSection={<IconFilterOff size={14} />} onClick={clear}>
              {pack ? tr('browser.backToPack', { mc: pack.mcVersion, loader: packLoader.split(',').map(loaderLabel).join(' + ') }) : tr('browser.clearFilters')}
            </Button>
          )}
          <Text size="xs" c="dimmed" ml="auto">
            {firstLoad ? tr('browser.searching') : tr('browser.count', { count: total, n: total.toLocaleString(i18n.language) })}
          </Text>
        </Group>
        {idMode && (
          <Text size="xs" c="dimmed">
            <Trans i18nKey="browser.cfIdHint" components={{ b: <b /> }} />
          </Text>
        )}
        {from === 'server' && (
          <Text size="xs" c="dimmed">
            {tr('browser.tagFilterHint')}
          </Text>
        )}
      </Stack>

      {error && idMode ? (
        <Alert color="yellow" variant="light" icon={<IconAlertTriangle size={18} />}>
          <Text size="sm">{error}</Text>
        </Alert>
      ) : (
        error && (
          <Alert color="red" variant="light" icon={<IconAlertTriangle size={18} />} title={tr('browser.searchFailed')}>
            <Group justify="space-between">
              <Text size="sm">{error}</Text>
              <Button size="xs" variant="default" leftSection={<IconRefresh size={14} />} onClick={() => setRetry((n) => n + 1)}>
                {tr('browser.tryAgain')}
              </Button>
            </Group>
          </Alert>
        )
      )}

      {firstLoad ? (
        <LoadingRows count={pack ? 5 : 8} height={pack ? 72 : 96} />
      ) : idMode && !error && hits.length === 0 ? (
        <Empty icon={<IconHash size={26} />} title={tr('browser.addById')}>
          {tr('browser.addByIdHint')}
        </Empty>
      ) : !loading && !error && hits.length === 0 ? (
        <Empty
          icon={tag === '__none' ? <IconConfetti size={26} /> : <IconSearchOff size={26} />}
          title={tag === '__none' ? tr('browser.allTagged') : tr('browser.nothingFound')}
          action={
            filtered ? (
              <Button variant="default" size="xs" onClick={clear}>
                {tr('browser.clearFilters')}
              </Button>
            ) : undefined
          }
        >
          {tag === '__none' ? tr('browser.allTaggedHint') : tag ? tr('browser.noModWithTag') : tr('browser.tryOther')}
        </Empty>
      ) : (
        <Stack gap="xs" style={{ opacity: loading ? 0.6 : 1, transition: 'opacity 150ms' }}>
          {hits.map((m) => {
            const scores = modTags.get(m.id);
            const hints = pairHints.get(m.id) ?? [];
            const capOverlap = pack && !inPack.has(m.id) && !hints.length ? acceptedTags(scores).filter((s) => covered.has(s.tagId)) : [];
            const added = inPack.has(m.id);
            return (
              <Paper key={m.id} withBorder p={pack ? 'sm' : 'md'} className="hover-card clickable" onClick={() => onOpen(m.id)}>
                <Group wrap="nowrap" align="flex-start" gap="md">
                  <ModIcon mod={m} size={pack ? undefined : 'lg'} />
                  <Box style={{ flex: 1, minWidth: 0 }}>
                    <Group gap={8} wrap="wrap">
                      <Text fw={650} size={pack ? 'sm' : 'md'} className="mod-name">
                        {m.name}
                      </Text>
                      <EnvBadge mod={m} size="xs" />
                      {m.source === 'curseforge' && <SourceBadge mod={m} />}
                      {added && (
                        <Badge size="sm" color="grass" leftSection={<IconCheck size={12} />}>
                          {tr('browser.inPack')}
                        </Badge>
                      )}
                    </Group>
                    <Text size="sm" c="dimmed" lineClamp={pack ? 1 : 2} mt={2}>
                      {m.description}
                    </Text>
                    <Group gap="md" mt={8} wrap="wrap">
                      <ModTagChips index={index} scores={scores} />
                    </Group>
                    {hints.map((h, i) => (
                      <Text key={i} size="xs" c={HINT_COLOR[h.level]} mt={4}>
                        {h.level === 'ok' ? '✓' : '!'} {tr('browser.communityHint', { text: h.text })}
                      </Text>
                    ))}
                    {capOverlap.length > 0 && (
                      <Text size="xs" c="yellow" mt={4}>
                        ! {tr('browser.capOverlap', { tags: capOverlap.map((s) => `“${index.byId.get(s.tagId)?.name}”`).join(', ') })}
                      </Text>
                    )}
                  </Box>
                  <Stack gap={6} align="flex-end" style={{ flexShrink: 0 }}>
                    {onAdd ? (
                      <Button
                        size="xs"
                        variant={added ? 'subtle' : 'light'}
                        color={added ? 'gray' : undefined}
                        disabled={added}
                        leftSection={added ? <IconCheck size={14} /> : <IconPlus size={14} />}
                        onClick={(e) => {
                          e.stopPropagation();
                          onAdd(m.id);
                        }}
                      >
                        {added ? tr('browser.inPackButton') : tr('browser.add')}
                      </Button>
                    ) : (
                      <AddToPackMenu mod={m} compact />
                    )}
                    <Group gap={4} wrap="nowrap" c="dimmed" visibleFrom="xs">
                      <IconDownload size={13} />
                      <Text size="xs" c="dimmed">
                        {fmtDownloads(m.downloads)}
                      </Text>
                    </Group>
                    {!pack && (
                      <Text size="xs" c="dimmed" visibleFrom="sm" ta="right" maw={160} truncate>
                        {m.loaders.map(loaderLabel).join(' · ')}
                      </Text>
                    )}
                  </Stack>
                </Group>
              </Paper>
            );
          })}
          {hits.length < total && (
            <Button variant="default" mt={4} loading={loading} onClick={loadMore} fullWidth>
              {tr('common.loadMore')}
            </Button>
          )}
        </Stack>
      )}
    </Stack>
  );
}
