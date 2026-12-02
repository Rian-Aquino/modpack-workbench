import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './lib/db';
import { useRoute } from './lib/router';
import { JobsBar } from './components/common';
import { CatalogPage } from './pages/Catalog';
import { AddModsPage } from './pages/AddMods';
import { ImportPage } from './pages/Import';
import { FeaturesPage } from './pages/Features';
import { GraphPage } from './pages/Graph';
import { PackBuilderPage, PacksPage } from './pages/Packs';
import { RoadmapPage } from './pages/Roadmap';

const NAV = [
  { path: 'catalog', label: 'Catálogo' },
  { path: 'add', label: 'Adicionar mods' },
  { path: 'import', label: 'Importar / Backup' },
  { path: 'features', label: 'Features' },
  { path: 'graph', label: 'Grafo' },
  { path: 'packs', label: 'Modpacks' },
  { path: 'roadmap', label: 'Roadmap' },
];

export default function App() {
  const [page = 'catalog', arg] = useRoute();
  const modCount = useLiveQuery(() => db.mods.count(), []);
  const packCount = useLiveQuery(() => db.packs.count(), []);
  const counts: Record<string, number | undefined> = { catalog: modCount, packs: packCount };

  return (
    <div className="app">
      <nav className="sidebar">
        <div className="brand">
          <span className="brand-mark" /> Modpack Workbench
        </div>
        {NAV.map((n) => (
          <a key={n.path} href={`#/${n.path}`} className={`nav-link ${page === n.path ? 'active' : ''}`}>
            {n.label}
            {counts[n.path] !== undefined && <span className="nav-count">{counts[n.path]}</span>}
          </a>
        ))}
        <div className="sidebar-foot">Dados salvos localmente neste navegador. Faça backup em Importar / Backup.</div>
      </nav>
      <main className="main">
        {page === 'catalog' && <CatalogPage openId={arg} />}
        {page === 'add' && <AddModsPage />}
        {page === 'import' && <ImportPage />}
        {page === 'features' && <FeaturesPage />}
        {page === 'graph' && <GraphPage initialScope={arg} />}
        {page === 'packs' && (arg ? <PackBuilderPage packId={arg} /> : <PacksPage />)}
        {page === 'roadmap' && <RoadmapPage />}
      </main>
      <JobsBar />
    </div>
  );
}
