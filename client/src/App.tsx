import { useCallback, useEffect, useState } from 'react';
import { GameStage } from './components/GameStage.js';
import { Lobby } from './components/Lobby.js';
import { Scoreboard } from './components/Scoreboard.js';
import { SoloGame } from './components/SoloGame.js';
import { StartScreen } from './components/StartScreen.js';
import { useCamera } from './hooks/useCamera.js';
import { useSocket } from './hooks/useSocket.js';
import { useWakeLock } from './hooks/useWakeLock.js';
import { loadPersonModel } from './services/cvEngine.js';

export type ModelStatus = 'loading' | 'ready' | 'error';

export function App() {
  const connection = useSocket();
  const { room, me, connected, notice, actions } = connection;
  const [manualSimulation, setManualSimulation] = useState(false);
  const [model, setModel] = useState<{ status: ModelStatus; attempt: number }>({ status: 'loading', attempt: 0 });

  const [solo, setSolo] = useState(false);

  const inRoom = room !== null && me !== null;
  const wantsCamera = inRoom && !room.training && !manualSimulation;
  const camera = useCamera(wantsCamera);
  // Ohne Kamera springt automatisch die Simulation ein.
  const simulating = inRoom && (!wantsCamera || camera.status === 'error');
  useWakeLock(inRoom);

  useEffect(() => {
    if (!wantsCamera) return;
    let cancelled = false;
    setModel((m) => ({ ...m, status: 'loading' }));
    loadPersonModel().then(
      () => !cancelled && setModel((m) => ({ ...m, status: 'ready' })),
      (error: unknown) => {
        console.error('[cv]', error);
        if (!cancelled) setModel((m) => ({ ...m, status: 'error' }));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [wantsCamera, model.attempt]);

  const retryModel = useCallback(() => setModel((m) => ({ status: 'loading', attempt: m.attempt + 1 })), []);
  const toggleSimulation = useCallback(() => setManualSimulation((v) => !v), []);

  return (
    <>
      {!inRoom && solo && <SoloGame onExit={() => setSolo(false)} />}
      {!inRoom && !solo && <StartScreen connected={connected} actions={actions} onSolo={() => setSolo(true)} />}
      {inRoom && room.phase === 'LOBBY' && (
        <Lobby
          room={room}
          me={me}
          camera={camera}
          modelStatus={model.status}
          onRetryModel={retryModel}
          simulating={simulating}
          onToggleSimulation={toggleSimulation}
          actions={actions}
        />
      )}
      {inRoom && room.phase === 'FINISHED' && <Scoreboard room={room} me={me} actions={actions} />}
      {inRoom && (room.phase === 'COUNTDOWN' || room.phase === 'PLAYING') && (
        <GameStage
          room={room}
          me={me}
          connection={connection}
          stream={camera.stream}
          simulating={simulating}
          onToggleSimulation={toggleSimulation}
        />
      )}
      {inRoom && !connected && (
        <div role="alert" className="fixed inset-x-0 top-0 z-50 bg-[#ff3347] p-3 text-center font-semibold text-ink">
          Verbindung verloren. Dein Platz bleibt 30 Sekunden reserviert …
        </div>
      )}
      <Notice key={notice?.id} text={notice?.text ?? null} />
    </>
  );
}

function Notice({ text }: { text: string | null }) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const id = setTimeout(() => setVisible(false), 4_500);
    return () => clearTimeout(id);
  }, []);
  if (!text || !visible) return null;
  return (
    <div
      role="alert"
      className="fixed inset-x-4 bottom-[max(1.5rem,env(safe-area-inset-bottom))] z-50 mx-auto max-w-md rounded-md bg-paper px-4 py-3 text-center font-semibold text-ink shadow-xl"
    >
      {text}
    </div>
  );
}
