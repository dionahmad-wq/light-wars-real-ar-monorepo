import { useCallback, useEffect, useRef, useState } from 'react';
import { headingOf, poseFromAngles, poseFromOrientation, recenter, smoothPose, type Pose } from '../services/pose.js';

type MotionPermission = { requestPermission?: () => Promise<'granted' | 'denied'> };

/** iOS fragt nach dem Bewegungssensor. Muss direkt aus einem Tippen heraus aufgerufen werden. */
export async function requestMotion(): Promise<void> {
  const api = (window as unknown as { DeviceOrientationEvent?: MotionPermission }).DeviceOrientationEvent;
  try {
    await api?.requestPermission?.();
  } catch {
    // Ohne Sensor zielt man per Wischen.
  }
}

const MAX_PITCH = 1.2;
const MOUSE_YAW = 1.25;
const MOUSE_PITCH = 0.7;

/** Zielen durch Drehen des Handys; ohne Sensor per Maus oder Wischen. */
export function useAim() {
  const poseRef = useRef<Pose>(poseFromAngles(0, 0.1));
  const manual = useRef({ yaw: 0, pitch: 0.1 });
  const usesSensor = useRef(false);
  const [sensor, setSensor] = useState(false);

  useEffect(() => {
    let heading: number | null = null;
    const onOrientation = (e: DeviceOrientationEvent): void => {
      if (e.alpha === null || e.beta === null || e.gamma === null) return;
      const raw = poseFromOrientation(e.alpha, e.beta, e.gamma, screen.orientation?.angle ?? 0);
      const first = heading === null;
      heading ??= headingOf(raw);
      const next = recenter(raw, heading);
      poseRef.current = first ? next : smoothPose(poseRef.current, next, 0.6);
      if (first) {
        usesSensor.current = true;
        setSensor(true);
      }
    };
    window.addEventListener('deviceorientation', onOrientation);
    return () => window.removeEventListener('deviceorientation', onOrientation);
  }, []);

  const setManual = useCallback((yaw: number, pitch: number) => {
    if (usesSensor.current) return;
    manual.current = { yaw, pitch: Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch)) };
    poseRef.current = poseFromAngles(manual.current.yaw, manual.current.pitch);
  }, []);

  /** Mausposition von −1 bis 1 relativ zur Bildmitte. */
  const aimAt = useCallback((x: number, y: number) => setManual(x * MOUSE_YAW, 0.15 - y * MOUSE_PITCH), [setManual]);
  /** Wischbewegung als Anteil der Bildgröße. */
  const pan = useCallback(
    (dx: number, dy: number) => setManual(manual.current.yaw - dx * 1.4, manual.current.pitch + dy * 1.4),
    [setManual],
  );
  return { poseRef, sensor, aimAt, pan };
}
