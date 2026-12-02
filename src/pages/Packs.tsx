import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, mrModId, uid } from '../lib/db';
import { LOADERS, type Loader, type Mod, type ModVersion, type Pack } from '../lib/types';
import { ModIcon, SourceBadge, TagChip, useTags } from '../components/common';
import { CatalogPicker } from '../components/CatalogPicker';
import { ModEditor } from '../components/ModEditor';
import { checkPack, loaderLabel, type PackWarning } from '../lib/packCheck';
import { compatibilityTable, loaderMatches, pickVersion, sortMcDesc } from '../lib/versions';
import { addModrinthProjects, syncVersions } from '../lib/importer';
import { exportCsv, exportMarkdown, exportMrpack } from '../lib/export';
import { modrinth } from '../lib/modrinth';
import { go } from '../lib/router';

let gameVersionCache: string[] | null = null;
function useGameVersions() {
  const [list, setList] = useState<string[]>(gameVersionCache ?? []);
  useEffect(() => {
    if (gameVersionCache) return;
    modrinth
      .gameVersions()
      .then((vs) => {
        gameVersionCache = sortMcDesc(vs.filter((v) => v.version_type === 'release').map((v) => v.version));
        setList(gameVersionCache);
      })
      .catch(() => {});
  }, []);
  return list;
}

export function PacksPage() {
  const packs = useLiveQuery(() => db.packs.orderBy('updatedAt').reverse().toArray(), []);
  const versions = useGameVersions();
  const [name, setName] = useState('');
  const [mc, setMc] = useState('1.21.1');
  const [loader, setLoader] = useState<Loader>('neoforge');

  const create = async () => {
    const now = Date.now();
    const id = uid();
    await db.packs.add({ id, name: name.trim() || 'Novo modpack', mcVersion: mc, loader, modIds: [], pinned: {}, ignoredWarnings: [], notes: '', createdAt: now, updatedAt: now });
    go(`packs/${id}`);
  };

  if (!packs) return null;
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Modpacks</h1>
          <p className="muted">Monte packs a partir do catálogo, com checagem de features duplicadas, dependências e versões.</p>
        </div>
      </div>
      <div className="card row" style={{ marginBottom: 16 }}>
        <input placeholder="Nome do pack" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} />
        <McSelect value={mc} onChange={setMc} options={versions} />
        <select value={loader} onChange={(e) => setLoader(e.target.value as Loader)}>
          {LOADERS.map((l) => (
            <option key={l} value={l}>
              {loaderLabel(l)}
            </option>
          ))}
        </select>
        <button className="primary" onClick={create}>
          Criar pack
        </button>
      </div>
      {packs.length === 0 ? (
        <div className="empty">Nenhum modpack ainda.</div>
      ) : (
        <table className="list">
          <thead>
            <tr>
              <th>Nome</th>
              <th>Minecraft</th>
              <th>Loader</th>
              <th>Mods</th>
              <th>Atualizado</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {packs.map((p) => (
              <tr key={p.id} onClick={() => go(`packs/${p.id}`)} style={{ cursor: 'pointer' }}>
                <td className="mod-name">{p.name}</td>
                <td>{p.mcVersion}</td>
                <td>{loaderLabel(p.loader)}</td>
                <td>{p.modIds.length}</td>
                <td className="muted small">{new Date(p.updatedAt).toLocaleString('pt-BR')}</td>
                <td onClick={(e) => e.stopPropagation()}>
                  <button
                    className="sm ghost"
                    title="Duplicar"
                    onClick={async () => {
                      const now = Date.now();
                      await db.packs.add({ ...p, id: uid(), name: p.name + ' (cópia)', createdAt: now, updatedAt: now });
                    }}
                  >
                    ⧉
                  </button>
                  <button className="sm ghost danger" title="Excluir" onClick={() => confirm(`Excluir o pack "${p.name}"? (os mods continuam no catálogo)`) && db.packs.delete(p.id)}>
                    🗑
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function McSelect({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: string[] }) {
  const list = options.includes(value) || !value ? options : [value, ...options];
  if (!list.length) return <input value={value} onChange={(e) => onChange(e.target.value)} style={{ width: 90 }} />;
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {list.map((v) => (
        <option key={v}>{v}</option>
      ))}
    </select>
  );
}

const ICON: Record<string, string> = { error: '✖', warn: '!', info: 'i' };

export function PackBuilderPage({ packId }: { packId: string }) {
  const pack = useLiveQuery(() => db.packs.get(packId), [packId]);
  const modIdsKey = pack?.modIds.join(',') ?? '';
  const modsArr = useLiveQuery(async () => (pack ? (await db.mods.bulkGet(pack.modIds)).filter((m): m is Mod => !!m) : []), [modIdsKey, pack?.updatedAt]);
  const versionsArr = useLiveQuery(async () => (pack ? db.versions.where('modId').anyOf(pack.modIds).toArray() : []), [modIdsKey, modsArr?.map((m) => m.versionsSyncedAt).join(',')]);
  const relations = useLiveQuery(() => db.relations.toArray(), []) ?? [];
  const refsArr = useLiveQuery(() => db.refs.toArray(), []) ?? [];
  const { tags, byId: tagById } = useTags();
  const gameVersions = useGameVersions();
  const [showIgnored, setShowIgnored] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [exportMsg, setExportMsg] = useState('');
  const [tab, setTab] = useState<'pack' | 'add' | null>(null);
  // decide a aba inicial uma vez (pack vazio → "Adicionar"), e não muda sozinha depois
  useEffect(() => {
    if (pack && tab === null) setTab(pack.modIds.length ? 'pack' : 'add');
  }, [pack, tab]);

  const mods = useMemo(() => new Map((modsArr ?? []).map((m) => [m.id, m])), [modsArr]);
  const versionsByMod = useMemo(() => {
    const m = new Map<string, ModVersion[]>();
    for (const v of versionsArr ?? []) {
      if (!m.has(v.modId)) m.set(v.modId, []);
      m.get(v.modId)!.push(v);
    }
    return m;
  }, [versionsArr]);
  const refs = useMemo(() => new Map(refsArr.map((r) => [r.id, r])), [refsArr]);

  const result = useMemo(() => (pack ? checkPack({ pack, mods, versionsByMod, tags, relations, refs }) : null), [pack, mods, versionsByMod, tags, relations, refs]);
  const compat = useMemo(() => (pack ? compatibilityTable([...mods.values()], versionsByMod, pack.loader).slice(0, 8) : []), [mods, versionsByMod, pack?.loader]);

  if (!pack || !result) return null;
  const update = (patch: Partial<Pack>) => db.packs.update(pack.id, { ...patch, updatedAt: Date.now() });
  const addMod = (id: string) => addMods([id]);
  /** Adiciona ao pack e já baixa versões/dependências dos mods do Modrinth que ainda não têm. */
  const addMods = async (ids: string[]) => {
    const fresh = await db.packs.get(pack.id);
    if (!fresh) return;
    const toAdd = ids.filter((id) => !fresh.modIds.includes(id));
    if (!toAdd.length) return;
    await db.packs.update(pack.id, { modIds: [...fresh.modIds, ...toAdd], updatedAt: Date.now() });
    const unsyncedNew = (await db.mods.bulkGet(toAdd)).filter((m) => m?.modrinthId && !m.versionsSyncedAt).map((m) => m!.id);
    if (unsyncedNew.length) void syncVersions(unsyncedNew);
  };
  const removeMod = (id: string) => update({ modIds: pack.modIds.filter((x) => x !== id) });

  const applyFix = async (w: PackWarning) => {
    if (!w.fix) return;
    setBusy(w.id);
    try {
      if (w.fix.modId) {
        await addMod(w.fix.modId);
        const m = await db.mods.get(w.fix.modId);
        if (m?.modrinthId && !m.versionsSyncedAt) await syncVersions([m.id]);
      } else if (w.fix.projectId) {
        await addModrinthProjects([w.fix.projectId]);
        const fresh = await db.packs.get(pack.id);
        const id = mrModId(w.fix.projectId);
        if (fresh && !fresh.modIds.includes(id)) await db.packs.update(pack.id, { modIds: [...fresh.modIds, id], updatedAt: Date.now() });
      }
    } catch (e) {
      alert(String(e));
    }
    setBusy(null);
  };

  // pack vazio abre direto na aba de adicionar
  const activeTab = tab ?? (pack.modIds.length ? 'pack' : 'add');
  const ignored = new Set(pack.ignoredWarnings);
  const visible = result.warnings.filter((w) => (showIgnored || !ignored.has(w.id)) && (showInfo || w.level !== 'info' || w.kind === 'no-data'));
  const optionalCount = result.warnings.filter((w) => w.kind === 'optional').length;
  const errors = result.warnings.filter((w) => w.level === 'error' && !ignored.has(w.id)).length;
  const warns = result.warnings.filter((w) => w.level === 'warn' && !ignored.has(w.id)).length;
  const unsynced = [...mods.values()].filter((m) => m.modrinthId && !m.versionsSyncedAt).map((m) => m.id);
  const modWarnLevel = new Map<string, string>();
  for (const w of result.warnings)
    if (!ignored.has(w.id) && w.level !== 'info') for (const id of w.modIds) if (modWarnLevel.get(id) !== 'error') modWarnLevel.set(id, w.level);

  // cobertura de features no pack
  const coverage = tags
    .map((t) => ({ tag: t, mods: pack.modIds.filter((id) => mods.get(id)?.featureTags.includes(t.id)) }))
    .filter((x) => x.mods.length > 0)
    .sort((a, b) => b.mods.length - a.mods.length);

  const sortedIds = [...pack.modIds].sort((a, b) => (mods.get(a)?.name ?? '').localeCompare(mods.get(b)?.name ?? ''));

  return (
    <div className="page">
      <div className="page-head">
        <div className="stack" style={{ gap: 6 }}>
          <a href="#/packs" className="small">
            ← Modpacks
          </a>
          <input value={pack.name} onChange={(e) => update({ name: e.target.value })} style={{ fontSize: 20, fontWeight: 700, background: 'transparent', border: 'none', padding: 0 }} />
          <div className="row">
            <span className="small muted">Minecraft</span>
            <McSelect value={pack.mcVersion} onChange={(mcVersion) => update({ mcVersion })} options={gameVersions} />
            <select value={pack.loader} onChange={(e) => update({ loader: e.target.value as Loader })}>
              {LOADERS.map((l) => (
                <option key={l} value={l}>
                  {loaderLabel(l)}
                </option>
              ))}
            </select>
            <input placeholder="versão do loader (p/ export)" value={pack.loaderVersion ?? ''} onChange={(e) => update({ loaderVersion: e.target.value })} style={{ width: 190 }} />
          </div>
        </div>
        <div className="row">
          <button onClick={() => go(`graph/pack:${pack.id}`)}>Ver no grafo</button>
          <button
            className="primary"
            onClick={async () => {
              const r = await exportMrpack(pack, mods, result.resolved);
              setExportMsg(`.mrpack exportado com ${r.exported} mods.` + (r.skipped.length ? ` Fora do arquivo (sem versão resolvida no Modrinth): ${r.skipped.join(', ')}.` : '') + (pack.loaderVersion ? '' : ' Atenção: sem versão do loader — alguns launchers exigem.'));
            }}
          >
            Exportar .mrpack
          </button>
          <button onClick={() => exportMarkdown(pack, mods, result.resolved)}>.md</button>
          <button onClick={() => exportCsv(pack, mods, result.resolved)}>.csv</button>
        </div>
      </div>
      {exportMsg && (
        <div className="warn info" style={{ marginBottom: 12 }}>
          <span className="icon">i</span>
          <span className="grow small">{exportMsg}</span>
          <button className="sm ghost" onClick={() => setExportMsg('')}>
            ×
          </button>
        </div>
      )}

      <div className="grid2" style={{ gridTemplateColumns: '3fr 2fr', alignItems: 'start' }}>
        <div className="stack">
          <div className="card">
            <div className="tabs" style={{ marginTop: -6 }}>
              <button className={activeTab === 'pack' ? 'on' : ''} onClick={() => setTab('pack')}>
                No pack ({pack.modIds.length})
              </button>
              <button className={activeTab === 'add' ? 'on' : ''} onClick={() => setTab('add')}>
                + Adicionar do catálogo
              </button>
              <span className="grow" />
              {activeTab === 'pack' && unsynced.length > 0 && (
                <button className="sm" style={{ alignSelf: 'center' }} onClick={() => syncVersions(unsynced)}>
                  Baixar versões de {unsynced.length} mod(s)
                </button>
              )}
            </div>
            {activeTab === 'add' ? (
              <CatalogPicker pack={pack} onAdd={addMods} />
            ) : (
            <>
            <table className="list">
              <tbody>
                {sortedIds.map((id) => {
                  const m = mods.get(id);
                  if (!m) return null;
                  const v = result.resolved.get(id);
                  const vs = versionsByMod.get(id) ?? [];
                  const options = vs
                    .filter((x) => x.gameVersions.includes(pack.mcVersion) && loaderMatches(x.loaders, pack.loader))
                    .sort((a, b) => b.datePublished.localeCompare(a.datePublished))
                    .filter((x, i) => i < 40 || x.id === pack.pinned[id]);
                  const lvl = modWarnLevel.get(id);
                  return (
                    <tr key={id}>
                      <td style={{ width: 18, color: lvl === 'error' ? 'var(--error)' : lvl === 'warn' ? 'var(--warn)' : 'var(--accent)' }}>{lvl === 'error' ? '✖' : lvl === 'warn' ? '!' : '✓'}</td>
                      <td>
                        <div className="mod-cell">
                          <ModIcon mod={m} />
                          <div>
                            <a href="#" onClick={(e) => (e.preventDefault(), setEditing(id))} className="mod-name" style={{ color: 'var(--text)' }}>
                              {m.name}
                            </a>{' '}
                            <SourceBadge mod={m} />
                            <div className="row" style={{ gap: 3 }}>
                              {m.featureTags.map((t) => tagById.get(t) && <TagChip key={t} tag={tagById.get(t)!} />)}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="small">
                        {options.length > 1 ? (
                          <select
                            value={pack.pinned[id] ?? ''}
                            onChange={(e) => {
                              const pinned = { ...pack.pinned };
                              if (e.target.value) pinned[id] = e.target.value;
                              else delete pinned[id];
                              update({ pinned });
                            }}
                            style={{ maxWidth: 200 }}
                          >
                            <option value="">auto: {pickVersion(vs, pack.mcVersion, pack.loader)?.versionNumber}</option>
                            {options.map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.versionNumber} ({o.versionType})
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="muted">{v?.versionNumber ?? '—'}</span>
                        )}
                      </td>
                      <td style={{ width: 30 }}>
                        <button className="sm ghost" title="Remover do pack" onClick={() => removeMod(id)}>
                          ×
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!pack.modIds.length && (
              <p className="muted small">
                Pack vazio. <a href="#" onClick={(e) => (e.preventDefault(), setTab('add'))}>Adicionar mods do catálogo →</a>
              </p>
            )}
            </>
            )}
          </div>

          <div className="card">
            <h2>Notas do pack</h2>
            <textarea rows={3} defaultValue={pack.notes} onBlur={(e) => e.target.value !== pack.notes && update({ notes: e.target.value })} />
          </div>
        </div>

        <div className="stack">
          <div className="card">
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
              <h2 style={{ margin: 0 }}>Verificação</h2>
              <div className="row small">
                <span style={{ color: errors ? 'var(--error)' : 'var(--muted)' }}>{errors} erro(s)</span>
                <span style={{ color: warns ? 'var(--warn)' : 'var(--muted)' }}>{warns} aviso(s)</span>
              </div>
            </div>
            <div className="row small" style={{ marginBottom: 8 }}>
              <label className="check">
                <input type="checkbox" checked={showInfo} onChange={(e) => setShowInfo(e.target.checked)} /> integrações opcionais ({optionalCount})
              </label>
              {pack.ignoredWarnings.length > 0 && (
                <label className="check">
                  <input type="checkbox" checked={showIgnored} onChange={(e) => setShowIgnored(e.target.checked)} /> ignorados ({result.warnings.filter((w) => ignored.has(w.id)).length})
                </label>
              )}
            </div>
            {visible.length === 0 ? (
              <p className="muted small">{pack.modIds.length ? 'Tudo certo! ✓' : 'Adicione mods para verificar.'}</p>
            ) : (
              <div className="warn-list">
                {visible.map((w) => (
                  <div key={w.id} className={`warn ${w.level}`} style={{ opacity: ignored.has(w.id) ? 0.5 : 1 }}>
                    <span className="icon">{ICON[w.level]}</span>
                    <div className="grow small">
                      <div>{w.title}</div>
                      {w.detail && <div className="muted">{w.detail}</div>}
                      <div className="row" style={{ marginTop: 4, gap: 4 }}>
                        {w.fix && (
                          <button className="sm" disabled={busy === w.id} onClick={() => applyFix(w)}>
                            {busy === w.id ? '…' : w.fix.label}
                          </button>
                        )}
                        {w.kind === 'unsynced' && (
                          <button className="sm" onClick={() => syncVersions(w.modIds)}>
                            Baixar versões
                          </button>
                        )}
                        {w.kind === 'overlap' &&
                          w.modIds.map((id) => (
                            <button key={id} className="sm ghost" onClick={() => removeMod(id)}>
                              − {mods.get(id)?.name}
                            </button>
                          ))}
                        {w.level !== 'info' && (
                          <button className="sm ghost" onClick={() => update({ ignoredWarnings: ignored.has(w.id) ? pack.ignoredWarnings.filter((x) => x !== w.id) : [...pack.ignoredWarnings, w.id] })}>
                            {ignored.has(w.id) ? 'Reativar' : 'Ignorar'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {compat.length > 0 && (
            <div className="card">
              <h2>Melhores versões do MC ({loaderLabel(pack.loader)})</h2>
              <p className="small muted">Quantos dos {pack.modIds.length} mods têm versão para cada MC.</p>
              <div className="stack" style={{ gap: 3 }}>
                {compat.map(([v, n]) => (
                  <div key={v} className="row small" style={{ flexWrap: 'nowrap' }}>
                    <button className={`sm ${v === pack.mcVersion ? 'primary' : 'ghost'}`} style={{ width: 70 }} onClick={() => update({ mcVersion: v })}>
                      {v}
                    </button>
                    <div className="progress grow" style={{ marginTop: 0, height: 8 }}>
                      <div style={{ width: `${(n / Math.max(1, pack.modIds.length)) * 100}%` }} />
                    </div>
                    <span style={{ width: 50, textAlign: 'right' }}>
                      {n}/{pack.modIds.length}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {coverage.length > 0 && (
            <div className="card">
              <h2>Features no pack</h2>
              <div className="stack" style={{ gap: 4 }}>
                {coverage.map(({ tag, mods: ids }) => (
                  <div key={tag.id} className="row small" style={{ alignItems: 'flex-start' }}>
                    <TagChip tag={tag} />
                    <span className={tag.exclusive && ids.length > 1 ? '' : 'muted'} style={{ color: tag.exclusive && ids.length > 1 ? 'var(--warn)' : undefined, flex: 1 }}>
                      {ids.map((id) => mods.get(id)?.name).join(', ')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      {editing && <ModEditor modId={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
