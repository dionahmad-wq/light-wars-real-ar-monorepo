import { Crosshair, Drone, LogIn, Plus, Target } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import type { GameActions } from '../hooks/useSocket.js';
import { MATCH_DURATIONS, RULES, type GameMode, type MatchDuration } from '../types/index.js';
import { MuteButton } from './MuteButton.js';

const NAME_KEY = 'lightwars.name';

function initialCode(): string {
  return sanitizeCode(new URLSearchParams(location.search).get('room') ?? '');
}

function sanitizeCode(value: string): string {
  return value
    .toUpperCase()
    .replace(/[^A-HJ-NP-Z2-9]/g, '')
    .slice(0, 4);
}

function initialName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

interface StartScreenProps {
  connected: boolean;
  actions: GameActions;
  onSolo: () => void;
}

export function StartScreen({ connected, actions, onSolo }: StartScreenProps) {
  const [name, setName] = useState(initialName);
  const [code, setCode] = useState(initialCode);
  const [invited] = useState(() => initialCode().length === 4);
  const [mode, setMode] = useState<GameMode>('FFA');
  const [duration, setDuration] = useState<MatchDuration>(180);
  const [busy, setBusy] = useState(false);

  const run = async (action: (playerName: string) => Promise<boolean>): Promise<void> => {
    const playerName = name.trim();
    if (!playerName) {
      actions.showNotice('Gib zuerst deinen Namen ein.');
      document.getElementById('player-name')?.focus();
      return;
    }
    try {
      localStorage.setItem(NAME_KEY, playerName);
    } catch {
      // Name wird dann eben nicht gemerkt.
    }
    setBusy(true);
    await action(playerName);
    setBusy(false);
  };

  const join = (event: FormEvent): void => {
    event.preventDefault();
    if (code.length !== 4) {
      actions.showNotice('Der Raumcode hat 4 Zeichen.');
      return;
    }
    void run((n) => actions.joinRoom({ code, name: n, weapon: 'pulse' }));
  };
  const create = (training: boolean): void =>
    void run((n) => actions.createRoom({ name: n, mode, durationSec: duration, weapon: 'pulse', training }));

  const disabled = busy || !connected;

  const joinPanel = (
    <form onSubmit={join} className="rounded-lg bg-panel p-5">
      <h2 className="text-lg font-bold">{invited ? 'Du wurdest eingeladen' : 'Raum beitreten'}</h2>
      <label htmlFor="room-code" className="mt-3 block text-sm text-fog">
        Raumcode
      </label>
      <div className="mt-1 flex gap-3">
        <input
          id="room-code"
          value={code}
          onChange={(e) => setCode(sanitizeCode(e.target.value))}
          placeholder="K7PX"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className="h-14 w-full min-w-0 rounded-md border border-line bg-ink px-4 text-2xl font-bold tracking-[0.3em] placeholder:text-line"
        />
        <button type="submit" disabled={disabled} className={`btn shrink-0 ${invited ? 'btn-primary' : 'btn-ghost'}`}>
          <LogIn size={20} /> Beitreten
        </button>
      </div>
    </form>
  );

  const createPanel = (
    <section className="rounded-lg bg-panel p-5">
      <h2 className="text-lg font-bold">Neuen Raum öffnen</h2>
      <Choice label="Modus">
        <Option active={mode === 'FFA'} onClick={() => setMode('FFA')}>
          Jeder gegen jeden
        </Option>
        <Option active={mode === 'TEAM'} onClick={() => setMode('TEAM')}>
          Rot gegen Blau
        </Option>
      </Choice>
      <Choice label="Matchdauer">
        {MATCH_DURATIONS.map((d) => (
          <Option key={d} active={duration === d} onClick={() => setDuration(d)}>
            {d / 60} Min.
          </Option>
        ))}
      </Choice>
      <button type="button" disabled={disabled} onClick={() => create(false)} className={`btn mt-5 w-full ${invited ? 'btn-ghost' : 'btn-primary'}`}>
        <Plus size={20} /> Raum öffnen
      </button>
    </section>
  );

  return (
    <main className="safe-pad mx-auto flex min-h-dvh max-w-md flex-col gap-4 md:max-w-4xl md:justify-center">
      <header className="flex items-start justify-between pt-4">
        <div>
          <h1 className="flex items-center gap-3 text-4xl leading-none font-bold md:text-6xl">
            <Crosshair className="size-9 text-volt md:size-14" strokeWidth={2.5} /> Light Wars
          </h1>
          <p className="mt-3 max-w-prose text-fog">
            Lasertag mit der Handykamera. Zieht farbige Shirts an, teilt den Raumcode und zielt auf echte Mitspieler.
          </p>
        </div>
        <MuteButton />
      </header>

      <div>
        <label htmlFor="player-name" className="text-sm text-fog">
          Dein Name
        </label>
        <input
          id="player-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={RULES.maxNameLength}
          autoComplete="nickname"
          className="mt-1 h-14 w-full rounded-md border border-line bg-panel px-4 text-xl font-semibold"
        />
      </div>

      <div className="grid gap-4 md:grid-cols-2 md:items-start">
        {invited ? joinPanel : createPanel}
        {invited ? createPanel : joinPanel}
      </div>

      <section className="flex flex-col gap-4 rounded-lg bg-panel p-5 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-lg font-bold">Allein spielen</h2>
          <p className="mt-1 max-w-prose text-sm text-fog">Drohnen fliegen durch dein Zimmer. Dreh dich um und hol sie vom Himmel.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={onSolo} className="btn btn-primary grow">
            <Drone size={20} /> Drohnenjagd
          </button>
          <button type="button" disabled={disabled} onClick={() => create(true)} className="btn btn-ghost grow">
            <Target size={20} /> Gegen Bots
          </button>
        </div>
      </section>

      <p aria-live="polite" className="min-h-6 text-center text-sm text-fog">
        {!connected && 'Verbinde mit dem Server … nach einer Pause kann das bis zu einer Minute dauern.'}
      </p>
    </main>
  );
}

function Choice({ label, children }: { label: string; children: ReactNode }) {
  return (
    <fieldset className="mt-4">
      <legend className="mb-1 text-sm text-fog">{label}</legend>
      <div className="flex gap-2">{children}</div>
    </fieldset>
  );
}

function Option({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`min-h-11 flex-1 rounded-md border px-2 text-sm font-semibold ${
        active ? 'border-volt bg-volt/15 text-paper' : 'border-line text-fog hover:text-paper'
      }`}
    >
      {children}
    </button>
  );
}
