import { Camera, Check, Crown, LogOut, Monitor, Play, RotateCw, Share2, WifiOff } from 'lucide-react';
import type { ModelStatus } from '../App.js';
import type { CameraState } from '../hooks/useCamera.js';
import type { GameActions } from '../hooks/useSocket.js';
import { COLOR_HEX, COLOR_LABEL, TEAM_HEX, TEAM_LABEL } from '../services/palette.js';
import { PLAYER_COLORS, TEAM_COLORS, TEAMS, type Player, type Room } from '../types/index.js';
import { Armory } from './Armory.js';
import { MuteButton } from './MuteButton.js';

interface LobbyProps {
  room: Room;
  me: Player;
  camera: CameraState;
  modelStatus: ModelStatus;
  onRetryModel: () => void;
  simulating: boolean;
  onToggleSimulation: () => void;
  actions: GameActions;
}

export function Lobby({ room, me, camera, modelStatus, onRetryModel, simulating, onToggleSimulation, actions }: LobbyProps) {
  const isHost = room.hostId === me.id;
  const canStart =
    room.mode === 'FFA' ? room.players.length >= 2 : TEAMS.every((t) => room.players.some((p) => p.team === t));

  const share = async (): Promise<void> => {
    const url = `${location.origin}/?room=${room.code}`;
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: 'Light Wars', text: `Komm in meinen Raum ${room.code}!`, url });
      } else {
        await navigator.clipboard.writeText(url);
        actions.showNotice('Link kopiert.');
      }
    } catch (error) {
      // Abbrechen im Teilen-Menü ist kein Fehler.
      if (!(error instanceof DOMException && error.name === 'AbortError')) actions.showNotice(`Teile diesen Link: ${url}`);
    }
  };

  return (
    <main className="safe-pad mx-auto flex min-h-dvh max-w-4xl flex-col gap-6 pb-28!">
      <header className="flex items-center justify-between gap-3">
        <button type="button" onClick={actions.leaveRoom} className="btn btn-ghost px-3!">
          <LogOut size={18} /> Verlassen
        </button>
        <MuteButton />
      </header>

      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-sm text-fog">
            {room.training ? 'Training' : 'Raumcode'} · {room.mode === 'FFA' ? 'Jeder gegen jeden' : 'Rot gegen Blau'} ·{' '}
            {room.durationSec / 60} Min.
          </h1>
          <p className="text-7xl leading-none font-bold tracking-[0.12em] text-volt" data-testid="room-code">
            {room.code}
          </p>
        </div>
        {!room.training && (
          <button type="button" onClick={() => void share()} className="btn btn-ghost">
            <Share2 size={18} /> Link teilen
          </button>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-lg font-bold">Spieler {room.players.length}/6</h2>
        {room.mode === 'TEAM' ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {TEAMS.map((team) => (
              <div key={team}>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="font-bold" style={{ color: TEAM_HEX[team] }}>
                    {TEAM_LABEL[team]}
                  </h3>
                  {me.team !== team && (
                    <button type="button" onClick={() => actions.updatePlayer({ team })} className="min-h-11 px-2 text-sm font-semibold underline">
                      Hierher wechseln
                    </button>
                  )}
                </div>
                <PlayerList players={room.players.filter((p) => p.team === team)} room={room} me={me} />
              </div>
            ))}
          </div>
        ) : (
          <PlayerList players={room.players} room={room} me={me} />
        )}
      </section>

      <ColorPicker room={room} me={me} actions={actions} />

      <section>
        <h2 className="mb-2 text-lg font-bold">Waffe</h2>
        <Armory selected={me.weapon} onSelect={(weapon) => actions.updatePlayer({ weapon })} />
      </section>

      {!room.training && (
        <section className="rounded-lg bg-panel p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold">Kamera</h2>
            <button type="button" onClick={onToggleSimulation} className="btn btn-ghost">
              {simulating ? <Camera size={18} /> : <Monitor size={18} />}
              {simulating ? 'Kamera verwenden' : 'Simulation verwenden'}
            </button>
          </div>
          <SetupStatus camera={camera} modelStatus={modelStatus} onRetryModel={onRetryModel} simulating={simulating} />
        </section>
      )}

      <p className="text-sm text-fog">
        Spielt nur dort, wo ihr freie Sicht auf den Boden habt, und schaut regelmäßig über das Display. Nicht im Straßenverkehr spielen.
      </p>

      <footer className="fixed inset-x-0 bottom-0 border-t border-line bg-ink p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto max-w-4xl">
          {isHost ? (
            <button type="button" disabled={!canStart} onClick={actions.startMatch} className="btn btn-primary w-full text-lg">
              <Play size={20} />
              {canStart ? 'Match starten' : room.mode === 'TEAM' ? 'Beide Teams brauchen Spieler' : 'Warte auf Mitspieler'}
            </button>
          ) : (
            <p className="grid min-h-12 place-items-center font-semibold">Der Host startet das Match.</p>
          )}
        </div>
      </footer>
    </main>
  );
}

function PlayerList({ players, room, me }: { players: Player[]; room: Room; me: Player }) {
  return (
    <ul className="grid gap-2">
      {players.map((p) => (
        <li key={p.id} className="flex min-h-12 items-center gap-3 rounded-md bg-panel px-3">
          <span className="size-6 shrink-0 rounded-sm" style={{ backgroundColor: COLOR_HEX[p.color] }} aria-hidden="true" />
          <span className="truncate font-semibold">{p.name}</span>
          {p.id === me.id && <span className="text-sm text-fog">Du</span>}
          <span className="ml-auto flex items-center gap-2 text-sm text-fog">
            {!p.connected && <WifiOff size={16} aria-label="Offline" />}
            {p.id === room.hostId && <Crown size={16} aria-label="Host" />}
            {p.isBot ? 'Bot' : `Shirt ${COLOR_LABEL[p.color]}`}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ColorPicker({ room, me, actions }: { room: Room; me: Player; actions: GameActions }) {
  const palette = me.team ? TEAM_COLORS[me.team] : PLAYER_COLORS;
  return (
    <section>
      <h2 className="text-lg font-bold">Deine Shirtfarbe</h2>
      <p className="mb-3 max-w-prose text-sm text-fog">
        Wähle die Farbe, die du wirklich trägst. Daran erkennen dich die Kameras der anderen. Kräftige Farben funktionieren am besten;
        Schwarz, Weiß und Grau zählen nicht.
      </p>
      <div className="flex flex-wrap gap-2">
        {palette.map((color) => {
          const mine = me.color === color;
          const taken = !mine && room.players.some((p) => p.color === color);
          return (
            <button
              key={color}
              type="button"
              disabled={taken}
              aria-pressed={mine}
              onClick={() => actions.updatePlayer({ color })}
              className={`flex min-h-12 items-center gap-2 rounded-md border px-3 font-semibold disabled:opacity-35 ${
                mine ? 'border-paper bg-panel-2' : 'border-line bg-panel'
              }`}
            >
              <span className="grid size-6 place-items-center rounded-sm text-ink" style={{ backgroundColor: COLOR_HEX[color] }}>
                {mine && <Check size={16} strokeWidth={3.5} />}
              </span>
              {COLOR_LABEL[color]}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function SetupStatus({
  camera,
  modelStatus,
  onRetryModel,
  simulating,
}: Pick<LobbyProps, 'camera' | 'modelStatus' | 'onRetryModel' | 'simulating'>) {
  if (camera.status === 'error') {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <p className="text-sm">{camera.error} Bis dahin spielst du in der Simulation.</p>
        <button type="button" onClick={camera.retry} className="btn btn-ghost">
          <RotateCw size={18} /> Erneut versuchen
        </button>
      </div>
    );
  }
  if (simulating) return <p className="mt-3 text-sm text-fog">Statt des Kamerabilds siehst du bewegliche Ziele in den Farben deiner Mitspieler.</p>;
  if (modelStatus === 'error') {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <p className="text-sm">Die Personenerkennung ließ sich nicht laden. Prüfe deine Internetverbindung.</p>
        <button type="button" onClick={onRetryModel} className="btn btn-ghost">
          <RotateCw size={18} /> Erneut laden
        </button>
      </div>
    );
  }
  const ready = camera.status === 'ready' && modelStatus === 'ready';
  return (
    <p role="status" className="mt-3 text-sm text-fog">
      {ready
        ? 'Kamera und Personenerkennung sind bereit.'
        : camera.status !== 'ready'
          ? 'Erlaube den Kamerazugriff …'
          : 'Personenerkennung wird geladen …'}
    </p>
  );
}
