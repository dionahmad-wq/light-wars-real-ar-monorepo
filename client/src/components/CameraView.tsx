import { useEffect, useRef } from 'react';
import { createCameraSource, type FrameSource } from '../services/cvEngine.js';

export function CameraView({ stream, onSource }: { stream: MediaStream; onSource: (source: FrameSource | null) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = stream;
    void video.play().catch(() => undefined);
    onSource(createCameraSource(video));
    return () => {
      video.srcObject = null;
      onSource(null);
    };
  }, [stream, onSource]);

  return <video ref={videoRef} autoPlay muted playsInline className="absolute inset-0 size-full object-cover" />;
}
