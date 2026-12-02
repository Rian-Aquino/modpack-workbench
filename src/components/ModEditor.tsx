import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, deleteMods, mrModId, uid } from '../lib/db';
import type { Mod, RelationType } from '../lib/types';
import { LOADERS } from '../lib/types';
import { ModIcon, ModSearch, SourceBadge, TagChip, TagPicker, useTags } from './common';
import { addModrinthProjects, refreshProjects, syncVersions } from '../lib/importer';
import { loaderLabel } from '../lib/packCheck';
import { sortMcDesc } from '../lib/versions';
import { go } from '../lib/router';

const DEP_LABEL = { required: 'exige', optional: 'opcional', incompatible: 'incompatível', embedded: 'embutido' } as const;
const REL_LABEL: Record<RelationType, string> = { requires: 'exige', optional: 'integra com (opcional)', conflicts: 'conflita com' };

export function ModEditor({ modId, onClose }: { modId: string; onClose: () => void }) {
  const mod = useLiveQuery(() => db.mods.get(modId), [modId]);
  const { byId: tagById } = useTags();
  const relations = useLiveQuery(() => db.relations.where('fromModId').equals(modId).or('toModId').equals(modId).toArray(), [modId]) ?? [];
  const packs = useLiveQuery(() => db.packs.toArray(), []) ?? [];
  const depInfo = useLiveQuery(async () => {
    if (!mod?.depSummary) return [];
    return Promise.all(
      mod.depSummary.map(async (d) => {
        const local = await db.mods.get(mrModId(d.projectId));
        const ref = local ? undefined : await db.refs.get(d.projectId);
        return { ...d, local, name: local?.name ?? ref?.title ?? d.projectId };
      }),
    );
  }, [mod?.depSummary]);
  const dependents = useLiveQuery(async () => {
    if (!mod?.modrinthId) return [];
    const pid = mod.modrinthId;
    return db.mods.filter((m) => !!m.depSummary?.some((d) => d.projectId === pid && d.type === 'required')).toArray();
  }, [mod?.modrinthId]);
  const siblings = useLiveQuery(async () => {
    if (!mod?.featureTags.length) return [];
    return db.mods.where('featureTags').anyOf(mod.featureTags).filter((m) => m.id !== modId).limit(40).toArray();
  }, [mod?.featureTags.join(',')]);
  const relMods = useLiveQuery(async () => {
    const ids = relations.map((r) => (r.fromModId === modId ? r.toModId : r.fromModId));
    return new Map((await db.mods.bulkGet(ids)).filter(Boolean).map((m) => [m!.id, m!]));
  }, [relations]);

  const [relType, setRelType] = useState<RelationType>('conflicts');
  const [notes, setNotes] = useState('');
  useEffect(() => setNotes(mod?.notes ?? ''), [mod?.id]);

  if (!mod) return null;
  const update = (patch: Partial<Mod>) => db.mods.update(mod.id, { ...patch, updatedAt: Date.now() });
  const manualCompat = mod.source !== 'modrinth';

  return (
    <div className="drawer">
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
        <div className="row">
          <ModIcon mod={mod} size="lg" />
          <div>
            <input value={mod.name} onChange={(e) => update({ name: e.target.value })} style={{ fontWeight: 600, fontSize: 16, background: 'transparent', border: 'none', padding: 0 }} />
            <div className="row" style={{ gap: 4 }}>
              <SourceBadge mod={mod} />
            </div>
          </div>
        </div>
        <button className="ghost" onClick={onClose}>
          ✕
        </button>
      </div>

      {mod.description && <p className="muted">{mod.description}</p>}
      <div className="row small" style={{ marginBottom: 12 }}>
        <a href={mod.url} target="_blank" rel="noreferrer">
          Abrir página ↗
        </a>
        {mod.altUrls?.map((u) => (
          <a key={u} href={u} target="_blank" rel="noreferrer">
            {new URL(u).hostname} ↗
          </a>
        ))}
        {mod.bookmarkFolder && <span className="muted">📁 {mod.bookmarkFolder}</span>}
      </div>

      {mod.needsReview && (
        <div className="warn warn" style={{ marginBottom: 12 }}>
          <span className="icon">!</span>
          <div className="grow small">
            Este mod foi vinculado ao Modrinth pelo slug do link do CurseForge (<span className="kbd">{mod.curseforgeSlug}</span>). Confira se é o mesmo mod.
            <div className="row" style={{ marginTop: 6 }}>
              <button className="sm" onClick={() => update({ needsReview: false })}>
                É o mesmo, ok
              </button>
              <button
                className="sm danger"
                onClick={async () => {
                  const now = Date.now();
                  const cfUrl = mod.altUrls?.find((u) => u.includes('curseforge')) ?? `https://www.curseforge.com/minecraft/mc-mods/${mod.curseforgeSlug}`;
                  await db.mods.put({ id: `cf-${mod.curseforgeSlug}`, name: mod.curseforgeSlug!, slug: mod.curseforgeSlug, source: 'curseforge', curseforgeSlug: mod.curseforgeSlug, url: cfUrl, categories: [], loaders: [], gameVersions: [], featureTags: mod.featureTags, notes: mod.notes, bookmarkFolder: mod.bookmarkFolder, createdAt: now, updatedAt: now });
                  await deleteMods([mod.id]);
                  onClose();
                }}
              >
                Não é — manter só o link do CurseForge
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="stack">
        <section>
          <h3>Features</h3>
          <TagPicker value={mod.featureTags} onChange={(featureTags) => update({ featureTags })} />
        </section>

        <section>
          <h3>Notas</h3>
          <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== mod.notes && update({ notes })} placeholder="Ex.: usar só com Tectonic; melhor que X para servidores…" />
        </section>

        <section>
          <h3>Compatibilidade</h3>
          {manualCompat ? (
            <div className="stack" style={{ gap: 6 }}>
              <div className="row">
                {LOADERS.map((l) => (
                  <label key={l} className="check">
                    <input type="checkbox" checked={mod.loaders.includes(l)} onChange={(e) => update({ loaders: e.target.checked ? [...mod.loaders, l] : mod.loaders.filter((x) => x !== l) })} />
                    {loaderLabel(l)}
                  </label>
                ))}
              </div>
              <input placeholder="Versões do MC, separadas por vírgula (ex.: 1.20.1, 1.21.1)" defaultValue={mod.gameVersions.join(', ')} onBlur={(e) => update({ gameVersions: e.target.value.split(/[,\s]+/).filter(Boolean) })} />
            </div>
          ) : (
            <div className="small">
              <div>
                <b>Loaders:</b> {mod.loaders.map(loaderLabel).join(', ') || '—'}
              </div>
              <div>
                <b>MC:</b> {sortMcDesc(mod.gameVersions).filter((v) => /^\d+(\.\d+)+$/.test(v)).slice(0, 14).join(', ')}
                {mod.gameVersions.length > 14 && ' …'}
              </div>
              <div className="muted">
                Cliente: {mod.clientSide ?? '?'} · Servidor: {mod.serverSide ?? '?'}
              </div>
            </div>
          )}
        </section>

        {mod.source === 'modrinth' && (
          <section>
            <h3>Dependências (Modrinth)</h3>
            {!mod.versionsSyncedAt ? (
              <button className="sm" onClick={() => syncVersions([mod.id])}>
                Baixar versões e dependências
              </button>
            ) : !depInfo?.length ? (
              <span className="muted small">Nenhuma dependência declarada.</span>
            ) : (
              <div className="stack" style={{ gap: 4 }}>
                {depInfo.map((d) => (
                  <div key={d.projectId} className="row small">
                    <span className="badge" style={{ color: d.type === 'required' ? 'var(--accent)' : d.type === 'incompatible' ? 'var(--error)' : undefined }}>
                      {DEP_LABEL[d.type]}
                    </span>
                    {d.local ? (
                      <a href="#" onClick={(e) => (e.preventDefault(), go(`catalog/${d.local!.id}`))}>
                        {d.name}
                      </a>
                    ) : (
                      <>
                        <span>{d.name}</span>
                        <button className="sm ghost" onClick={() => addModrinthProjects([d.projectId])}>
                          + catálogo
                        </button>
                      </>
                    )}
                    <span className="muted">{d.loaders.map(loaderLabel).join(', ')}</span>
                  </div>
                ))}
              </div>
            )}
            {!!dependents?.length && (
              <p className="small muted" style={{ marginTop: 6 }}>
                Exigido por: {dependents.map((m) => m.name).join(', ')}
              </p>
            )}
          </section>
        )}

        <section>
          <h3>Relações manuais</h3>
          <div className="stack" style={{ gap: 4 }}>
            {relations.map((r) => {
              const outgoing = r.fromModId === modId;
              const other = relMods?.get(outgoing ? r.toModId : r.fromModId);
              return (
                <div key={r.id} className="row small">
                  {outgoing ? (
                    <>
                      <span className="badge">{REL_LABEL[r.type]}</span> {other?.name ?? '?'}
                    </>
                  ) : (
                    <>
                      {other?.name ?? '?'} <span className="badge">{REL_LABEL[r.type]}</span> este
                    </>
                  )}
                  <button className="sm ghost" onClick={() => db.relations.delete(r.id)}>
                    ×
                  </button>
                </div>
              );
            })}
            <div className="row">
              <select value={relType} onChange={(e) => setRelType(e.target.value as RelationType)}>
                {Object.entries(REL_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <div className="grow">
                <ModSearch exclude={new Set([modId])} onPick={(m) => db.relations.add({ id: uid(), fromModId: modId, toModId: m.id, type: relType })} />
              </div>
            </div>
          </div>
        </section>

        {!!siblings?.length && (
          <section>
            <h3>Outros mods com as mesmas features</h3>
            <div className="stack" style={{ gap: 4 }}>
              {siblings.map((s) => (
                <div key={s.id} className="row small">
                  <a href="#" onClick={(e) => (e.preventDefault(), go(`catalog/${s.id}`))}>
                    {s.name}
                  </a>
                  {s.featureTags
                    .filter((t) => mod.featureTags.includes(t))
                    .map((t) => tagById.get(t) && <TagChip key={t} tag={tagById.get(t)!} />)}
                </div>
              ))}
            </div>
          </section>
        )}

        <section>
          <h3>Ações</h3>
          <div className="row">
            {packs.length > 0 && (
              <select
                value=""
                onChange={async (e) => {
                  const p = packs.find((x) => x.id === e.target.value);
                  if (p && !p.modIds.includes(mod.id)) await db.packs.update(p.id, { modIds: [...p.modIds, mod.id], updatedAt: Date.now() });
                }}
              >
                <option value="">+ Adicionar a um pack…</option>
                {packs.map((p) => (
                  <option key={p.id} value={p.id} disabled={p.modIds.includes(mod.id)}>
                    {p.name} ({p.mcVersion} {loaderLabel(p.loader)})
                  </option>
                ))}
              </select>
            )}
            {mod.source === 'modrinth' && <button onClick={() => refreshProjects([mod.id])}>Atualizar do Modrinth</button>}
            <button
              className="danger"
              onClick={async () => {
                if (confirm(`Remover "${mod.name}" do catálogo?`)) {
                  await deleteMods([mod.id]);
                  onClose();
                }
              }}
            >
              Remover
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
