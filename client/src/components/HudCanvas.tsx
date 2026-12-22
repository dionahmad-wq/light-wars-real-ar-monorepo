import { useEffect, useRef, type RefObject } from 'react';
import type { AnalysedFrame } from '../hooks/usePersonDetector.js';
import { renderHud, type HudEffects } from '../services/hudRenderer.js';

interface HudCanvasProps {
  frameRef: RefObject<AnalysedFrame | null>;
  effectsRef: RefObject<HudEffects>;
}

export function HudCanvas({ frameRef, effectsRef }: HudCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    let raf = 0;
    const draw = (): void => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const pixelWidth = Math.round(width * dpr);
      const pixelHeight = Math.round(height * dpr);
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderHud(ctx, width, height, frameRef.current, effectsRef.current, performance.now());
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [frameRef, effectsRef]);

  return <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 size-full" aria-hidden="true" />;
}
