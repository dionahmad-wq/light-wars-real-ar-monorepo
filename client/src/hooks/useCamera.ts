import { useCallback, useEffect, useState } from 'react';

export type CameraStatus = 'idle' | 'requesting' | 'ready' | 'error';

export interface CameraState {
  status: CameraStatus;
  stream: MediaStream | null;
  error: string | null;
  retry: () => void;
}

function describe(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  switch (name) {
    case 'NotAllowedError':
      return 'Kein Kamerazugriff. Erlaube die Kamera in den Browser-Einstellungen dieser Seite.';
    case 'NotFoundError':
      return 'Dieses Gerät hat keine Kamera.';
    case 'NotReadableError':
      return 'Die Kamera wird gerade von einer anderen App benutzt.';
    default:
      return 'Die Kamera ließ sich nicht starten.';
  }
}

export function useCamera(enabled: boolean): CameraState {
  const [state, setState] = useState<Omit<CameraState, 'retry'>>({ status: 'idle', stream: null, error: null });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    if (!enabled) return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setState({ status: 'error', stream: null, error: 'Die Kamera braucht eine HTTPS-Adresse.' });
      return;
    }
    let cancelled = false;
    let current: MediaStream | null = null;

    setState({ status: 'requesting', stream: null, error: null });
    navigator.mediaDevices
      .getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        current = stream;
        setState({ status: 'ready', stream, error: null });
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ status: 'error', stream: null, error: describe(error) });
      });

    // iOS beendet den Track, wenn die App länger im Hintergrund war.
    const onVisible = (): void => {
      if (document.visibilityState === 'visible' && current?.getVideoTracks()[0]?.readyState === 'ended') retry();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      current?.getTracks().forEach((t) => t.stop());
      setState({ status: 'idle', stream: null, error: null });
    };
  }, [enabled, attempt, retry]);

  return { ...state, retry };
}
