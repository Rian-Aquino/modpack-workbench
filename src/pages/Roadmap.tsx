import roadmap from '../../ROADMAP.md?raw';

/** Renderizador mínimo do ROADMAP.md (títulos e listas de tarefas). */
export function RoadmapPage() {
  const sections: { title: string; items: { done: boolean; text: string }[] }[] = [];
  for (const line of roadmap.split('\n')) {
    const h = line.match(/^##\s+(.*)/);
    if (h) sections.push({ title: h[1], items: [] });
    const it = line.match(/^- \[( |x)\]\s+(.*)/);
    if (it && sections.length) sections[sections.length - 1].items.push({ done: it[1] === 'x', text: it[2] });
  }
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Roadmap</h1>
          <p className="muted">O que já existe e o que vem por aí. Editável em ROADMAP.md.</p>
        </div>
      </div>
      <div className="grid2">
        {sections.map((s) => (
          <div key={s.title} className="card">
            <h2>{s.title}</h2>
            <div className="stack" style={{ gap: 4 }}>
              {s.items.map((i) => (
                <div key={i.text} className="small" style={{ color: i.done ? 'var(--text)' : 'var(--muted)' }}>
                  <span style={{ color: i.done ? 'var(--accent)' : 'var(--muted)', marginRight: 6 }}>{i.done ? '✓' : '○'}</span>
                  {i.text}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
