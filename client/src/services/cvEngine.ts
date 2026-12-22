import type { ObjectDetection } from '@tensorflow-models/coco-ssd';
import type { Box } from './colorMatcher.js';

const MIN_PERSON_SCORE = 0.5;
const MAX_DETECTIONS = 12;
/** 90 ms Abstand entspricht rund 11 FPS (Zielbereich 10–12). */
export const DETECTION_INTERVAL_MS = 90;

/** Gemeinsame Schnittstelle für Kamera-KI und Desktop-Simulation. */
export interface FrameSource {
  readonly element: HTMLVideoElement | HTMLCanvasElement;
  size(): { width: number; height: number };
  isReady(): boolean;
  detect(): Promise<Box[]>;
}

let modelPromise: Promise<ObjectDetection> | null = null;

/** Lädt TensorFlow.js und coco-ssd genau einmal; nach einem Fehler ist ein neuer Versuch möglich. */
export function loadPersonModel(): Promise<ObjectDetection> {
  modelPromise ??= (async () => {
    const [tf, cocoSsd] = await Promise.all([import('@tensorflow/tfjs'), import('@tensorflow-models/coco-ssd')]);
    if (!(await tf.setBackend('webgl'))) {
      console.warn('[cv] WebGL ist nicht verfügbar, die Erkennung läuft langsam auf der CPU.');
      await tf.setBackend('cpu');
    }
    await tf.ready();
    const model = await cocoSsd.load({ base: 'lite_mobilenet_v2' });

    // Der erste Durchlauf kompiliert die Shader. Lieber jetzt ruckeln als im Match.
    const warmup = document.createElement('canvas');
    warmup.width = 300;
    warmup.height = 300;
    warmup.getContext('2d')?.fillRect(0, 0, 300, 300);
    await model.detect(warmup);
    return model;
  })().catch((error: unknown) => {
    modelPromise = null;
    throw error;
  });
  return modelPromise;
}

export function createCameraSource(video: HTMLVideoElement): FrameSource {
  return {
    element: video,
    size: () => ({ width: video.videoWidth, height: video.videoHeight }),
    isReady: () => video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0,
    async detect() {
      const model = await loadPersonModel();
      const predictions = await model.detect(video, MAX_DETECTIONS, MIN_PERSON_SCORE);
      return predictions
        .filter((p) => p.class === 'person')
        .map(({ bbox: [x, y, width, height] }) => ({ x, y, width, height }));
    },
  };
}

/** Ruft `step` höchstens alle `intervalMs` auf und nie überlappend. Gibt die Stopp-Funktion zurück. */
export function startThrottledLoop(step: () => Promise<void>, intervalMs: number, onError: (error: unknown) => void): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = async (): Promise<void> => {
    const startedAt = performance.now();
    try {
      await step();
    } catch (error) {
      onError(error);
    }
    if (!stopped) timer = setTimeout(() => void run(), Math.max(8, intervalMs - (performance.now() - startedAt)));
  };
  void run();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
