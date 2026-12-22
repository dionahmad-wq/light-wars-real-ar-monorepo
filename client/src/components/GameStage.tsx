import { Camera, LogOut, Monitor, RotateCw, Shield, Skull, Zap } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { useCombatFeedback } from '../hooks/useCombatFeedback.js';
import { useNow } from '../hooks/useNow.js';
import { LOCK_MAX_AGE_MS, usePersonDetector, type Lock } from '../hooks/usePersonDetector.js';
import type { GameConnection } from '../hooks/useSocket.js';
import { audio } from '../services/audioEngine.js';
import type { FrameSource } from '../services/cvEngine.js';
import { haptics } from '../services/haptics.js';
import { COLOR_HEX, TEAM_HEX } from '../services/palette.js';
import { RULES, WEAPONS, type HitEvent, type Player, type Room } from '../types/index.js';
import { Armory } from './Armory.js';
import { CameraView } from './CameraView.js';
import { HudCanvas } from './HudCanvas.js';
import { MuteButton } from './MuteButton.js';
import { SimulationView } from './SimulationView.js';

interface GameStageProps {
  room: Room;
  me: Player;
  connection: GameConnection;
  stream: MediaStream | null;
  simulating: boolean;
  onToggleSimulation: () => void;
}

export function GameStage({ room, me, connection, stream, simulating, onToggleSimulation }: GameStageProps) {
  const { actions, clockOffset, subscribe } = connection;
  const [source, setSource] = useState<FrameSource | null>(null);
  const now = useNow(clockOffset);
  const { effectsRef, feed, damageKey, emp, showGo } = useCombatFeedback(subscribe, me, room.phase);
  const { frameRef, lock, error, running } = usePersonDetector(source, () => ({ room, me, now: Date.now() + clockOffset }));

  const playing = room.phase === 'PLAYING';
  const weapon = WEAPONS[me.weapon];
  const reloading = me.reloadUntil > now;
  const empWaitMs = Math.max(0, me.empReadyAt - now);
  const lastShotAt = useRef(-Infinity);

  const lockedId = lock?.status === 'enemy' ? lock.playerId : null;
  useEffect(() => {
    if (lockedId && playing) audio.lockOn();
  }, [lockedId, playing]);

  const currentLock = (): Lock | null => {
    const frame = frameRef.current;
    return frame && performance.now() - frame.at < LOCK_MAX_AGE_MS ? frame.lock : null;
  };

  const fire = (): void => {
    if (!playing || !me.alive || reloading) return;
    if (me.ammo <= 0) {
      audio.empty();
      actions.reload();
      return;
    }
    const at = performance.now();
    if (at - lastShotAt.current < weapon.cooldownMs) return;
    lastShotAt.current = at;
    const target = currentLock();
    effectsRef.current.shots.push({ weapon: weapon.id, at });
    audio.shot(weapon.id);
    haptics.shot();
    void actions.shoot({ targetId: target?.playerId ?? null, headshot: target?.headshot ?? false });
  };

  const useEmp = (): void => {
    if (!playing || !me.alive) return;
    if (empWaitMs > 0) {
      audio.empty();
      return;
    }
    const target = currentLock();
    if (target?.status !== 'enemy' || !target.playerId) {
      actions.showNotice('Der EMP braucht ein erfasstes Ziel im Fadenkreuz.');
      return;
    }
    void actions.emp(target.playerId).then((reply) => {
      if (reply?.outcome === 'hit') audio.empFired();
    });
  };

  const controls = useRef({ fire, useEmp, reload: actions.reload });
  controls.current = { fire, useEmp, reload: actions.reload };
  const fireFromCanvas = useCallback(() => controls.current.fire(), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.repeat) return;
      if (e.code === 'Space') {
        e.preventDefault();
        controls.current.fire();
      } else if (e.code === 'KeyR') controls.current.reload();
      else if (e.code === 'KeyE') controls.current.useEmp();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /** pointerdown statt click: kein Warten auf das Loslassen des Daumens. */
  const press = (action: () => void) => (e: PointerEvent) => {
    e.preventDefault();
    action();
  };

  const countdown = room.phase === 'COUNTDOWN' ? Math.max(1, Math.ceil((room.phaseEndsAt - now) / 1000)) : null;
  useEffect(() => {
    if (countdown !== null) audio.countdown(countdown);
  }, [countdown]);

  const remaining = playing ? Math.max(0, Math.ceil((room.phaseEndsAt - now) / 1000)) : room.durationSec;
  const hasView = simulating || stream !== null;
  let status: ReactNode = lock ? <LockLabel lock={lock} room={room} /> : null;
  if (error) status = error;
  else if (!hasView) status = 'Kamera startet …';
  else if (!running) status = 'Zielerfassung startet …';

  return (
    <div className="game-surface fixed inset-0 overflow-hidden bg-ink" onContextMenu={(e) => e.preventDefault()}>
      {simulating ? (
        <SimulationView others={room.players.filter((p) => p.id !== me.id)} onSource={setSource} onFire={fireFromCanvas} />
      ) : (
        stream && <CameraView stream={stream} onSource={setSource} />
      )}
      <HudCanvas frameRef={frameRef} effectsRef={effectsRef} />

      {damageKey > 0 && (
        <div
          key={damageKey}
          className="fx-vignette pointer-events-none absolute inset-0"
          style={{ boxShadow: 'inset 0 0 130px 45px rgb(255 30 50 / 0.85)' }}
        />
      )}
      {me.alive && me.hp <= 30 && (
        <div className="pointer-events-none absolute inset-0" style={{ boxShadow: 'inset 0 0 70px 12px rgb(255 30 50 / 0.5)' }} />
      )}

      <div className="safe-pad pointer-events-none absolute inset-0 flex flex-col justify-between [&_button]:pointer-events-auto">
        <div className="flex items-start justify-between gap-2 sm:grid sm:grid-cols-[1fr_auto_1fr]">
          <Score room={room} me={me} />
          <p role="timer" className="rounded-md bg-ink/70 px-3 py-1 text-3xl font-bold tabular-nums">
            {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}
          </p>
          <div className="flex justify-end gap-1.5">
            <MuteButton />
            {!room.training && (
              <button type="button" className="hud-icon" onClick={onToggleSimulation} aria-label={simulating ? 'Zur Kamera wechseln' : 'Zur Simulation wechseln'}>
                {simulating ? <Camera size={20} /> : <Monitor size={20} />}
              </button>
            )}
            <button
              type="button"
              className="hud-icon"
              aria-label="Match verlassen"
              onClick={() => window.confirm('Match wirklich verlassen?') && actions.leaveRoom()}
            >
              <LogOut size={20} />
            </button>
          </div>
        </div>

        <KillFeed feed={feed} room={room} />

        <p aria-live="polite" className="absolute inset-x-0 top-[calc(50%+3.2rem)] px-4 text-center text-sm font-bold">
          {me.alive && status && <span className="inline-block rounded bg-ink/75 px-2 py-1">{status}</span>}
        </p>

        <div className="flex items-end justify-between gap-3">
          <Vitals me={me} now={now} />
          <div className="flex items-end gap-3">
            <div className="flex flex-col gap-3">
              <button
                type="button"
                onPointerDown={press(useEmp)}
                disabled={!playing || !me.alive}
                aria-label={empWaitMs > 0 ? `EMP bereit in ${Math.ceil(empWaitMs / 1000)} Sekunden` : 'Flash-EMP auslösen'}
                className={`relative grid size-16 place-items-center overflow-hidden rounded-full border-2 bg-ink/75 ${
                  empWaitMs > 0 ? 'border-line text-fog' : 'border-[#19e3ff] text-[#19e3ff]'
                }`}
              >
                <span
                  className="absolute inset-x-0 bottom-0 bg-[#19e3ff]/20"
                  style={{ height: `${100 - (empWaitMs / RULES.empCooldownMs) * 100}%` }}
                />
                {empWaitMs > 0 ? <span className="relative text-xl font-bold tabular-nums">{Math.ceil(empWaitMs / 1000)}</span> : <Zap className="relative" size={26} />}
              </button>
              <button
                type="button"
                onPointerDown={press(actions.reload)}
                disabled={!playing || !me.alive || reloading || me.ammo === weapon.magazine}
                aria-label="Nachladen"
                className="grid size-16 place-items-center rounded-full border-2 border-line bg-ink/75 disabled:opacity-50"
              >
                <RotateCw size={24} className={reloading ? 'animate-spin' : ''} />
              </button>
            </div>
            <button
              type="button"
              data-testid="fire"
              onPointerDown={press(fire)}
              disabled={!playing || !me.alive}
              aria-label="Feuer"
              className="grid size-32 touch-manipulation place-items-center rounded-full border-4 text-ink transition-transform active:scale-95 disabled:opacity-40"
              style={{ borderColor: weapon.beamColor, backgroundColor: reloading ? 'rgb(10 13 11 / 0.8)' : weapon.beamColor }}
            >
              {reloading ? (
                <span className="text-sm font-bold text-paper">Lädt nach</span>
              ) : (
                <span className="text-4xl leading-none font-bold tabular-nums" data-testid="ammo">
                  {me.ammo}
                  <span className="block text-center text-sm">von {weapon.magazine}</span>
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      {emp && (
        <div key={emp.key} data-testid="emp" className="pointer-events-none absolute inset-0">
          <div className="fx-emp-bars absolute inset-0" />
          <div className="fx-emp-flash absolute inset-0 bg-white" style={{ animationDuration: `${emp.durationMs}ms` }} />
        </div>
      )}
      {(countdown !== null || showGo) && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <span key={countdown ?? 'go'} className="fx-count text-[9rem] leading-none font-bold text-volt [text-shadow:0_4px_30px_#000]">
            {countdown ?? 'GO!'}
          </span>
        </div>
      )}
      {!me.alive && playing && (
        <div className="absolute inset-0 grid place-items-center bg-ink/80 p-4">
          <div className="w-full max-w-md text-center">
            <p className="text-3xl font-bold">Ausgeschaltet</p>
            <p className="mt-1 text-8xl leading-none font-bold text-volt tabular-nums">{Math.max(1, Math.ceil((me.respawnAt - now) / 1000))}</p>
            <p className="mt-4 mb-2 text-fog">Waffe für die nächste Runde</p>
            <Armory compact selected={me.weapon} onSelect={(w) => actions.updatePlayer({ weapon: w })} />
          </div>
        </div>
      )}
    </div>
  );
}

function LockLabel({ lock, room }: { lock: Lock; room: Room }) {
  const name = room.players.find((p) => p.id === lock.playerId)?.name ?? '';
  switch (lock.status) {
    case 'enemy':
      return (
        <>
          {name}
          {lock.headshot && <span className="text-volt"> · Kopf</span>}
          {lock.viaFallback && <span className="text-fog"> · Farbe unklar, 1 gegen 1</span>}
        </>
      );
    case 'friendly':
      return <>{name} ist in deinem Team</>;
    case 'dead':
      return <>{name} ist ausgeschaltet</>;
    case 'protected':
      return <>{name} hat Spawn-Schutz</>;
    case 'ambiguous':
      return <>Mehrere Farben erkannt. Geh näher ran oder ändere den Winkel.</>;
    case 'unclear':
      return <>Shirtfarbe nicht erkennbar. Such besseres Licht.</>;
    case 'foreign':
      return <>Kein Mitspieler</>;
  }
}

function Score({ room, me }: { room: Room; me: Player }) {
  if (room.mode === 'TEAM') {
    return (
      <p className="justify-self-start rounded-md bg-ink/70 px-3 py-1 text-2xl font-bold tabular-nums">
        <span style={{ color: TEAM_HEX.RED }}>{room.teamScores.RED}</span>
        <span className="text-fog"> : </span>
        <span style={{ color: TEAM_HEX.BLUE }}>{room.teamScores.BLUE}</span>
      </p>
    );
  }
  const rank = 1 + room.players.filter((p) => p.kills > me.kills).length;
  return (
    <p className="justify-self-start rounded-md bg-ink/70 px-3 py-1 font-bold tabular-nums">
      <span className="text-2xl">{me.kills}</span> <span className="text-sm text-fog">
        Kills<span className="hidden sm:inline"> · Platz {rank}</span>
      </span>
    </p>
  );
}

function KillFeed({ feed, room }: { feed: HitEvent[]; room: Room }) {
  const label = (id: string) => {
    const p = room.players.find((x) => x.id === id);
    return <span style={{ color: p ? COLOR_HEX[p.color] : undefined }}>{p?.name ?? '?'}</span>;
  };
  return (
    <ul className="absolute top-[max(4.5rem,calc(env(safe-area-inset-top)+4.5rem))] right-[max(0.75rem,env(safe-area-inset-right))] grid justify-items-end gap-1 text-sm font-bold">
      {feed.map((k) => (
        <li key={k.id} className="flex items-center gap-2 rounded bg-ink/80 px-2 py-1">
          {label(k.shooterId)}
          <Skull size={14} className={k.headshot ? 'text-volt' : 'text-fog'} aria-label="schaltet aus" />
          {label(k.targetId)}
        </li>
      ))}
    </ul>
  );
}

function Vitals({ me, now }: { me: Player; now: number }) {
  const protectedNow = me.protectedUntil > now;
  return (
    <div className="w-40 rounded-md bg-ink/70 p-3 sm:w-56">
      <p className="flex items-center gap-2 text-sm font-bold">
        <span className="size-3.5 rounded-sm" style={{ backgroundColor: COLOR_HEX[me.color] }} />
        <span className="truncate">{protectedNow ? 'Spawn-Schutz' : me.name}</span>
      </p>
      <Bar label="Schild" value={me.shield} max={RULES.maxShield} color="#19e3ff" />
      <Bar label="Leben" value={me.hp} max={RULES.maxHp} color={me.hp > 30 ? '#f1f5ec' : '#ff3347'} />
    </div>
  );
}

function Bar({ label, value, max, color }: { label: string; value: number; max: number; color: string }) {
  return (
    <div className="mt-2">
      <div className="flex items-end justify-between text-sm">
        <span className="flex items-center gap-1 text-fog">
          {label === 'Schild' && <Shield size={13} />}
          {label}
        </span>
        <span className="text-lg leading-none font-bold tabular-nums">{value}</span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={max}
        className="mt-1 h-2 overflow-hidden rounded-xs bg-line"
      >
        <div className="h-full transition-[width] duration-150" style={{ width: `${(value / max) * 100}%`, backgroundColor: color }} />
      </div>
    </div>
  );
}
