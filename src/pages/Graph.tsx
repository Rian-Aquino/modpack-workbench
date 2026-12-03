import { useEffect, useMemo, useRef, useState } from 'react';
import cytoscape, { type ElementDefinition } from 'cytoscape';
import dagre from 'cytoscape-dagre';
import { Center, Checkbox, Group, Paper, Select, Stack, Text, ThemeIcon } from '@mantine/core';
import { IconHierarchy3, IconPackages } from '@tabler/icons-react';
import { Page, PageHeader } from '../components/ui';
import { LOADERS, mrModId, type DepType, type ModInfo } from '../lib/types';
import { acceptedTags, tagColor, useModTags, usePairs, useTagIndex } from '../lib/community';
import { isAccepted } from '../../shared/community';
import { ModDrawer } from '../components/ModDrawer';
import { loaderLabel } from '../lib/packCheck';
import { loaderMatches } from '../lib/versions';
import { searchMods, useMods, useSyncDeps } from '../lib/mods';
import { usePacks } from '../lib/packs';
import { useCurrentUser } from '../lib/auth';

cytoscape.use(dagre);

type EdgeKind = DepType | 'conflicts' | 'overlap' | 'maybe';

export function GraphPage({ initialScope }: { initialScope?: string }) {
  const { user } = useCurrentUser();
  const { packs } = usePacks();
  const index = useTagIndex();
  const [scope, setScope] = useState(initialScope ?? '');
  const [loader, setLoader] = useState('');
  const [showOptional, setShowOptional] = useState(true);
  const [showExternal, setShowExternal] = useState(true);
  const [showOverlap, setShowOverlap] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialScope) setScope(initialScope);
  }, [initialScope]);
  // sem escopo escolhido: primeiro pack da conta
  useEffect(() => {
    if (!scope && packs?.length) setScope(`pack:${packs[0].id}`);
  }, [scope, packs]);

  // mods do escopo: os do pack, ou os que têm a tag (catálogo do servidor)
  const [tagModIds, setTagModIds] = useState<string[]>([]);
  useEffect(() => {
    setTagModIds([]);
    if (!scope.startsWith('tag:')) return;
    let stale = false;
    searchMods({ tag: scope.slice(4), limit: 100 })
      .then((r) => !stale && setTagModIds(r.hits.map((m) => m.id)))
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [scope]);
  const scopeIdsRaw = useMemo(() => (scope.startsWith('pack:') ? (packs?.find((p) => p.id === scope.slice(5))?.modIds ?? []) : tagModIds), [scope, packs, tagModIds]);
  const scopeMap = useMods(scopeIdsRaw);
  const syncing = useSyncDeps(scopeIdsRaw);
  const scopeMods = useMemo(() => scopeIdsRaw.map((id) => scopeMap.get(id)).filter((m): m is ModInfo => !!m && (!loader || !m.loaders.length || loaderMatches(m.loaders, loader))), [scopeIdsRaw, scopeMap, loader]);
  const scopeIds = useMemo(() => scopeMods.map((m) => m.id), [scopeMods]);
  const modTags = useModTags(scopeIds);
  const pairs = usePairs(scopeIds, 'within');
  const depIds = useMemo(() => [...new Set(scopeMods.flatMap((m) => m.depSummary.map((d) => mrModId(d.projectId))))].filter((id) => !scopeMap.has(id)), [scopeMods, scopeMap]);
  const external = useMods(depIds);

  const elements = useMemo(() => {
    const inScope = new Set(scopeIds);
    const edges: { from: string; to: string; kind: EdgeKind }[] = [];
    for (const m of scopeMods) {
      for (const d of m.depSummary) {
        if (loader && !d.loaders.some((l) => loaderMatches([l], loader))) continue;
        if (d.type === 'optional' && !showOptional) continue;
        const to = mrModId(d.projectId);
        if (to === m.id) continue;
        if (!inScope.has(to) && !showExternal) continue;
        edges.push({ from: m.id, to, kind: d.type });
      }
    }
    // relações votadas pela comunidade
    const resolved = new Set<string>();
    for (const c of pairs) {
      if (!isAccepted(c.up, c.down)) continue;
      resolved.add([c.modA, c.modB].sort().join('|'));
      if (c.kind === 'incompatible') edges.push({ from: c.modA, to: c.modB, kind: 'conflicts' });
      else if (c.kind === 'redundant' && showOverlap) edges.push({ from: c.modA, to: c.modB, kind: 'overlap' });
    }
    // mesma capacidade, sem relação votada: possível sobreposição
    if (showOverlap) {
      const byCap = new Map<string, string[]>();
      for (const m of scopeMods)
        for (const sc of acceptedTags(modTags.get(m.id)))
          if (index.byId.get(sc.tagId)?.kind === 'capability') byCap.set(sc.tagId, [...(byCap.get(sc.tagId) ?? []), m.id]);
      for (const group of byCap.values())
        for (let i = 0; i < group.length; i++)
          for (let j = i + 1; j < group.length; j++) {
            const key = [group[i], group[j]].sort().join('|');
            if (resolved.has(key)) continue;
            resolved.add(key);
            edges.push({ from: group[i], to: group[j], kind: 'maybe' });
          }
    }

    const nodeIds = new Set<string>(scopeIds);
    for (const e of edges) {
      nodeIds.add(e.from);
      nodeIds.add(e.to);
    }
    const els: ElementDefinition[] = [];
    for (const id of nodeIds) {
      const m = scopeMap.get(id);
      if (m) {
        const first = acceptedTags(modTags.get(m.id))[0];
        els.push({ data: { id, label: m.name, color: first ? tagColor(index, first.tagId) : '#5d6672' } });
      } else {
        els.push({ data: { id, label: external.get(id)?.name ?? id.replace(/^mr-/, ''), color: '#2a2e35' }, classes: 'external' });
      }
    }
    edges.forEach((e, i) => els.push({ data: { id: `e${i}`, source: e.from, target: e.to }, classes: e.kind }));
    return els;
  }, [scopeIds, scopeMods, scopeMap, external, pairs, modTags, index, loader, showOptional, showExternal, showOverlap]);

  useEffect(() => {
    if (!container.current) return;
    const nodeCount = elements.filter((e) => !e.data.source).length;
    const cy = cytoscape({
      container: container.current,
      elements,
      wheelSensitivity: 0.3,
      minZoom: 0.05,
      style: [
        {
          selector: 'node',
          style: {
            label: 'data(label)',
            'background-color': 'data(color)',
            shape: 'round-rectangle',
            width: 22,
            height: 22,
            color: '#d6d9de',
            'font-size': 11,
            'text-valign': 'bottom',
            'text-margin-y': 4,
            'text-outline-color': '#111316',
            'text-outline-width': 2,
          },
        },
        { selector: 'node.external', style: { 'border-width': 1.5, 'border-style': 'dashed', 'border-color': '#8a919b', color: '#9aa1ab' } },
        { selector: 'node:selected', style: { 'border-width': 3, 'border-color': '#fff' } },
        { selector: 'edge', style: { width: 1.6, 'curve-style': 'bezier', 'target-arrow-shape': 'triangle', 'arrow-scale': 0.9 } },
        { selector: 'edge.required', style: { 'line-color': '#6fbf4a', 'target-arrow-color': '#6fbf4a' } },
        { selector: 'edge.optional', style: { 'line-color': '#4a9fe0', 'target-arrow-color': '#4a9fe0', 'line-style': 'dashed', opacity: 0.7 } },
        { selector: 'edge.embedded', style: { 'line-color': '#777', 'target-arrow-color': '#777', 'line-style': 'dotted' } },
        { selector: 'edge.incompatible, edge.conflicts', style: { 'line-color': '#e5534b', 'target-arrow-shape': 'tee', 'target-arrow-color': '#e5534b', width: 2.2 } },
        { selector: 'edge.overlap', style: { 'line-color': '#d9a33b', 'line-style': 'dashed', 'target-arrow-shape': 'none', width: 2.4, 'curve-style': 'unbundled-bezier' } },
        { selector: 'edge.maybe', style: { 'line-color': '#d9a33b', 'line-style': 'dotted', 'target-arrow-shape': 'none', width: 1.5, opacity: 0.6, 'curve-style': 'unbundled-bezier' } },
        { selector: '.faded', style: { opacity: 0.12 } },
      ],
      layout: (nodeCount > 600 ? { name: 'cose', animate: false } : { name: 'dagre', rankDir: 'LR', nodeSep: 22, rankSep: 170, animate: false }) as cytoscape.LayoutOptions,
    });
    cy.on('tap', 'node', (e) => {
      const n = e.target;
      setSelected(n.id());
      cy.elements().addClass('faded');
      n.closedNeighborhood().removeClass('faded');
    });
    cy.on('tap', (e) => {
      if (e.target === cy) {
        cy.elements().removeClass('faded');
        setSelected(null);
      }
    });
    return () => cy.destroy();
  }, [elements]);

  const nodeCount = elements.filter((e) => !e.data.source).length;
  // tags com mods; a tag do escopo atual entra mesmo sem contagem (ex.: categoria vinda de um link)
  const scopeTag = scope.startsWith('tag:') ? index.byId.get(scope.slice(4)) : undefined;
  const tagOptions = index.votable.filter((t) => t.modCount > 0);
  if (scopeTag && !tagOptions.includes(scopeTag)) tagOptions.unshift(scopeTag);
  const scopeData = [
    ...(user && packs?.length ? [{ group: 'Meus modpacks', items: packs.map((p) => ({ value: `pack:${p.id}`, label: p.name })) }] : []),
    { group: 'Tag', items: tagOptions.map((t) => ({ value: `tag:${t.id}`, label: index.path(t.id) })) },
  ];

  return (
    <Page wide>
      <PageHeader
        title="Grafo de dependências"
        description={
          <span className="legend">
            <span className="req">exige</span>
            <span className="opt">opcional</span>
            <span className="inc">incompatível / conflito</span>
            <span className="emb">embutido</span>
            <span className="ovl">redundantes (votado)</span>
            <span className="may">mesma capacidade</span>
          </span>
        }
      />
      <Paper withBorder p="sm" mb="sm">
          <Group gap="sm">
            <Select w={280} leftSection={<IconPackages size={14} />} searchable placeholder="Escolha um pack ou uma tag…" value={scope || null} onChange={(v) => setScope(v ?? '')} data={scopeData} nothingFoundMessage="Nada encontrado" comboboxProps={{ width: 'max-content' }} />
            <Select w={150} allowDeselect={false} value={loader} onChange={(v) => setLoader(v ?? '')} data={[{ value: '', label: 'Todos loaders' }, ...LOADERS.map((l) => ({ value: l, label: loaderLabel(l) }))]} />
            <Checkbox size="xs" label="opcionais" checked={showOptional} onChange={(e) => setShowOptional(e.currentTarget.checked)} />
            <Checkbox size="xs" label="dependências fora do escopo" checked={showExternal} onChange={(e) => setShowExternal(e.currentTarget.checked)} />
            <Checkbox size="xs" label="sobreposição" checked={showOverlap} onChange={(e) => setShowOverlap(e.currentTarget.checked)} />
          </Group>
      </Paper>
      <div className="graph-wrap">
        <div ref={container} style={{ position: 'absolute', inset: 0 }} />
        {nodeCount === 0 && (
          <Center style={{ position: 'absolute', inset: 0 }}>
            <Stack align="center" gap="xs">
              <ThemeIcon size={52} radius="xl" variant="light" color="gray">
                <IconHierarchy3 size={26} />
              </ThemeIcon>
              <Text fw={600}>{scope ? 'Nada para mostrar aqui' : 'Escolha o que visualizar'}</Text>
              <Text size="sm" c="dimmed" maw={360} ta="center">
                {scope ? 'Este pack ou tag ainda não tem mods (ou eles foram filtrados pelo loader).' : 'Selecione um dos seus packs ou uma tag na barra acima para ver dependências, conflitos e sobreposições.'}
              </Text>
            </Stack>
          </Center>
        )}
      </div>
      <Text size="xs" c="dimmed" mt={6}>
        {nodeCount} nós{syncing > 0 && ` · baixando dependências de ${syncing} mod(s)…`} · clique num mod para destacar as relações e abrir a ficha.
      </Text>
      <ModDrawer modId={selected} onClose={() => setSelected(null)} onOpen={setSelected} />
    </Page>
  );
}
