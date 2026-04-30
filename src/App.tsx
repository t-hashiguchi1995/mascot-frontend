import { Live2DViewer } from './components/Live2DViewer';
import './App.css';
import { useMemo, useState } from 'react';

export default function App() {
  const models = useMemo(() => ([
    { label: 'Genka-ai', url: '/Resources/Genka-ai/genk-ai1.2.model3.json' },
    { label: 'Haru', url: '/Resources/Haru/Haru.model3.json' },
    { label: 'Hiyori', url: '/Resources/Hiyori/Hiyori.model3.json' },
    { label: 'Mao', url: '/Resources/Mao/Mao.model3.json' },
    { label: 'Mark', url: '/Resources/Mark/Mark.model3.json' },
    { label: 'Natori', url: '/Resources/Natori/Natori.model3.json' },
    { label: 'Ren', url: '/Resources/Ren/Ren.model3.json' },
    { label: 'Rice', url: '/Resources/Rice/Rice.model3.json' },
    { label: 'Wanko', url: '/Resources/Wanko/Wanko.model3.json' },
  ]), []);

  const [model, setModel] = useState(models[0].url);
  const [showSecond, setShowSecond] = useState(false);
  const [model2, setModel2] = useState(models[1].url);

  return (
    <main className="mascot-stage">
      <div className="stage-panel">
        <div className="stage-toolbar">
          <label className="viewer-label">
            モデル
            <select className="viewer-select" value={model} onChange={(e) => setModel(e.target.value)}>
              {models.map(m => <option key={m.url} value={m.url}>{m.label}</option>)}
            </select>
          </label>

          <label className="viewer-label viewer-inline">
            <input type="checkbox" checked={showSecond} onChange={(e) => setShowSecond(e.target.checked)} />
            2体表示
          </label>

          {showSecond && (
            <label className="viewer-label">
              2体目
              <select className="viewer-select" value={model2} onChange={(e) => setModel2(e.target.value)}>
                {models.map(m => <option key={m.url} value={m.url}>{m.label}</option>)}
              </select>
            </label>
          )}
        </div>

        <div className="stage-viewers">
          <Live2DViewer model={model} />
          {showSecond && <Live2DViewer model={model2} />}
        </div>
      </div>
    </main>
  );
}
