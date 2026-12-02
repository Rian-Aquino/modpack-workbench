import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import type { FeatureTag, Mod } from '../lib/types';
import { ModIcon, SourceBadge, TagPicker, randomColor, useTags } from '../components/common';
import { suggestTags } from '../lib/featureKb';
import { go } from '../lib/router';
import { loaderLabel } from '../lib/packCheck';

export function FeaturesPage() {
  const [tab, setTab] = useState<'groups' | 'triage'>('groups');
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Features</h1>
          <p className="muted">
            Agrupe mods que resolvem o mesmo problema. Features marcadas como <b>exclusivas</b> geram aviso quando 2+ mods delas entram no mesmo pack.
          </p>
        </div>
      </div>
      <div className="tabs">
        <button className={tab === 'groups' ? 'on' : ''} onClick={() => setTab('groups')}>
          Grupos
        </button>
        <button className={tab === 'triage' ? 'on' : ''} onClick={() => setTab('triage')}>
          Triagem de mods sem feature
        </button>
      </div>
      {tab === 'groups' ? <Groups /> : <Triage />}
    </div>
  );
}

function Groups() {
  const { tags } = useTags();
  const mods = useLiveQuery(() => db.mods.toArray(), []) ?? [];
  const [open, setOpen] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    mods.forEach((x) => x.featureTags.forEach((t) => m.set(t, (m.get(t) ?? 0) + 1)));
    return m;
  }, [mods]);

  const create = async () => {
    const name = newName.trim();
    if (!name) return;
    const id = name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    await db.tags.put({ id, name, color: randomColor(), exclusive: false });
    setNewName('');
  };

  const autoSuggest = async () => {
    let n = 0;
    await db.mods.toCollection().modify((m) => {
      const s = suggestTags(m.slug, m.categories).filter((t) => !m.featureTags.includes(t));
      if (s.length) {
        m.featureTags = [...m.featureTags, ...s];
        n++;
      }
    });
    alert(`${n} mod(s) receberam sugestões de feature.`);
  };

  return (
    <div className="stack">
      <div className="row">
        <input placeholder="Nova feature (ex.: Animações de jogador)" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} style={{ minWidth: 280 }} />
        <button onClick={create}>Criar</button>
        <span className="grow" />
        <button onClick={autoSuggest} title="Usa uma base de mods conhecidos (C2ME, Distant Horizons, Sodium…) e as categorias do Modrinth">
          Sugerir features automaticamente
        </button>
      </div>
      <table className="list">
        <thead>
          <tr>
            <th style={{ width: 40 }}>Cor</th>
            <th>Feature</th>
            <th>Descrição</th>
            <th style={{ width: 90 }}>Exclusiva</th>
            <th style={{ width: 70 }}>Mods</th>
            <th style={{ width: 40 }} />
          </tr>
        </thead>
        <tbody>
          {tags.map((t) => (
            <TagRow key={t.id} tag={t} count={counts.get(t.id) ?? 0} open={open === t.id} onToggle={() => setOpen(open === t.id ? null : t.id)} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TagRow({ tag, count, open, onToggle }: { tag: FeatureTag; count: number; open: boolean; onToggle: () => void }) {
  const mods = useLiveQuery(async (): Promise<Mod[]> => (open ? db.mods.where('featureTags').equals(tag.id).sortBy('name') : []), [open, tag.id]) ?? [];
  const upd = (p: Partial<FeatureTag>) => db.tags.update(tag.id, p);
  return (
    <>
      <tr>
        <td>
          <input type="color" value={tag.color} onChange={(e) => upd({ color: e.target.value })} style={{ width: 30, height: 24, padding: 0, border: 'none', background: 'none' }} />
        </td>
        <td>
          <input value={tag.name} onChange={(e) => upd({ name: e.target.value })} style={{ background: 'transparent', border: 'none', color: tag.color, fontWeight: 600, width: '100%' }} />
        </td>
        <td>
          <input value={tag.description ?? ''} placeholder="—" onChange={(e) => upd({ description: e.target.value })} style={{ background: 'transparent', border: 'none', width: '100%' }} className="small" />
        </td>
        <td>
          <label className="check small">
            <input type="checkbox" checked={tag.exclusive} onChange={(e) => upd({ exclusive: e.target.checked })} />
            {tag.exclusive ? 'sim' : 'não'}
          </label>
        </td>
        <td>
          <button className="sm ghost" onClick={onToggle} disabled={!count}>
            {count} {open ? '▴' : '▾'}
          </button>
        </td>
        <td>
          <button
            className="sm ghost danger"
            title="Excluir feature"
            onClick={async () => {
              if (!confirm(`Excluir a feature "${tag.name}"? Ela será removida de ${count} mod(s).`)) return;
              await db.mods.where('featureTags').equals(tag.id).modify((m) => {
                m.featureTags = m.featureTags.filter((x) => x !== tag.id);
              });
              await db.tags.delete(tag.id);
            }}
          >
            🗑
          </button>
        </td>
      </tr>
      {open && (
        <tr>
          <td />
          <td colSpan={5}>
            <div className="stack" style={{ gap: 4, padding: '4px 0 8px' }}>
              {mods.map((m) => (
                <div key={m.id} className="row small">
                  <ModIcon mod={m} />
                  <a href={`#/catalog/${m.id}`}>{m.name}</a>
                  <SourceBadge mod={m} />
                  <span className="muted">{m.loaders.map(loaderLabel).join(', ')}</span>
                  <span className="muted ellipsis" style={{ maxWidth: 400 }}>
                    {m.notes || m.description}
                  </span>
                </div>
              ))}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function Triage() {
  const untagged = useLiveQuery(() => db.mods.filter((m) => m.featureTags.length === 0).sortBy('name'), []);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  // mantém o mod atual na tela enquanto você marca várias features
  const [curId, setCurId] = useState<string | null>(null);
  const current = useLiveQuery(() => (curId ? db.mods.get(curId) : undefined), [curId]);
  const { byId } = useTags();
  if (!untagged) return null;
  const queue = untagged.filter((m) => !skipped.has(m.id) && m.id !== curId);
  const mod = current ?? queue[0];
  if (!mod) return <div className="empty">Nenhum mod sem feature{skipped.size ? ` (${skipped.size} pulados)` : ''}. 🎉</div>;
  const next = () => {
    setSkipped(new Set(skipped).add(mod.id));
    setCurId(null);
  };
  return (
    <div className="card stack" style={{ maxWidth: 720 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="muted small">{queue.length + (current ? 1 : 0)} restantes</span>
        <button className={mod.featureTags.length ? 'primary' : ''} onClick={next}>
          {mod.featureTags.length ? 'Próximo →' : 'Pular →'}
        </button>
      </div>
      <div className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <ModIcon mod={mod} size="lg" />
        <div>
          <div className="row">
            <b style={{ fontSize: 16 }}>{mod.name}</b>
            <SourceBadge mod={mod} />
            <a href={mod.url} target="_blank" rel="noreferrer" className="small">
              abrir ↗
            </a>
            <button className="sm ghost" onClick={() => go(`catalog/${mod.id}`)}>
              editar
            </button>
          </div>
          <p className="muted">{mod.description}</p>
          <div className="row small muted">
            {mod.categories.map((c) => (
              <span key={c} className="chip plain">
                {c}
              </span>
            ))}
          </div>
        </div>
      </div>
      <TagPicker
        value={mod.featureTags}
        onChange={(featureTags) => {
          setCurId(mod.id);
          db.mods.update(mod.id, { featureTags, updatedAt: Date.now() });
        }}
      />
      {mod.notes && <p className="small muted">📝 {mod.notes}</p>}
      {byId.size === 0 && <p className="muted small">Nenhuma feature cadastrada ainda.</p>}
    </div>
  );
}
