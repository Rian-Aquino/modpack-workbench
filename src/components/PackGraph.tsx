import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import cytoscape, { type ElementDefinition } from 'cytoscape';
import dagre from 'cytoscape-dagre';
import { Center, Checkbox, Group, SegmentedControl, Stack, Text, ThemeIcon } from '@mantine/core';
import { IconHierarchy3 } from '@tabler/icons-react';
import { envLabel } from '../lib/labels';
import { depModId, loaderMatches, modEnv, type DepType, type ModEnv, type ModInfo, type ModVersion, type Pack } from '../lib/types';
import { acceptedTags, tagColor, useModTags, usePairs, useTagIndex } from '../lib/community';
import { isAccepted } from '../../shared/community';
import { useMods } from '../lib/mods';
import { GUEST_SUBSTITUTES } from '../../shared/bridges';

cytoscape.use(dagre);

type EdgeKind = DepType | 'conflicts' | 'overlap' | 'maybe';

const ENV_HEX: Record<ModEnv, string> = { client: '#4a9fe0', server: '#e8890c', both: '#9b6bdf', unknown: '#5d6672' };

/**
 * Graph of a pack's mods: dependencies of the chosen versions, conflicts and overlaps.
 * Clicking a mod highlights its links and opens its page.
 */
export function PackGraph({
  pack,
  mods,
  resolved,
  warnLevel,
  onOpen,
}: {
  pack: Pack;
  /** mods of the pack (and of the dependencies) already loaded by the pack builder */
  mods: Map<string, ModInfo>;
  /** chosen version of each mod of the pack */
  resolved: Map<string, ModVersion | null>;
  /** warning level of each mod (error/warning) to highlight in the graph */
  warnLevel: Map<string, string>;
  onOpen: (id: string) => void;
}) {
  const { t } = useTranslation();
  const index = useTagIndex();
  const [showOptional, setShowOptional] = useState(true);
  const [showExternal, setShowExternal] = useState(true);
  const [showOverlap, setShowOverlap] = useState(true);
  const [colorBy, setColorBy] = useState<'env' | 'tag'>('env');
  const container = useRef<HTMLDivElement>(null);

  const ids = pack.modIds;
  const modTags = useModTags(ids);
  const pairs = usePairs(ids, 'within');

  // dependencies: from the version chosen for the pack; with no version, the mod's summary for the pack's loader
  const depsOf = useMemo(() => {
    const out = new Map<string, { to: string; type: DepType }[]>();
    for (const id of ids) {
      const v = resolved.get(id);
      const guest = v && !loaderMatches(v.loaders, pack.loader);
      // dependency of a translated mod met by another mod on the pack's loader (e.g. Fabric API → Forgified Fabric API)
      const sub = (to: string) => (guest ? (GUEST_SUBSTITUTES.find((s) => s.dep === to && s.hosts.includes(pack.loader) && v.loaders.includes(s.guest) && !ids.includes(to))?.by ?? to) : to);
      const list = v
        ? v.deps.filter((d) => depModId(d)).map((d) => ({ to: sub(depModId(d)!), type: d.type }))
        : (mods.get(id)?.depSummary ?? []).filter((d) => d.loaders.some((l) => loaderMatches([l], pack.loader))).map((d) => ({ to: depModId(d)!, type: d.type }));
      out.set(id, list);
    }
    return out;
  }, [ids, resolved, mods, pack.loader]);
  const externalIds = useMemo(() => [...new Set([...depsOf.values()].flat().map((d) => d.to))].filter((id) => !ids.includes(id)), [depsOf, ids]);
  const external = useMods(externalIds);

  const elements = useMemo(() => {
    const inPack = new Set(ids);
    const edges: { from: string; to: string; kind: EdgeKind }[] = [];
    for (const [from, list] of depsOf)
      for (const d of list) {
        if (d.to === from) continue;
        if (d.type === 'optional' && !showOptional) continue;
        if (!inPack.has(d.to) && !showExternal) continue;
        edges.push({ from, to: d.to, kind: d.type });
      }
    // relations voted by the community
    const seen = new Set<string>();
    for (const c of pairs) {
      if (!isAccepted(c.up, c.down)) continue;
      seen.add([c.modA, c.modB].sort().join('|'));
      if (c.kind === 'incompatible') edges.push({ from: c.modA, to: c.modB, kind: 'conflicts' });
      else if (c.kind === 'redundant' && showOverlap) edges.push({ from: c.modA, to: c.modB, kind: 'overlap' });
    }
    // same capability, no voted relation: possible overlap
    if (showOverlap) {
      const byCap = new Map<string, string[]>();
      for (const id of ids) for (const sc of acceptedTags(modTags.get(id))) if (index.byId.get(sc.tagId)?.kind === 'capability') byCap.set(sc.tagId, [...(byCap.get(sc.tagId) ?? []), id]);
      for (const group of byCap.values())
        for (let i = 0; i < group.length; i++)
          for (let j = i + 1; j < group.length; j++) {
            const key = [group[i], group[j]].sort().join('|');
            if (seen.has(key)) continue;
            seen.add(key);
            edges.push({ from: group[i], to: group[j], kind: 'maybe' });
          }
    }

    const nodeIds = new Set<string>(ids);
    for (const e of edges) {
      nodeIds.add(e.from);
      nodeIds.add(e.to);
    }
    const els: ElementDefinition[] = [];
    for (const id of nodeIds) {
      const m = mods.get(id);
      if (inPack.has(id)) {
        const first = acceptedTags(modTags.get(id)).find((s) => index.active(s.tagId));
        const color = colorBy === 'env' ? ENV_HEX[m ? modEnv(m) : 'unknown'] : first ? tagColor(index, first.tagId) : '#5d6672';
        const lvl = warnLevel.get(id);
        els.push({ data: { id, label: m?.name ?? id, color }, classes: lvl === 'error' ? 'has-error' : lvl === 'warn' ? 'has-warn' : '' });
      } else {
        // dependency that isn't in the pack
        els.push({ data: { id, label: (m ?? external.get(id))?.name ?? id.replace(/^mr-/, ''), color: '#2a2e35' }, classes: 'external' });
      }
    }
    edges.forEach((e, i) => els.push({ data: { id: `e${i}`, source: e.from, target: e.to }, classes: e.kind }));
    return els;
  }, [ids, depsOf, mods, external, pairs, modTags, index, warnLevel, colorBy, showOptional, showExternal, showOverlap]);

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
        { selector: 'node.has-error', style: { 'border-width': 3, 'border-color': '#e5534b' } },
        { selector: 'node.has-warn', style: { 'border-width': 3, 'border-color': '#d9a33b' } },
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
      cy.elements().addClass('faded');
      n.closedNeighborhood().removeClass('faded');
      onOpen(n.id());
    });
    cy.on('tap', (e) => {
      if (e.target === cy) cy.elements().removeClass('faded');
    });
    return () => cy.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elements]);

  const nodeCount = elements.filter((e) => !e.data.source).length;

  return (
    <Stack gap="sm">
      <Group gap="md" wrap="wrap" justify="space-between">
        <Group gap="md" wrap="wrap">
          <Checkbox size="xs" label={t('graph.optional')} checked={showOptional} onChange={(e) => setShowOptional(e.currentTarget.checked)} />
          <Checkbox size="xs" label={t('graph.external')} checked={showExternal} onChange={(e) => setShowExternal(e.currentTarget.checked)} />
          <Checkbox size="xs" label={t('graph.overlap')} checked={showOverlap} onChange={(e) => setShowOverlap(e.currentTarget.checked)} />
        </Group>
        <Group gap="xs">
          <Text size="xs" c="dimmed">
            {t('graph.colorBy')}
          </Text>
          <SegmentedControl
            size="xs"
            value={colorBy}
            onChange={(v) => setColorBy(v as 'env' | 'tag')}
            data={[
              { value: 'env', label: t('graph.bySide') },
              { value: 'tag', label: t('graph.byTag') },
            ]}
          />
        </Group>
      </Group>
      <div className="legend">
        <span className="req">{t('graph.legend.requires')}</span>
        <span className="opt">{t('graph.legend.optional')}</span>
        <span className="inc">{t('graph.legend.incompatible')}</span>
        <span className="emb">{t('graph.legend.embedded')}</span>
        <span className="ovl">{t('graph.legend.redundant')}</span>
        <span className="may">{t('graph.legend.sameCapability')}</span>
        {colorBy === 'env' &&
          (['client', 'server', 'both'] as ModEnv[]).map((e) => (
            <span key={e} className="dot" style={{ ['--dot' as string]: ENV_HEX[e] }}>
              {envLabel(e)}
            </span>
          ))}
        <span className="dot ext">{t('graph.legend.outside')}</span>
      </div>
      <div className="graph-wrap">
        <div ref={container} style={{ position: 'absolute', inset: 0 }} />
        {nodeCount === 0 && (
          <Center style={{ position: 'absolute', inset: 0 }}>
            <Stack align="center" gap="xs">
              <ThemeIcon size={52} radius="xl" variant="light" color="gray">
                <IconHierarchy3 size={26} />
              </ThemeIcon>
              <Text fw={600}>{t('graph.emptyTitle')}</Text>
              <Text size="sm" c="dimmed" maw={360} ta="center">
                {t('graph.emptyHint')}
              </Text>
            </Stack>
          </Center>
        )}
      </div>
      <Text size="xs" c="dimmed">
        {t('graph.footer', { count: nodeCount })}
      </Text>
    </Stack>
  );
}
