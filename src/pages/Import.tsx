import { useMemo, useState } from 'react';
import { parseLinks, type ParsedLink } from '../lib/bookmarks';
import { importLinks, type ImportSummary } from '../lib/importer';
import { exportBackup, importBackup } from '../lib/db';
import { download } from '../lib/export';
import { go } from '../lib/router';

const MOD_SECTIONS = new Set(['mod', 'datapack', 'project', 'mc-mods', 'data-packs']);

export function ImportPage() {
  const [links, setLinks] = useState<ParsedLink[] | null>(null);
  const [text, setText] = useState('');
  const [over, setOver] = useState(false);
  const [folderFilter, setFolderFilter] = useState<Set<string> | null>(null);
  const [matchCf, setMatchCf] = useState(true);
  const [onlyMods, setOnlyMods] = useState(true);
  const [syncVer, setSyncVer] = useState(true);
  const [running, setRunning] = useState(false);
  const [summary, setSummary] = useState<ImportSummary | null>(null);

  const load = (content: string) => {
    const parsed = parseLinks(content);
    setLinks(parsed);
    setFolderFilter(null);
    setSummary(null);
  };

  const readFile = async (f: File) => load(await f.text());

  const folders = useMemo(() => {
    const m = new Map<string, number>();
    links?.forEach((l) => l.kind !== 'other' && m.set(l.folder ?? '(sem pasta)', (m.get(l.folder ?? '(sem pasta)') ?? 0) + 1));
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [links]);

  const selected = useMemo(
    () =>
      (links ?? []).filter(
        (l) =>
          l.kind !== 'other' &&
          (!onlyMods || MOD_SECTIONS.has(l.section ?? '')) &&
          (!folderFilter || folderFilter.has(l.folder ?? '(sem pasta)')),
      ),
    [links, onlyMods, folderFilter],
  );
  const counts = {
    mr: selected.filter((l) => l.kind === 'modrinth').length,
    cf: selected.filter((l) => l.kind === 'curseforge').length,
    other: (links ?? []).filter((l) => l.kind === 'other').length,
    skipped: (links ?? []).filter((l) => l.kind !== 'other' && onlyMods && !MOD_SECTIONS.has(l.section ?? '')).length,
  };

  const run = async () => {
    setRunning(true);
    try {
      setSummary(await importLinks(selected, { matchCurseforgeOnModrinth: matchCf, syncVersions: syncVer }));
    } catch (e) {
      alert(String(e));
    }
    setRunning(false);
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Importar</h1>
          <p className="muted">Traga seus favoritos do navegador ou uma lista de links. Os links do Modrinth e CurseForge são reconhecidos automaticamente.</p>
        </div>
      </div>

      <div className="grid2" style={{ alignItems: 'start' }}>
        <div className="card stack">
          <h2>1. Favoritos do navegador</h2>
          <p className="small muted">
            Exporte seus favoritos como HTML: Chrome/Edge em <span className="kbd">Gerenciador de favoritos → ⋮ → Exportar favoritos</span>; Firefox em <span className="kbd">Biblioteca → Importar e backup → Exportar favoritos para HTML</span>.
          </p>
          <label
            className={`dropzone ${over ? 'over' : ''}`}
            onDragOver={(e) => (e.preventDefault(), setOver(true))}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              const f = e.dataTransfer.files[0];
              if (f) readFile(f);
            }}
          >
            Arraste o arquivo <b>bookmarks.html</b> aqui, ou clique para escolher
            <input type="file" accept=".html,.htm,.txt" hidden onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0])} />
          </label>
          <h2>…ou cole links</h2>
          <textarea rows={5} placeholder={'https://modrinth.com/mod/tectonic\nhttps://www.curseforge.com/minecraft/mc-mods/jei'} value={text} onChange={(e) => setText(e.target.value)} />
          <button onClick={() => load(text)} disabled={!text.trim()}>
            Analisar links
          </button>
        </div>

        <div className="card stack">
          <h2>2. Revisar e importar</h2>
          {!links ? (
            <p className="muted">Carregue um arquivo ou cole links para ver o que será importado.</p>
          ) : (
            <>
              <div className="row" style={{ gap: 20 }}>
                <div className="stat">
                  <b>{counts.mr}</b>
                  <span className="small muted">Modrinth</span>
                </div>
                <div className="stat">
                  <b>{counts.cf}</b>
                  <span className="small muted">CurseForge</span>
                </div>
                <div className="stat">
                  <b className="muted">{counts.other}</b>
                  <span className="small muted">outros links (ignorados)</span>
                </div>
                {counts.skipped > 0 && (
                  <div className="stat">
                    <b className="muted">{counts.skipped}</b>
                    <span className="small muted">modpacks/shaders/etc.</span>
                  </div>
                )}
              </div>
              {folders.length > 1 && (
                <details>
                  <summary className="small">Filtrar por pasta dos favoritos ({folders.length} pastas)</summary>
                  <div className="stack" style={{ gap: 2, maxHeight: 220, overflow: 'auto', marginTop: 6 }}>
                    {folders.map(([f, n]) => (
                      <label key={f} className="check small">
                        <input
                          type="checkbox"
                          checked={!folderFilter || folderFilter.has(f)}
                          onChange={(e) => {
                            const cur = new Set(folderFilter ?? folders.map((x) => x[0]));
                            e.target.checked ? cur.add(f) : cur.delete(f);
                            setFolderFilter(cur);
                          }}
                        />
                        {f} <span className="muted">({n})</span>
                      </label>
                    ))}
                  </div>
                </details>
              )}
              <label className="check small">
                <input type="checkbox" checked={onlyMods} onChange={(e) => setOnlyMods(e.target.checked)} />
                Só mods e datapacks (ignorar modpacks, shaders, resource packs)
              </label>
              <label className="check small">
                <input type="checkbox" checked={matchCf} onChange={(e) => setMatchCf(e.target.checked)} />
                Procurar links do CurseForge no Modrinth pelo mesmo slug (ficam marcados “revisar”)
              </label>
              <label className="check small">
                <input type="checkbox" checked={syncVer} onChange={(e) => setSyncVer(e.target.checked)} />
                Baixar versões e dependências em seguida (mais lento: ~1 requisição por mod)
              </label>
              <button className="primary" disabled={running || !selected.length} onClick={run}>
                {running ? 'Importando…' : `Importar ${selected.length} links`}
              </button>
              {summary && (
                <div className="small">
                  <p>
                    ✓ {summary.added} novos · {summary.updated} já existiam (atualizados) · {summary.curseforgeOnly} só CurseForge
                  </p>
                  {summary.notFound.length > 0 && (
                    <details>
                      <summary>{summary.notFound.length} não encontrados no Modrinth</summary>
                      {summary.notFound.map((u) => (
                        <div key={u} className="muted">
                          {u}
                        </div>
                      ))}
                    </details>
                  )}
                  <button onClick={() => go('catalog')}>Ver catálogo</button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <BackupCard />
    </div>
  );
}

function BackupCard() {
  const [msg, setMsg] = useState('');
  return (
    <div className="card stack" style={{ marginTop: 14 }}>
      <h2>Backup</h2>
      <p className="small muted">Tudo fica salvo neste navegador (IndexedDB). Exporte um backup para não perder nada ou para levar para outro computador.</p>
      <div className="row">
        <button onClick={async () => download(`modpack-workbench-backup-${new Date().toISOString().slice(0, 10)}.json`, await exportBackup(), 'application/json')}>Exportar backup (.json)</button>
        <label className="btn">
          Restaurar backup (mesclar)
          <input
            type="file"
            accept=".json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                await importBackup(await f.text(), 'merge');
                setMsg('Backup restaurado.');
              } catch (err) {
                setMsg(String(err));
              }
            }}
          />
        </label>
      </div>
      {msg && <p className="small">{msg}</p>}
    </div>
  );
}
