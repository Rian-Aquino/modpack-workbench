import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import cytoscape, { type ElementDefinition } from 'cytoscape';
import dagre from 'cytoscape-dagre';
import { db, mrModId } from '../lib/db';
import type { DepType, Mod } from '../lib/types';
import { LOADERS } from '../lib/types';
import { useTags } from '../components/common';
import { ModEditor } from '../components/ModEditor';
import { loaderLabel } from '../lib/packCheck';
import { loaderMatches } from '../lib/versions';
import { addModrinthProjects } from '../lib/importer';

cytoscape.use(dagre);

type EdgeKind = DepType | 'conflicts' | 'overlap';

export function GraphPage({ initialScope }: { initialScope?: string }) {
  const mods = useLiveQuery(() => db.mods.toArray(), []);
  const refs = useLiveQuery(() => db.refs.toArray(), []) ?? [];
  const packs = useLiveQuery(() => db.packs.toArray(), []) ?? [];
  const relations = useLiveQuery(() => db.relations.toArray(), []) ?? [];
  const { tags, byId: tagById } = useTags();
  const [scope, setScope] = useState(initialScope ?? 'catalog');
  const [loader, setLoader] = useState('');
  const [showOptional, setShowOptional] = useState(true);
  const [showExternal, setShowExternal] = useState(true);
  const [showOverlap, setShowOverlap] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialScope) setScope(initialScope);
  }, [initialScope]);

  const elements = useMemo(() => {
    if (!mods) return [];
    const modById = new Map(mods.map((m) => [m.id, m]));
    const refById = new Map(refs.map((r) => [r.id, r]));
    let scopeMods: Mod[];
    let restrictToEdges = false;
    if (scope.startsWith('pack:')) {
      const p = packs.find((x) => x.id === scope.slice(5));
      scopeMods = (p?.modIds ?? []).map((id) => modById.get(id)).filter((m): m is Mod => !!m);
    } else if (scope.startsWith('tag:')) {
      scopeMods = mods.filter((m) => m.featureTags.includes(scope.slice(4)));
    } else {
      scopeMods = mods;
      restrictToEdges = true;
    }
    if (loader) scopeMods = scopeMods.filter((m) => !m.loaders.length || loaderMatches(m.loaders, loader));
    const inScope = new Set(scopeMods.map((m) => m.id));

    const edges: { from: string; to: string; kind: EdgeKind }[] = [];
    for (const m of scopeMods) {
      for (const d of m.depSummary ?? []) {
        if (loader && !d.loaders.some((l) => l === loader || (loader === 'quilt' && l === 'fabric'))) continue;
        if (d.type === 'optional' && !showOptional) continue;
        const to = mrModId(d.projectId);
        if (to === m.id) continue;
        if (!modById.has(to) && !showExternal) continue;
        edges.push({ from: m.id, to, kind: d.type });
      }
    }
    for (const r of relations) {
      if (!inScope.has(r.fromModId) && !inScope.has(r.toModId)) continue;
      if (r.type === 'optional' && !showOptional) continue;
      edges.push({ from: r.fromModId, to: r.toModId, kind: r.type === 'requires' ? 'required' : r.type === 'conflicts' ? 'conflicts' : 'optional' });
    }
    if (showOverlap && !restrictToEdges) {
      for (const t of tags.filter((x) => x.exclusive)) {
        const group = scopeMods.filter((m) => m.featureTags.includes(t.id));
        for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) edges.push({ from: group[i].id, to: group[j].id, kind: 'overlap' });
      }
    }

    const nodeIds = new Set<string>();
    if (!restrictToEdges) scopeMods.forEach((m) => nodeIds.add(m.id));
    for (const e of edges) {
      nodeIds.add(e.from);
      nodeIds.add(e.to);
    }

    const els: ElementDefinition[] = [];
    for (const id of nodeIds) {
      const m = modById.get(id);
      if (m) {
        const color = tagById.get(m.featureTags[0])?.color ?? '#5d6672';
        els.push({ data: { id, label: m.name, color }, classes: inScope.has(id) ? '' : 'outside' });
      } else {
        const ref = refById.get(id.replace(/^mr-/, ''));
        els.push({ data: { id, label: ref?.title ?? id.replace(/^mr-/, ''), color: '#2a2e35' }, classes: 'external' });
      }
    }
    edges.forEach((e, i) => els.push({ data: { id: `e${i}`, source: e.from, target: e.to }, classes: e.kind }));
    return els;
  }, [mods, refs, packs, relations, tags, tagById, scope, loader, showOptional, showExternal, showOverlap]);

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
        { selector: 'node.outside', style: { opacity: 0.55 } },
        { selector: 'node.external', style: { 'border-width': 1.5, 'border-style': 'dashed', 'border-color': '#8a919b', color: '#9aa1ab' } },
        { selector: 'node:selected', style: { 'border-width': 3, 'border-color': '#fff' } },
        { selector: 'edge', style: { width: 1.6, 'curve-style': 'bezier', 'target-arrow-shape': 'triangle', 'arrow-scale': 0.9 } },
        { selector: 'edge.required', style: { 'line-color': '#6fbf4a', 'target-arrow-color': '#6fbf4a' } },
        { selector: 'edge.optional', style: { 'line-color': '#4a9fe0', 'target-arrow-color': '#4a9fe0', 'line-style': 'dashed', opacity: 0.7 } },
        { selector: 'edge.embedded', style: { 'line-color': '#777', 'target-arrow-color': '#777', 'line-style': 'dotted' } },
        { selector: 'edge.incompatible, edge.conflicts', style: { 'line-color': '#e5534b', 'target-arrow-shape': 'tee', 'target-arrow-color': '#e5534b', width: 2.2 } },
        { selector: 'edge.overlap', style: { 'line-color': '#d9a33b', 'line-style': 'dashed', 'target-arrow-shape': 'none', width: 2, 'curve-style': 'unbundled-bezier' } },
        { selector: '.faded', style: { opacity: 0.12 } },
      ],
      layout: (nodeCount > 600
        ? { name: 'cose', animate: false }
        : { name: 'dagre', rankDir: 'LR', nodeSep: 22, rankSep: 170, animate: false }) as cytoscape.LayoutOptions,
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

  if (!mods) return null;
  const nodeCount = elements.filter((e) => !e.data.source).length;
  const selMod = selected ? mods.find((m) => m.id === selected) : undefined;
  const selRef = selected && !selMod ? refs.find((r) => mrModId(r.id) === selected) : undefined;

  return (
    <div className="page" style={{ maxWidth: 'none' }}>
      <div className="page-head">
        <div>
          <h1>Grafo de dependências</h1>
          <div className="legend">
            <span className="req">exige</span>
            <span className="opt">opcional</span>
            <span className="inc">incompatível / conflito</span>
            <span className="emb">embutido</span>
            <span style={{ color: '#d9a33b' }}>┅ mesma feature exclusiva</span>
          </div>
        </div>
        <div className="row">
          <select value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="catalog">Catálogo (só mods com relações)</option>
            {packs.length > 0 && (
              <optgroup label="Modpacks">
                {packs.map((p) => (
                  <option key={p.id} value={`pack:${p.id}`}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="Feature">
              {tags.map((t) => (
                <option key={t.id} value={`tag:${t.id}`}>
                  {t.name}
                </option>
              ))}
            </optgroup>
          </select>
          <select value={loader} onChange={(e) => setLoader(e.target.value)}>
            <option value="">Todos loaders</option>
            {LOADERS.map((l) => (
              <option key={l} value={l}>
                {loaderLabel(l)}
              </option>
            ))}
          </select>
          <label className="check small">
            <input type="checkbox" checked={showOptional} onChange={(e) => setShowOptional(e.target.checked)} /> opcionais
          </label>
          <label className="check small">
            <input type="checkbox" checked={showExternal} onChange={(e) => setShowExternal(e.target.checked)} /> fora do catálogo
          </label>
          <label className="check small">
            <input type="checkbox" checked={showOverlap} onChange={(e) => setShowOverlap(e.target.checked)} /> sobreposição
          </label>
        </div>
      </div>
      <div className="graph-wrap">
        <div ref={container} style={{ position: 'absolute', inset: 0 }} />
        {nodeCount === 0 && (
          <div className="empty" style={{ position: 'absolute', inset: 40, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            Nada para mostrar. As dependências aparecem depois de baixar as versões dos mods (Catálogo → selecionar → “Baixar versões”).
          </div>
        )}
        {selRef && (
          <div className="card" style={{ position: 'absolute', top: 10, left: 10, maxWidth: 320 }}>
            <b>{selRef.title}</b>
            <p className="small muted">Fora do catálogo.</p>
            <div className="row">
              <a className="btn" href={`https://modrinth.com/mod/${selRef.slug}`} target="_blank" rel="noreferrer">
                Abrir ↗
              </a>
              <button onClick={() => addModrinthProjects([selRef.id])}>+ Catálogo</button>
            </div>
          </div>
        )}
      </div>
      <p className="small muted" style={{ marginTop: 6 }}>
        {nodeCount} nós · clique num mod para destacar suas relações e editar.
      </p>
      {selMod && <ModEditor modId={selMod.id} onClose={() => setSelected(null)} />}
    </div>
  );
}
