import { useEffect, useRef } from 'react';
import type { FrameSource } from '../services/cvEngine.js';
import { SimulationScene } from '../services/simulation.js';
import type { Player } from '../types/index.js';

interface SimulationViewProps {
  others: Player[];
  onSource: (source: FrameSource | null) => void;
  onFire: () => void;
}

/** Desktop: Maus zielt, Klick schießt. Touch: Wischen zielt, geschossen wird mit dem Feuerknopf. */
export function SimulationView({ others, onSource, onFire }: SimulationViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<SimulationScene | null>(null);
  const dragRef = useRef<{ x: number; y: number } | null>(null);
  const othersRef = useRef(others);
  othersRef.current = others;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const scene = new SimulationScene(canvas);
    sceneRef.current = scene;
    onSource(scene);
    let raf = 0;
    const draw = (now: number): void => {
      scene.resize(canvas.clientWidth, canvas.clientHeight);
      scene.setPlayers(othersRef.current);
      scene.render(now);
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      sceneRef.current = null;
      onSource(null);
    };
  }, [onSource]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="simulation"
      className="absolute inset-0 size-full cursor-none touch-none"
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse') {
          if (e.button === 0) onFire();
          return;
        }
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerMove={(e) => {
        const { clientWidth: w, clientHeight: h } = e.currentTarget;
        if (e.pointerType === 'mouse') {
          sceneRef.current?.aimAt((e.clientX / w) * 2 - 1, (e.clientY / h) * 2 - 1);
        } else if (dragRef.current) {
          sceneRef.current?.pan((e.clientX - dragRef.current.x) / w, (e.clientY - dragRef.current.y) / h);
          dragRef.current = { x: e.clientX, y: e.clientY };
        }
      }}
      onPointerUp={() => (dragRef.current = null)}
      onPointerCancel={() => (dragRef.current = null)}
    />
  );
}
