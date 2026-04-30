import { useEffect, useRef, useState } from 'react';
import { Live2DRenderer } from '../lib/live2d';

interface Props {
  model: string; // URL to the .model3.json file
}

export function Live2DViewer({ model }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<Live2DRenderer | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [expressions, setExpressions] = useState<string[]>([]);
  const [expression, setExpression] = useState<string>('');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = new Live2DRenderer();
    rendererRef.current = renderer;
    let animId = 0;
    let disposed = false;

    renderer.load(canvas, model)
      .then(() => {
        if (disposed) { renderer.dispose(); return; }
        setStatus('ready');

        const startSec = performance.now() / 1000;
        renderer.startIdleMotion(startSec);
        const exprs = renderer.getExpressionNames();
        setExpressions(exprs);
        setExpression('');

        const loop = (ms: number) => {
          if (disposed) return;
          renderer.render(ms / 1000);
          animId = requestAnimationFrame(loop);
        };
        animId = requestAnimationFrame(loop);
      })
      .catch(err => {
        console.error('[Live2DViewer]', err);
        if (!disposed) setStatus('error');
      });

    const onMouseMove = (e: MouseEvent) => {
      if (disposed) return;
      const rect = canvas.getBoundingClientRect();
      renderer.setMouse(
        (e.clientX - rect.left) / rect.width * 2 - 1,
        // Invert Y: screen-top (low clientY) → positive (look up)
        -((e.clientY - rect.top) / rect.height * 2 - 1),
      );
    };

    window.addEventListener('mousemove', onMouseMove);

    return () => {
      disposed = true;
      cancelAnimationFrame(animId);
      window.removeEventListener('mousemove', onMouseMove);
      renderer.dispose();
      rendererRef.current = null;
    };
  }, [model]);

  return (
    <div className="viewer-wrap">
      {status === 'ready' && expressions.length > 0 && (
        <div className="viewer-controls">
          <label className="viewer-label">
            表情
            <select
              className="viewer-select"
              value={expression}
              onChange={(e) => {
                const next = e.target.value;
                setExpression(next);
                const r = rendererRef.current;
                if (!r) return;
                r.setExpression(next ? next : null, performance.now() / 1000);
              }}
            >
              <option value="">（なし）</option>
              {expressions.map(x => <option key={x} value={x}>{x}</option>)}
            </select>
          </label>
        </div>
      )}
      {status === 'loading' && <p className="viewer-status">読み込み中…</p>}
      {status === 'error' && <p className="viewer-status viewer-error">モデルの読み込みに失敗しました</p>}
      <canvas
        ref={canvasRef}
        style={{ display: status === 'ready' ? 'block' : 'none' }}
      />
    </div>
  );
}
