import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import type { FeatureTag, Mod } from '../lib/types';
import { dismissJob, useJobs } from '../lib/jobs';

export function TagChip({ tag, onRemove }: { tag: FeatureTag; onRemove?: () => void }) {
  return (
    <span className="chip" style={{ borderColor: tag.color + '99', color: tag.color, background: tag.color + '1a' }} title={tag.description}>
      {tag.name}
      {onRemove && (
        <button onClick={onRemove} title="Remover">
          ×
        </button>
      )}
    </span>
  );
}

export function ModIcon({ mod, size }: { mod: Pick<Mod, 'iconUrl' | 'name'>; size?: 'lg' }) {
  if (mod.iconUrl) return <img className={`mod-icon ${size ?? ''}`} src={mod.iconUrl} alt="" loading="lazy" />;
  return <div className={`mod-icon ${size ?? ''}`} />;
}

export function SourceBadge({ mod }: { mod: Mod }) {
  return (
    <>
      {mod.source === 'modrinth' && <span className="badge mr">Modrinth</span>}
      {mod.source === 'curseforge' && <span className="badge cf">CurseForge</span>}
      {mod.source === 'manual' && <span className="badge">Manual</span>}
      {mod.curseforgeSlug && mod.source === 'modrinth' && <span className="badge cf" title="Também tem link do CurseForge">CF</span>}
      {mod.needsReview && (
        <span className="badge review" title="Vinculado pelo slug do CurseForge — confira se é o mesmo mod">
          revisar
        </span>
      )}
    </>
  );
}

export function useTags() {
  const tags = useLiveQuery(() => db.tags.toArray(), []) ?? [];
  const byId = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);
  return { tags: [...tags].sort((a, b) => a.name.localeCompare(b.name)), byId };
}

export function TagPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const { tags, byId } = useTags();
  const [q, setQ] = useState('');
  const available = tags.filter((t) => !value.includes(t.id) && t.name.toLowerCase().includes(q.toLowerCase()));
  const createNew = async () => {
    const name = q.trim();
    if (!name) return;
    const id = name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!byId.has(id)) await db.tags.add({ id, name, color: randomColor(), exclusive: false });
    onChange([...value, id]);
    setQ('');
  };
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row" style={{ gap: 4 }}>
        {value.map((id) => byId.get(id) && <TagChip key={id} tag={byId.get(id)!} onRemove={() => onChange(value.filter((x) => x !== id))} />)}
        {!value.length && <span className="muted small">Nenhuma feature marcada</span>}
      </div>
      <div className="row">
        <input placeholder="Buscar ou criar feature…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (available[0] ? (onChange([...value, available[0].id]), setQ('')) : createNew())} style={{ flex: 1 }} />
        {q && !tags.some((t) => t.name.toLowerCase() === q.trim().toLowerCase()) && (
          <button className="sm" onClick={createNew}>
            + Criar “{q.trim()}”
          </button>
        )}
      </div>
      <div className="row" style={{ gap: 4 }}>
        {available.slice(0, q ? 20 : 30).map((t) => (
          <button key={t.id} className="sm ghost" style={{ color: t.color }} onClick={() => onChange([...value, t.id])} title={t.description}>
            + {t.name}
          </button>
        ))}
      </div>
    </div>
  );
}

export function randomColor() {
  const h = Math.floor(Math.random() * 360);
  return hslToHex(h, 55, 58);
}
function hslToHex(h: number, s: number, l: number) {
  l /= 100;
  const a = (s * Math.min(l, 1 - l)) / 100;
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * c).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/** Campo de busca que sugere mods do catálogo */
export function ModSearch({ onPick, exclude, placeholder }: { onPick: (mod: Mod) => void; exclude?: Set<string>; placeholder?: string }) {
  const [q, setQ] = useState('');
  const results =
    useLiveQuery(async () => {
      const s = q.trim().toLowerCase();
      if (s.length < 2) return [];
      return db.mods
        .filter((m) => !exclude?.has(m.id) && (m.name.toLowerCase().includes(s) || !!m.slug?.includes(s)))
        .limit(10)
        .toArray();
    }, [q, exclude]) ?? [];
  return (
    <div style={{ position: 'relative' }}>
      <input placeholder={placeholder ?? 'Buscar mod no catálogo…'} value={q} onChange={(e) => setQ(e.target.value)} style={{ width: '100%' }} />
      {results.length > 0 && (
        <div className="card" style={{ position: 'absolute', zIndex: 10, left: 0, right: 0, padding: 4, maxHeight: 300, overflow: 'auto' }}>
          {results.map((m) => (
            <button
              key={m.id}
              className="ghost"
              style={{ width: '100%', justifyContent: 'flex-start' }}
              onClick={() => {
                onPick(m);
                setQ('');
              }}
            >
              <ModIcon mod={m} /> {m.name} <span className="muted small">{m.loaders.join(', ')}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function JobsBar() {
  const jobs = useJobs();
  if (!jobs.length) return null;
  return (
    <div className="jobs">
      {jobs.map((j) => (
        <div className="job" key={j.id}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span className="small">{j.label}</span>
            {!j.running && (
              <button className="ghost sm" onClick={() => dismissJob(j.id)}>
                ×
              </button>
            )}
          </div>
          <div className="progress">
            <div style={{ width: `${j.total ? Math.min(100, (j.done / j.total) * 100) : 100}%` }} />
          </div>
          <div className="small muted" style={{ marginTop: 4 }}>
            {j.running ? `${j.done}/${j.total}` : j.result}
            {j.errors.length > 0 && <span style={{ color: 'var(--error)' }}> · {j.errors.length} erro(s)</span>}
          </div>
          {!j.running && j.errors.length > 0 && (
            <details className="small muted">
              <summary>Ver erros</summary>
              {j.errors.slice(0, 20).map((e, i) => (
                <div key={i}>{e}</div>
              ))}
            </details>
          )}
        </div>
      ))}
    </div>
  );
}
