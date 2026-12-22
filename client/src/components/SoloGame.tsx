import { ArrowLeft, LogOut, Pause, Play, RotateCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { requestMotion, useAim } from '../hooks/useAim.js';
import { useCamera } from '../hooks/useCamera.js';
import { useWakeLock } from '../hooks/useWakeLock.js';
import { audio } from '../services/audioEngine.js';
import { DRONES, DroneGame, type SoloEvent, type SoloPhase } from '../services/droneGame.js';
import { renderDrones, type DroneEffects } from '../services/droneRenderer.js';
import { haptics } from '../services/haptics.js';
import { drawCombatEffects, type HudEffects } from '../services/hudRenderer.js';
import { WEAPONS, type WeaponId } from '../types/index.js';
import { Armory } from './Armory.js';
import { CameraView } from './CameraView.js';
import { CombatControls, VitalBars } from './CombatControls.js';
import { MuteButton } from './MuteButton.js';

const BEST_KEY = 'lightwars.soloBest';
const HUD_REFRESH_MS = 80;
const ignoreSource = (): void => undefined;

function readBest(): number {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
}

function saveBest(score: number): void {
  try {
    localStorage.setItem(BEST_KEY, String(score));
  } catch {
    // Rekord gilt dann nur für diese Sitzung.
  }
}

export function SoloGame({ onExit }: { onExit: () => void }) {
  const [weapon, setWeapon] = useState<WeaponId>('pulse');
  const [round, setRound] = useState(0);
  const [best, setBest] = useState(readBest);
  const camera = useCamera(round > 0);
  const [launched, setLaunched] = useState(false);
  useWakeLock(round > 0);

  const start = async (): Promise<void> => {
    // Zuerst der Sensor: iOS erlaubt die Abfrage nur direkt nach dem Tippen.
    await requestMotion();
    setRound((r) => r + 1);
  };
  const cameraDecided = camera.status === 'ready' || camera.status === 'error';
  useEffect(() => {
    if (round > 0 && cameraDecided) setLaunched(true);
  }, [round, cameraDecided]);
  const setup = useCallback(() => {
    setRound(0);
    setLaunched(false);
  }, []);
  const finish = useCallback((score: number) => {
    setBest((old) => {
      if (score <= old) return old;
      saveBest(score);
      return score;
    });
  }, []);

  if (round > 0) {
    // Erst starten, wenn über die Kamera entschieden ist. Fällt sie später kurz aus, läuft die Jagd weiter.
    if (!launched) {
      return <p className="grid min-h-dvh place-items-center p-6 text-center font-semibold">Erlaube den Kamerazugriff …</p>;
    }
    return (
      <SoloStage
        key={round}
        weaponId={weapon}
        stream={camera.stream}
        cameraError={camera.error}
        best={best}
        onFinish={finish}
        onRestart={() => setRound((r) => r + 1)}
        onSetup={setup}
      />
    );
  }

  return (
    <main className="safe-pad mx-auto flex min-h-dvh max-w-4xl flex-col gap-6">
      <header className="flex items-center justify-between">
        <button type="button" onClick={onExit} className="btn btn-ghost px-3!">
          <ArrowLeft size={18} /> Zurück
        </button>
        <MuteButton />
      </header>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-5xl leading-none font-bold md:text-6xl">Drohnenjagd</h1>
        {best > 0 && (
          <p className="text-fog">
            Dein Rekord <strong className="text-2xl text-volt tabular-nums">{best}</strong>
          </p>
        )}
      </div>
      <ul className="grid max-w-prose gap-2 text-fog">
        <li>Dreh dich mit dem Handy im Kreis. Pfeile am Rand zeigen, wo Drohnen sind.</li>
        <li>
          Leuchtet eine Drohne <strong className="text-[#ff3347]">rot</strong>, schießt sie gleich. Triff sie vorher, dann bricht sie ab.
        </li>
        <li>Ein Treffer genau in die Mitte macht 1,5-fachen Schaden. Der EMP legt alle Drohnen kurz lahm.</li>
        <li>Mach vorher etwas Platz und bleib auf der Stelle stehen.</li>
      </ul>
      <section>
        <h2 className="mb-2 text-lg font-bold">Waffe</h2>
        <Armory selected={weapon} onSelect={setWeapon} solo />
      </section>
      <button type="button" onClick={() => void start()} className="btn btn-primary w-full text-lg">
        <Play size={20} /> Jagd starten
      </button>
    </main>
  );
}

interface Hud {
  phase: SoloPhase;
  wave: number;
  score: number;
  kills: number;
  accuracy: number;
  remaining: number;
  hp: number;
  shield: number;
  ammo: number;
  reloading: boolean;
  empWaitMs: number;
  countdown: number;
}

function snapshot(g: DroneGame): Hud {
  return {
    phase: g.phase,
    wave: g.wave,
    score: g.score,
    kills: g.kills,
    accuracy: g.shotsFired > 0 ? Math.round((g.shotsHit / g.shotsFired) * 100) : 0,
    remaining: g.drones.length,
    hp: Math.ceil(g.hp),
    shield: Math.floor(g.shield),
    ammo: g.ammo,
    reloading: g.reloadUntil > 0,
    empWaitMs: Math.max(0, g.empReadyAt - g.time),
    countdown: Math.max(1, Math.ceil((g.phaseEndsAt - g.time) / 1000)),
  };
}

interface SoloStageProps {
  weaponId: WeaponId;
  stream: MediaStream | null;
  cameraError: string | null;
  best: number;
  onFinish: (score: number) => void;
  onRestart: () => void;
  onSetup: () => void;
}

function SoloStage({ weaponId, stream, cameraError, best, onFinish, onRestart, onSetup }: SoloStageProps) {
  const weapon = WEAPONS[weaponId];
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<DroneGame | null>(null);
  const effects = useRef<HudEffects>({ shots: [], hits: [] });
  const droneEffects = useRef<DroneEffects>({ blasts: [], bolts: [] });
  const dragRef = useRef<{ x: number; y: number } | null>(null);
  const pausedRef = useRef(false);
  const [paused, setPausedState] = useState(false);
  const [hud, setHud] = useState<Hud | null>(null);
  const [damageKey, setDamageKey] = useState(0);
  const [previousBest] = useState(best);
  const { poseRef, sensor, aimAt, pan } = useAim();
  const hasCameraRef = useRef(false);
  hasCameraRef.current = stream !== null;

  const setPaused = useCallback((value: boolean) => {
    pausedRef.current = value;
    setPausedState(value);
  }, []);

  useEffect(() => {
    const onEvent = (event: SoloEvent): void => {
      const now = performance.now();
      switch (event.type) {
        case 'hit': {
          const { drone, damage, critical, destroyed } = event;
          effects.current.hits.push({ damage, headshot: critical, eliminated: destroyed, at: now });
          if (critical) audio.headshot();
          else audio.hitmarker();
          if (destroyed) {
            audio.explosion();
            haptics.elimination();
            const { azimuth, elevation, distance } = drone;
            droneEffects.current.blasts.push({ azimuth, elevation, distance, radius: DRONES[drone.kind].radius, at: game.time });
          }
          break;
        }
        case 'charge':
          audio.droneCharge();
          break;
        case 'attack': {
          const { azimuth, elevation, distance } = event.drone;
          droneEffects.current.bolts.push({ azimuth, elevation, distance, at: game.time });
          audio.droneShot();
          audio.hitTaken();
          if (event.shieldBroken) audio.shieldBreak();
          haptics.hitTaken();
          setDamageKey((k) => k + 1);
          break;
        }
        case 'wave':
          audio.countdown(0);
          break;
        case 'cleared':
          audio.elimination();
          break;
        case 'reload':
          audio.reload(event.durationMs);
          break;
        case 'over':
          audio.eliminated();
          haptics.elimination();
          onFinish(game.score);
          break;
      }
    };
    const game = new DroneGame(weaponId, onEvent);
    gameRef.current = game;
    setHud(snapshot(game));

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    let raf = 0;
    let last = performance.now();
    let hudAt = 0;
    const frame = (now: number): void => {
      const dt = Math.min(100, Math.max(0, now - last));
      last = now;
      if (!pausedRef.current) game.update(dt);

      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(width * dpr)) canvas.width = Math.round(width * dpr);
      if (canvas.height !== Math.round(height * dpr)) canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const pose = poseRef.current;
      const [target] = game.targetsAt(pose.forward);
      renderDrones(ctx, width, height, game, pose, droneEffects.current, hasCameraRef.current, target?.drone.id ?? null);
      drawCombatEffects(ctx, width, height, effects.current, now, target ? '#ffffff' : null, target?.critical ?? false);

      if (now - hudAt > HUD_REFRESH_MS) {
        hudAt = now;
        setHud(snapshot(game));
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      gameRef.current = null;
    };
  }, [weaponId, onFinish, poseRef]);

  // Mit Bewegungssensor kommen Drohnen nach und nach von allen Seiten.
  const wave = hud?.wave ?? 0;
  useEffect(() => {
    if (gameRef.current && sensor) gameRef.current.spread = Math.min(Math.PI, 0.45 + wave * 0.35);
  }, [sensor, wave]);

  useEffect(() => {
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') setPaused(true);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [setPaused]);

  const fire = useCallback(() => {
    const game = gameRef.current;
    if (!game || pausedRef.current) return;
    if (game.fire(poseRef.current.forward)) {
      effects.current.shots.push({ weapon: weaponId, at: performance.now() });
      audio.shot(weaponId);
      haptics.shot();
    } else if (game.reloadUntil > 0) audio.empty();
  }, [weaponId, poseRef]);
  const reload = useCallback(() => {
    if (!pausedRef.current) gameRef.current?.reload();
  }, []);
  const emp = useCallback(() => {
    if (pausedRef.current) return;
    if (gameRef.current?.emp()) audio.empFired();
    else audio.empty();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.repeat) return;
      if (e.code === 'Space') {
        // Eine fokussierte Schaltfläche im Pause- oder Endmenü soll weiter bedienbar bleiben.
        if (e.target instanceof HTMLButtonElement) return;
        e.preventDefault();
        fire();
      } else if (e.code === 'KeyR') reload();
      else if (e.code === 'KeyE') emp();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fire, reload, emp]);

  const countdown = hud?.phase === 'countdown' ? hud.countdown : null;
  useEffect(() => {
    if (countdown !== null) audio.countdown(countdown);
  }, [countdown]);

  const over = hud?.phase === 'over';
  return (
    <div className="game-surface fixed inset-0 overflow-hidden bg-ink" onContextMenu={(e) => e.preventDefault()}>
      {stream && <CameraView stream={stream} onSource={ignoreSource} />}
      <canvas
        ref={canvasRef}
        data-testid="solo-canvas"
        className="absolute inset-0 size-full touch-none"
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse') {
            if (e.button === 0) fire();
            return;
          }
          e.currentTarget.setPointerCapture(e.pointerId);
          dragRef.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          const { clientWidth: w, clientHeight: h } = e.currentTarget;
          if (e.pointerType === 'mouse') aimAt((e.clientX / w) * 2 - 1, (e.clientY / h) * 2 - 1);
          else if (dragRef.current) {
            pan((e.clientX - dragRef.current.x) / w, (e.clientY - dragRef.current.y) / h);
            dragRef.current = { x: e.clientX, y: e.clientY };
          }
        }}
        onPointerUp={() => (dragRef.current = null)}
        onPointerCancel={() => (dragRef.current = null)}
      />
      {damageKey > 0 && (
        <div
          key={damageKey}
          className="fx-vignette pointer-events-none absolute inset-0"
          style={{ boxShadow: 'inset 0 0 130px 45px rgb(255 30 50 / 0.85)' }}
        />
      )}

      {hud && !over && (
        <div className="safe-pad pointer-events-none absolute inset-0 flex flex-col justify-between [&_button]:pointer-events-auto">
          <div className="flex items-start justify-between gap-2">
            <p className="rounded-md bg-ink/70 px-3 py-1 font-bold tabular-nums">
              <span className="text-2xl" data-testid="score">
                {hud.score}
              </span>{' '}
              <span className="text-sm text-fog">Punkte</span>
            </p>
            <p className="rounded-md bg-ink/70 px-3 py-1 text-center font-bold tabular-nums">
              <span className="block text-lg leading-tight">Welle {Math.max(1, hud.wave)}</span>
              <span className="block text-sm text-fog">{hud.remaining} übrig</span>
            </p>
            <div className="flex gap-1.5">
              <MuteButton />
              <button type="button" className="hud-icon" aria-label="Pause" onClick={() => setPaused(true)}>
                <Pause size={20} />
              </button>
            </div>
          </div>

          {(hud.phase === 'countdown' || hud.phase === 'break') && (
            <div className="absolute inset-x-6 top-[22%] text-center [text-shadow:0_2px_16px_#000]">
              {hud.phase === 'countdown' ? (
                <>
                  <p key={hud.countdown} className="fx-count text-[8rem] leading-none font-bold text-volt">
                    {hud.countdown}
                  </p>
                  <p className="mx-auto mt-3 max-w-sm font-semibold">
                    {cameraError && `${cameraError} Du spielst im virtuellen Raum. `}
                    {sensor ? 'Dreh dich mit dem Handy, um zu zielen.' : 'Ziele mit der Maus oder wische über das Bild.'}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-5xl font-bold text-volt">Welle {hud.wave} geschafft</p>
                  <p className="mt-2 text-lg font-semibold">
                    {(hud.wave + 1) % 5 === 0 ? 'Achtung, jetzt kommt der Boss' : `Nächste Welle in ${hud.countdown}`}
                  </p>
                </>
              )}
            </div>
          )}

          <div className="flex items-end justify-between gap-3">
            <div className="w-40 rounded-md bg-ink/70 px-3 pt-1 pb-3 sm:w-56">
              <VitalBars hp={hud.hp} shield={hud.shield} />
            </div>
            <CombatControls
              weapon={weapon}
              ammo={hud.ammo}
              reloading={hud.reloading}
              empWaitMs={hud.empWaitMs}
              enabled={hud.phase !== 'countdown'}
              onFire={fire}
              onReload={reload}
              onEmp={emp}
            />
          </div>
        </div>
      )}

      {paused && !over && (
        <Panel title="Pause">
          <button type="button" autoFocus className="btn btn-primary" onClick={() => setPaused(false)}>
            <Play size={20} /> Weiter
          </button>
          <button type="button" className="btn btn-ghost" onClick={onSetup}>
            <LogOut size={20} /> Jagd beenden
          </button>
        </Panel>
      )}
      {hud && over && (
        <Panel title={hud.score > previousBest ? 'Neuer Rekord' : 'Abgeschossen'}>
          <p className="text-7xl leading-none font-bold text-volt tabular-nums" data-testid="final-score">
            {hud.score}
          </p>
          <p className="mb-2 text-fog">
            Welle {hud.wave} · {hud.kills} Drohnen · {hud.accuracy} % Trefferquote
            {previousBest > 0 && ` · Bisheriger Rekord ${previousBest}`}
          </p>
          <button type="button" autoFocus className="btn btn-primary" onClick={onRestart}>
            <RotateCw size={20} /> Nochmal
          </button>
          <button type="button" className="btn btn-ghost" onClick={onSetup}>
            <ArrowLeft size={20} /> Waffe wechseln
          </button>
        </Panel>
      )}
    </div>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="dialog" aria-label={title} className="absolute inset-0 grid place-items-center bg-ink/80 p-6">
      <div className="flex w-full max-w-sm flex-col gap-3 text-center">
        <h2 className="text-4xl font-bold">{title}</h2>
        {children}
      </div>
    </div>
  );
}
