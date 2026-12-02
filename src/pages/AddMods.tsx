import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, mrModId } from '../lib/db';
import { modrinth, type MrSearchHit } from '../lib/modrinth';
import { addManualMod, addModrinthProjects, importLinks } from '../lib/importer';
import { classify } from '../lib/bookmarks';
import { LOADERS } from '../lib/types';
import { loaderLabel } from '../lib/packCheck';
import { go } from '../lib/router';

export function AddModsPage() {
  const [q, setQ] = useState('');
  const [loader, setLoader] = useState('');
  const [mc, setMc] = useState('');
  const [hits, setHits] = useState<MrSearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const catalogIds = useLiveQuery(async () => new Set((await db.mods.toCollection().primaryKeys()).map(String)), []) ?? new Set<string>();

  useEffect(() => {
    const t = setTimeout(async () => {
      setLoading(true);
      setErr('');
      try {
        const r = await modrinth.search(q, { loader: loader || undefined, mcVersion: mc || undefined });
        setHits(r.hits);
      } catch (e) {
        setErr(String(e));
      }
      setLoading(false);
    }, 300);
    return () => clearTimeout(t);
  }, [q, loader, mc]);

  const add = async (h: MrSearchHit) => {
    setBusy((b) => new Set(b).add(h.project_id));
    try {
      await addModrinthProjects([h.project_id]);
    } catch (e) {
      alert(String(e));
    }
    setBusy((b) => {
      const n = new Set(b);
      n.delete(h.project_id);
      return n;
    });
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Adicionar mods</h1>
          <p className="muted">Busque no Modrinth, cole um link, ou crie uma entrada manual.</p>
        </div>
      </div>

      <div className="grid2" style={{ gridTemplateColumns: '2fr 1fr', alignItems: 'start' }}>
        <div className="card">
          <h2>Buscar no Modrinth</h2>
          <div className="row" style={{ marginBottom: 10 }}>
            <input className="grow" placeholder="Nome do mod…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
            <select value={loader} onChange={(e) => setLoader(e.target.value)}>
              <option value="">Qualquer loader</option>
              {LOADERS.map((l) => (
                <option key={l} value={l}>
                  {loaderLabel(l)}
                </option>
              ))}
            </select>
            <input placeholder="Versão MC" value={mc} onChange={(e) => setMc(e.target.value.trim())} style={{ width: 100 }} />
          </div>
          {err && <p style={{ color: 'var(--error)' }}>{err}</p>}
          {loading && <p className="muted small">Buscando…</p>}
          <div className="stack" style={{ gap: 6 }}>
            {hits.map((h) => {
              const inCat = catalogIds.has(mrModId(h.project_id));
              return (
                <div key={h.project_id} className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap', borderBottom: '1px solid var(--line)', paddingBottom: 6 }}>
                  {h.icon_url ? <img className="mod-icon" src={h.icon_url} alt="" /> : <div className="mod-icon" />}
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div>
                      <a href={`https://modrinth.com/mod/${h.slug}`} target="_blank" rel="noreferrer" className="mod-name" style={{ color: 'var(--text)' }}>
                        {h.title}
                      </a>{' '}
                      <span className="muted small">
                        por {h.author} · {h.downloads.toLocaleString('pt-BR')} downloads
                      </span>
                    </div>
                    <div className="muted small">{h.description}</div>
                    <div className="small muted">{h.categories.join(' · ')}</div>
                  </div>
                  {inCat ? (
                    <button className="sm" onClick={() => go(`catalog/${mrModId(h.project_id)}`)}>
                      No catálogo ✓
                    </button>
                  ) : (
                    <button className="sm primary" disabled={busy.has(h.project_id)} onClick={() => add(h)}>
                      {busy.has(h.project_id) ? '…' : '+ Adicionar'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="stack">
          <PasteLink />
          <ManualForm />
        </div>
      </div>
    </div>
  );
}

function PasteLink() {
  const [url, setUrl] = useState('');
  const [msg, setMsg] = useState('');
  const submit = async () => {
    const l = classify(url.trim());
    if (l.kind === 'other') return setMsg('Link não reconhecido. Use um link do Modrinth ou CurseForge — ou crie uma entrada manual.');
    setMsg('Importando…');
    const r = await importLinks([l], { matchCurseforgeOnModrinth: true, syncVersions: true });
    setMsg(r.added ? 'Adicionado!' : r.updated ? 'Já estava no catálogo (atualizado).' : 'Não encontrado no Modrinth.');
    if (r.addedIds[0]) go(`catalog/${r.addedIds[0]}`);
    setUrl('');
  };
  return (
    <div className="card">
      <h2>Colar link</h2>
      <div className="row">
        <input className="grow" placeholder="https://modrinth.com/mod/…" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
        <button onClick={submit}>Adicionar</button>
      </div>
      {msg && <p className="small muted" style={{ marginTop: 6 }}>{msg}</p>}
    </div>
  );
}

function ManualForm() {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [loaders, setLoaders] = useState<string[]>([]);
  const [versions, setVersions] = useState('');
  const submit = async () => {
    if (!name.trim()) return;
    const id = await addManualMod({ name: name.trim(), url: url.trim(), loaders, gameVersions: versions.split(/[,\s]+/).filter(Boolean) });
    setName('');
    setUrl('');
    setVersions('');
    go(`catalog/${id}`);
  };
  return (
    <div className="card stack">
      <h2>Entrada manual</h2>
      <p className="muted small">Para mods fora do Modrinth (CurseForge, GitHub, fóruns…).</p>
      <label className="field">
        Nome
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        Link
        <input value={url} onChange={(e) => setUrl(e.target.value)} />
      </label>
      <div className="row">
        {LOADERS.map((l) => (
          <label key={l} className="check small">
            <input type="checkbox" checked={loaders.includes(l)} onChange={(e) => setLoaders(e.target.checked ? [...loaders, l] : loaders.filter((x) => x !== l))} />
            {loaderLabel(l)}
          </label>
        ))}
      </div>
      <label className="field">
        Versões do MC
        <input placeholder="1.20.1, 1.21.1" value={versions} onChange={(e) => setVersions(e.target.value)} />
      </label>
      <button className="primary" onClick={submit} disabled={!name.trim()}>
        Criar
      </button>
    </div>
  );
}
