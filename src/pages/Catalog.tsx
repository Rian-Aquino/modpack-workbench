import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, deleteMods } from '../lib/db';
import { LOADERS, type Mod } from '../lib/types';
import { ModIcon, SourceBadge, TagChip, useTags } from '../components/common';
import { ModEditor } from '../components/ModEditor';
import { go } from '../lib/router';
import { loaderLabel } from '../lib/packCheck';
import { syncVersions, refreshProjects } from '../lib/importer';
import { sortMcDesc, isRelease, loaderMatches } from '../lib/versions';

const PAGE = 100;

export function CatalogPage({ openId }: { openId?: string }) {
  const mods = useLiveQuery(() => db.mods.toArray(), []);
  const packs = useLiveQuery(() => db.packs.toArray(), []) ?? [];
  const { tags, byId } = useTags();
  const [q, setQ] = useState('');
  const [loader, setLoader] = useState('');
  const [mc, setMc] = useState('');
  const [tag, setTag] = useState('');
  const [source, setSource] = useState('');
  const [extra, setExtra] = useState('');
  const [sort, setSort] = useState<'name' | 'recent'>('name');
  const [page, setPage] = useState(0);
  const [sel, setSel] = useState<Set<string>>(new Set());

  const mcOptions = useMemo(() => {
    const s = new Set<string>();
    mods?.forEach((m) => m.gameVersions.forEach((v) => isRelease(v) && s.add(v)));
    return sortMcDesc([...s]);
  }, [mods]);

  const filtered = useMemo(() => {
    if (!mods) return [];
    const s = q.trim().toLowerCase();
    const out = mods.filter((m) => {
      if (s && !(m.name.toLowerCase().includes(s) || m.slug?.includes(s) || m.notes.toLowerCase().includes(s) || m.description?.toLowerCase().includes(s))) return false;
      if (loader && !loaderMatches(m.loaders, loader)) return false;
      if (mc && !m.gameVersions.includes(mc)) return false;
      if (tag === '__none' ? m.featureTags.length > 0 : tag && !m.featureTags.includes(tag)) return false;
      if (source && m.source !== source) return false;
      if (extra === 'review' && !m.needsReview) return false;
      if (extra === 'unsynced' && (m.source !== 'modrinth' || m.versionsSyncedAt)) return false;
      if (extra === 'notes' && !m.notes) return false;
      return true;
    });
    out.sort(sort === 'name' ? (a, b) => a.name.localeCompare(b.name) : (a, b) => b.createdAt - a.createdAt);
    return out;
  }, [mods, q, loader, mc, tag, source, extra, sort]);

  const pageItems = filtered.slice(page * PAGE, (page + 1) * PAGE);
  const pages = Math.ceil(filtered.length / PAGE);
  const selIds = [...sel];
  const toggle = (id: string) => {
    const n = new Set(sel);
    n.has(id) ? n.delete(id) : n.add(id);
    setSel(n);
  };
  const reset = () => setPage(0);

  const bulkTag = async (tagId: string, add: boolean) => {
    await db.mods.where('id').anyOf(selIds).modify((m: Mod) => {
      m.featureTags = add ? [...new Set([...m.featureTags, tagId])] : m.featureTags.filter((t) => t !== tagId);
      m.updatedAt = Date.now();
    });
  };

  if (!mods) return null;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Catálogo</h1>
          <p className="muted">
            {mods.length} mods · {mods.filter((m) => !m.featureTags.length).length} sem feature · {mods.filter((m) => m.needsReview).length} para revisar
          </p>
        </div>
        <div className="row">
          <button onClick={() => go('add')}>+ Adicionar mod</button>
          <button onClick={() => go('import')}>Importar favoritos</button>
        </div>
      </div>

      {mods.length === 0 ? (
        <div className="empty">
          <p>Seu catálogo está vazio.</p>
          <div className="row" style={{ justifyContent: 'center' }}>
            <button className="primary" onClick={() => go('import')}>
              Importar favoritos do navegador
            </button>
            <button onClick={() => go('add')}>Buscar no Modrinth</button>
          </div>
        </div>
      ) : (
        <>
          <div className="row" style={{ marginBottom: 10 }}>
            <input placeholder="Buscar por nome, slug, notas…" value={q} onChange={(e) => (setQ(e.target.value), reset())} style={{ minWidth: 260 }} />
            <select value={loader} onChange={(e) => (setLoader(e.target.value), reset())}>
              <option value="">Todos loaders</option>
              {LOADERS.map((l) => (
                <option key={l} value={l}>
                  {loaderLabel(l)}
                </option>
              ))}
            </select>
            <select value={mc} onChange={(e) => (setMc(e.target.value), reset())}>
              <option value="">Todas versões</option>
              {mcOptions.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            <select value={tag} onChange={(e) => (setTag(e.target.value), reset())}>
              <option value="">Todas features</option>
              <option value="__none">— Sem feature —</option>
              {tags.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <select value={source} onChange={(e) => (setSource(e.target.value), reset())}>
              <option value="">Todas fontes</option>
              <option value="modrinth">Modrinth</option>
              <option value="curseforge">CurseForge</option>
              <option value="manual">Manual</option>
            </select>
            <select value={extra} onChange={(e) => (setExtra(e.target.value), reset())}>
              <option value="">—</option>
              <option value="review">Para revisar</option>
              <option value="unsynced">Sem versões baixadas</option>
              <option value="notes">Com notas</option>
            </select>
            <select value={sort} onChange={(e) => setSort(e.target.value as 'name' | 'recent')}>
              <option value="name">A–Z</option>
              <option value="recent">Mais recentes</option>
            </select>
          </div>

          {sel.size > 0 && (
            <div className="card row" style={{ marginBottom: 10, padding: 8 }}>
              <b>{sel.size} selecionado(s)</b>
              <select value="" onChange={(e) => e.target.value && bulkTag(e.target.value, true)}>
                <option value="">+ Feature…</option>
                {tags.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <select value="" onChange={(e) => e.target.value && bulkTag(e.target.value, false)}>
                <option value="">− Feature…</option>
                {tags.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              {packs.length > 0 && (
                <select
                  value=""
                  onChange={async (e) => {
                    const p = packs.find((x) => x.id === e.target.value);
                    if (p) await db.packs.update(p.id, { modIds: [...new Set([...p.modIds, ...selIds])], updatedAt: Date.now() });
                  }}
                >
                  <option value="">+ Pack…</option>
                  {packs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
              <button onClick={() => syncVersions(selIds)}>Baixar versões</button>
              <button onClick={() => refreshProjects(selIds)}>Atualizar do Modrinth</button>
              <button onClick={() => db.mods.where('id').anyOf(selIds).modify({ needsReview: false })}>Marcar revisados</button>
              <button
                className="danger"
                onClick={async () => {
                  if (confirm(`Remover ${sel.size} mod(s) do catálogo?`)) {
                    await deleteMods(selIds);
                    setSel(new Set());
                  }
                }}
              >
                Remover
              </button>
              <button className="ghost" onClick={() => setSel(new Set())}>
                Limpar seleção
              </button>
            </div>
          )}

          <table className="list">
            <thead>
              <tr>
                <th style={{ width: 30 }}>
                  <input type="checkbox" checked={pageItems.length > 0 && pageItems.every((m) => sel.has(m.id))} onChange={(e) => setSel(e.target.checked ? new Set([...sel, ...pageItems.map((m) => m.id)]) : new Set([...sel].filter((id) => !pageItems.some((m) => m.id === id))))} />
                </th>
                <th>Mod</th>
                <th>Features</th>
                <th>Loaders</th>
                <th>MC (mais nova)</th>
                <th>Notas</th>
              </tr>
            </thead>
            <tbody>
              {pageItems.map((m) => {
                const releases = sortMcDesc(m.gameVersions.filter(isRelease));
                return (
                  <tr key={m.id} className={sel.has(m.id) ? 'sel' : ''} onClick={() => go(`catalog/${m.id}`)} style={{ cursor: 'pointer' }}>
                    <td onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" checked={sel.has(m.id)} onChange={() => toggle(m.id)} />
                    </td>
                    <td>
                      <div className="mod-cell">
                        <ModIcon mod={m} />
                        <div style={{ minWidth: 0 }}>
                          <div className="row" style={{ gap: 6 }}>
                            <span className="mod-name">{m.name}</span>
                            <SourceBadge mod={m} />
                          </div>
                          <div className="muted small ellipsis">{m.description}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="row" style={{ gap: 3 }}>
                        {m.featureTags.map((t) => byId.get(t) && <TagChip key={t} tag={byId.get(t)!} />)}
                      </div>
                    </td>
                    <td className="small">{m.loaders.map(loaderLabel).join(', ')}</td>
                    <td className="small">{releases[0] ?? '—'}</td>
                    <td className="small muted ellipsis" style={{ maxWidth: 200 }}>
                      {m.notes}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {pages > 1 && (
            <div className="row" style={{ justifyContent: 'center', marginTop: 12 }}>
              <button disabled={page === 0} onClick={() => setPage(page - 1)}>
                ‹
              </button>
              <span className="muted">
                Página {page + 1} de {pages} · {filtered.length} mods
              </span>
              <button disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
                ›
              </button>
            </div>
          )}
        </>
      )}
      {openId && <ModEditor modId={openId} onClose={() => go('catalog')} />}
    </div>
  );
}
