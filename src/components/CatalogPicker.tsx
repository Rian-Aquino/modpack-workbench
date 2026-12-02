import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import type { FeatureTag, Mod, Pack } from '../lib/types';
import { ModIcon, SourceBadge, TagChip, useTags } from './common';
import { supports } from '../lib/versions';
import { loaderLabel } from '../lib/packCheck';

const PAGE = 60;

/**
 * Navegador do catálogo para adicionar mods a um pack sem precisar saber o nome:
 * lista tudo, filtra por feature/compatibilidade, e avisa se a feature já está coberta no pack.
 */
export function CatalogPicker({ pack, onAdd }: { pack: Pack; onAdd: (ids: string[]) => void }) {
  const mods = useLiveQuery(() => db.mods.toArray(), []);
  const { tags, byId: tagById } = useTags();
  const [q, setQ] = useState('');
  const [tag, setTag] = useState('');
  const [onlyCompat, setOnlyCompat] = useState(true);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(PAGE);

  const inPack = useMemo(() => new Set(pack.modIds), [pack.modIds]);
  const modById = useMemo(() => new Map((mods ?? []).map((m) => [m.id, m])), [mods]);

  // feature exclusiva -> nomes dos mods do pack que já a cobrem
  const covered = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const id of pack.modIds) {
      const m = modById.get(id);
      for (const t of m?.featureTags ?? []) {
        if (!tagById.get(t)?.exclusive) continue;
        map.set(t, [...(map.get(t) ?? []), m!.name]);
      }
    }
    return map;
  }, [pack.modIds, modById, tagById]);

  // candidatos: fora do pack, com status de compatibilidade (true / false / null = sem dados)
  const candidates = useMemo(
    () =>
      (mods ?? [])
        .filter((m) => !inPack.has(m.id))
        .map((m) => ({ m, compat: supports(m, undefined, pack.mcVersion, pack.loader) }))
        .filter((x) => !onlyCompat || x.compat !== false),
    [mods, inPack, pack.mcVersion, pack.loader, onlyCompat],
  );

  const tagCounts = useMemo(() => {
    const c = new Map<string, number>();
    candidates.forEach(({ m }) => m.featureTags.forEach((t) => c.set(t, (c.get(t) ?? 0) + 1)));
    return c;
  }, [candidates]);
  const untaggedCount = candidates.filter(({ m }) => !m.featureTags.length).length;

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const rank = (c: boolean | null) => (c === true ? 0 : c === null ? 1 : 2);
    return candidates
      .filter(({ m }) => (tag === '__none' ? !m.featureTags.length : !tag || m.featureTags.includes(tag)))
      .filter(({ m }) => !s || m.name.toLowerCase().includes(s) || !!m.slug?.includes(s) || m.notes.toLowerCase().includes(s) || !!m.description?.toLowerCase().includes(s))
      .sort((a, b) => rank(a.compat) - rank(b.compat) || a.m.name.localeCompare(b.m.name));
  }, [candidates, q, tag]);

  if (!mods) return null;

  const toggle = (id: string) => {
    const n = new Set(sel);
    n.has(id) ? n.delete(id) : n.add(id);
    setSel(n);
  };
  const addSelected = () => {
    onAdd([...sel]);
    setSel(new Set());
  };
  const visible = rows.slice(0, limit);
  const hiddenIncompat = onlyCompat ? (mods.length - inPack.size) - candidates.length : 0;

  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row">
        <input className="grow" placeholder="Filtrar por nome, notas, descrição… (opcional)" value={q} onChange={(e) => (setQ(e.target.value), setLimit(PAGE))} style={{ minWidth: 180 }} />
        <select value={tag} onChange={(e) => (setTag(e.target.value), setLimit(PAGE))}>
          <option value="">Todas as features ({candidates.length})</option>
          <option value="__none">— Sem feature — ({untaggedCount})</option>
          {tags
            .filter((t) => tagCounts.get(t.id))
            .map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({tagCounts.get(t.id)}){covered.has(t.id) ? ' · já no pack' : ''}
              </option>
            ))}
        </select>
      </div>
      <div className="row small" style={{ justifyContent: 'space-between' }}>
        <label className="check">
          <input type="checkbox" checked={onlyCompat} onChange={(e) => setOnlyCompat(e.target.checked)} />
          Só compatíveis com {pack.mcVersion} / {loaderLabel(pack.loader)}
          {hiddenIncompat > 0 && <span className="muted">({hiddenIncompat} ocultos)</span>}
        </label>
        <span className="muted">
          {rows.length} mod(s) · clique para selecionar, <b>+</b> adiciona na hora
        </span>
      </div>

      {/* sempre visível, para a lista não "pular" ao selecionar */}
      <div className="row card" style={{ padding: 8, position: 'sticky', top: 0, zIndex: 2, justifyContent: 'space-between' }}>
        <span className={sel.size ? '' : 'muted small'}>{sel.size ? <b>{sel.size} selecionado(s)</b> : 'Nenhum selecionado'}</span>
        <div className="row">
          <button className="ghost sm" disabled={!sel.size} onClick={() => setSel(new Set())}>
            Limpar
          </button>
          <button className="primary" disabled={!sel.size} onClick={addSelected}>
            Adicionar {sel.size || ''} ao pack
          </button>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="muted small">
          {mods.length === 0 ? 'O catálogo está vazio — importe ou adicione mods primeiro.' : 'Nenhum mod com esses filtros.'}
        </p>
      ) : (
        <div className="stack" style={{ gap: 0 }}>
          {visible.map(({ m, compat }) => (
            <PickerRow key={m.id} mod={m} pack={pack} tagById={tagById} compat={compat} selected={sel.has(m.id)} covered={covered} onToggle={() => toggle(m.id)} onAdd={() => onAdd([m.id])} />
          ))}
          {rows.length > limit && (
            <button className="ghost" style={{ marginTop: 6 }} onClick={() => setLimit(limit + PAGE)}>
              Mostrar mais ({rows.length - limit} restantes)
            </button>
          )}
        </div>
      )}
    </div>
  );
}

interface RowProps {
  mod: Mod;
  pack: Pack;
  tagById: Map<string, FeatureTag>;
  compat: boolean | null;
  selected: boolean;
  covered: Map<string, string[]>;
  onToggle: () => void;
  onAdd: () => void;
}

function PickerRow({ mod, pack, tagById, compat, selected, covered, onToggle, onAdd }: RowProps) {
    const overlaps = mod.featureTags.filter((t) => covered.has(t));
    return (
      <div
        className="row"
        onClick={onToggle}
        style={{ flexWrap: 'nowrap', alignItems: 'flex-start', padding: '7px 6px', borderBottom: '1px solid var(--line)', cursor: 'pointer', background: selected ? '#1f2a1a' : undefined, borderRadius: 4 }}
      >
        <input type="checkbox" checked={selected} readOnly style={{ marginTop: 7 }} />
        <ModIcon mod={mod} />
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="row" style={{ gap: 6 }}>
            <span className="mod-name">{mod.name}</span>
            <SourceBadge mod={mod} />
            {compat === true && (
              <span className="small" style={{ color: 'var(--accent)' }} title="Tem versão para o MC/loader do pack">
                ✓ compatível
              </span>
            )}
            {compat === false && (
              <span className="small" style={{ color: 'var(--error)' }}>
                ✖ sem versão p/ {pack.mcVersion} {loaderLabel(pack.loader)}
              </span>
            )}
            {compat === null && (
              <span className="small muted" title="Mod do CurseForge/manual sem dados de versão">
                ? sem dados
              </span>
            )}
          </div>
          <div className="row" style={{ gap: 3, marginTop: 2 }}>
            {mod.featureTags.map((t) => tagById.get(t) && <TagChip key={t} tag={tagById.get(t)!} />)}
          </div>
          {(mod.notes || mod.description) && <div className="small muted ellipsis">{mod.notes ? `📝 ${mod.notes}` : mod.description}</div>}
          {overlaps.length > 0 && (
            <div className="small" style={{ color: 'var(--warn)' }}>
              ! O pack já tem {overlaps.map((t) => `${covered.get(t)!.join(', ')} (${tagById.get(t)?.name})`).join('; ')}
            </div>
          )}
        </div>
        <button
          className="sm"
          title="Adicionar ao pack"
          onClick={(e) => {
            e.stopPropagation();
            onAdd();
          }}
        >
          +
        </button>
      </div>
    );
  }
