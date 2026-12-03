import { useEffect, useMemo, useState } from 'react';
import { Alert, Badge, Box, Button, CloseButton, Group, Loader, Paper, Select, Stack, Text, TextInput } from '@mantine/core';
import { IconAlertTriangle, IconBox, IconCheck, IconConfetti, IconDevicesPc, IconDownload, IconFilterOff, IconPlus, IconPuzzle, IconRefresh, IconSearch, IconSearchOff, IconTag } from '@tabler/icons-react';
import type { ModInfo, Pack } from '../lib/types';
import { ENV_LABEL, ENVS, LOADERS, type KnownEnv } from '../lib/types';
import { searchMods, useGameVersions } from '../lib/mods';
import { acceptedTags, useModTags, usePairs, useTagIndex } from '../lib/community';
import { loaderLabel } from '../lib/packCheck';
import { isAccepted, PAIR_SHORT } from '../../shared/community';
import { ENV_ICON, EnvBadge, fmtDownloads, ModIcon } from './common';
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
 * Busca de mods: texto e filtros vão para o Modrinth; filtro por tag (ou "sem tag") usa o
 * catálogo do servidor. As tags da comunidade aparecem por cima de cada resultado.
 * Com `pack`, vira o seletor do montador: filtra pela versão/loader do pack e mostra avisos.
 */
export function ModBrowser({ pack, onOpen, onAdd, initialTag }: { pack?: Pack; onOpen: (id: string) => void; onAdd?: (id: string) => void; initialTag?: string }) {
  const index = useTagIndex();
  const gameVersions = useGameVersions();
  const [q, setQ] = useState('');
  const [tag, setTag] = useState(initialTag ?? '');
  const [loader, setLoader] = useState<string>(pack?.loader ?? '');
  const [mc, setMc] = useState(pack?.mcVersion ?? '');
  const [env, setEnv] = useState<KnownEnv | ''>('');
  const [hits, setHits] = useState<ModInfo[]>([]);
  const [total, setTotal] = useState(0);
  const [from, setFrom] = useState<'modrinth' | 'server'>('modrinth');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  // no pack, acompanha a versão/loader se o pack mudar
  useEffect(() => {
    if (pack) {
      setLoader(pack.loader);
      setMc(pack.mcVersion);
    }
  }, [pack?.loader, pack?.mcVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const params = useMemo(() => ({ q: q.trim(), loader, mc, env: env || undefined, tag: tag && tag !== '__none' ? tag : undefined, untagged: tag === '__none' }), [q, loader, mc, env, tag]);

  useEffect(() => {
    let stale = false;
    const t = setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const r = await searchMods({ ...params, limit: PAGE });
        if (stale) return;
        setHits(r.hits);
        setTotal(r.total);
        setFrom(r.from);
      } catch (e) {
        if (!stale) setError((e as Error).message);
      }
      if (!stale) setLoading(false);
    }, 300);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [params, retry]);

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

  // tags dos resultados e do pack
  const ids = useMemo(() => [...new Set([...hits.map((h) => h.id), ...(pack?.modIds ?? [])])], [hits, pack?.modIds]);
  const modTags = useModTags(ids);
  const pairs = usePairs(pack?.modIds ?? [], 'involving');
  const inPack = useMemo(() => new Set(pack?.modIds ?? []), [pack?.modIds]);

  // capacidade aceita -> nomes dos mods do pack que já a têm
  const covered = useMemo(() => {
    const map = new Map<string, number>();
    for (const id of pack?.modIds ?? [])
      for (const s of acceptedTags(modTags.get(id))) if (index.byId.get(s.tagId)?.kind === 'capability') map.set(s.tagId, (map.get(s.tagId) ?? 0) + 1);
    return map;
  }, [pack?.modIds, modTags, index]);

  // avisos por candidato a partir das relações votadas com mods do pack
  const pairHints = useMemo(() => {
    const out = new Map<string, Hint[]>();
    for (const c of pairs) {
      if (!isAccepted(c.up, c.down)) continue;
      const [cand, otherName] = inPack.has(c.modA) && !inPack.has(c.modB) ? [c.modB, c.nameA] : inPack.has(c.modB) && !inPack.has(c.modA) ? [c.modA, c.nameB] : [null, null];
      if (!cand) continue;
      const level: Hint['level'] = c.kind === 'incompatible' ? 'error' : c.kind === 'complementary' ? 'ok' : 'warn';
      out.set(cand, [...(out.get(cand) ?? []), { level, text: `${PAIR_SHORT[c.kind]} com ${otherName}` }]);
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
  const filtered = !!tag || !!env || (pack ? loader !== pack.loader || mc !== pack.mcVersion : !!loader || !!mc);
  const clear = () => {
    setTag('');
    setLoader(pack?.loader ?? '');
    setMc(pack?.mcVersion ?? '');
    setEnv('');
  };
  const firstLoad = loading && hits.length === 0;

  return (
    <Stack gap="md">
      <Stack gap="xs">
        <TextInput
          size={pack ? 'sm' : 'md'}
          leftSection={<IconSearch size={18} />}
          placeholder={pack ? 'Buscar mods para este pack…' : 'Buscar mods por nome — ex.: sodium, create, jei…'}
          value={q}
          onChange={(e) => setQ(e.currentTarget.value)}
          autoFocus={!pack}
          rightSection={loading ? <Loader size={16} /> : q ? <CloseButton size="sm" onClick={() => setQ('')} aria-label="Limpar busca" /> : null}
        />
        <Group gap="xs" wrap="wrap">
          <Select
            {...sel}
            w={250}
            size="xs"
            leftSection={<IconTag size={14} />}
            searchable
            allowDeselect={false}
            value={tag}
            onChange={(v) => setTag(v ?? '')}
            nothingFoundMessage="Nenhuma tag"
            data={[{ value: '', label: 'Todas as tags' }, { value: '__none', label: 'Sem tag ainda' }, ...tagOptions.map((t) => ({ value: t.id, label: t.category ? t.label : `${t.label} (${t.count})` }))]}
          />
          <Select {...sel} w={160} size="xs" leftSection={<IconPuzzle size={14} />} allowDeselect={false} value={loader} onChange={(v) => setLoader(v ?? '')} data={[{ value: '', label: 'Qualquer loader' }, ...LOADERS.map((l) => ({ value: l, label: loaderLabel(l) }))]} />
          <Select
            {...sel}
            w={150}
            size="xs"
            leftSection={<IconBox size={14} />}
            searchable
            allowDeselect={false}
            value={mc}
            onChange={(v) => setMc(v ?? '')}
            data={[{ value: '', label: 'Qualquer versão' }, ...(mc && !gameVersions.includes(mc) ? [mc, ...gameVersions] : gameVersions).map((v) => ({ value: v, label: v }))]}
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
            data={[{ value: '', label: 'Qualquer lado' }, ...ENVS.map((e) => ({ value: e, label: ENV_LABEL[e] }))]}
          />
          {filtered && (
            <Button size="xs" variant="subtle" color="gray" leftSection={<IconFilterOff size={14} />} onClick={clear}>
              {pack ? `Voltar para ${pack.mcVersion} / ${loaderLabel(pack.loader)}` : 'Limpar filtros'}
            </Button>
          )}
          <Text size="xs" c="dimmed" ml="auto">
            {firstLoad ? 'Buscando…' : `${total.toLocaleString('pt-BR')} mod(s)`}
          </Text>
        </Group>
        {from === 'server' && (
          <Text size="xs" c="dimmed">
            Filtrando por tag: aparecem só os mods que já passaram pelo site e foram marcados pela comunidade.
          </Text>
        )}
      </Stack>

      {error && (
        <Alert color="red" variant="light" icon={<IconAlertTriangle size={18} />} title="A busca falhou">
          <Group justify="space-between">
            <Text size="sm">{error}</Text>
            <Button size="xs" variant="default" leftSection={<IconRefresh size={14} />} onClick={() => setRetry((n) => n + 1)}>
              Tentar de novo
            </Button>
          </Group>
        </Alert>
      )}

      {firstLoad ? (
        <LoadingRows count={pack ? 5 : 8} height={pack ? 72 : 96} />
      ) : !loading && !error && hits.length === 0 ? (
        <Empty
          icon={tag === '__none' ? <IconConfetti size={26} /> : <IconSearchOff size={26} />}
          title={tag === '__none' ? 'Todos marcados!' : 'Nada encontrado'}
          action={
            filtered ? (
              <Button variant="default" size="xs" onClick={clear}>
                Limpar filtros
              </Button>
            ) : undefined
          }
        >
          {tag === '__none'
            ? 'Todos os mods que já passaram pelo site têm tag.'
            : tag
              ? 'Nenhum mod com essa tag (e esses filtros) ainda. Busque o mod pelo nome e vote a tag nele.'
              : 'Tente outro nome ou tire algum filtro.'}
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
                      {added && (
                        <Badge size="sm" color="grass" leftSection={<IconCheck size={12} />}>
                          no pack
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
                        {h.level === 'ok' ? '✓' : '!'} Comunidade: {h.text}
                      </Text>
                    ))}
                    {capOverlap.length > 0 && (
                      <Text size="xs" c="yellow" mt={4}>
                        ! O pack já tem mod com {capOverlap.map((s) => `“${index.byId.get(s.tagId)?.name}”`).join(', ')}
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
                        {added ? 'No pack' : 'Adicionar'}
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
              Carregar mais
            </Button>
          )}
        </Stack>
      )}
    </Stack>
  );
}
