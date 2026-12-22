import { DoorOpen, LogOut, RotateCw } from 'lucide-react';
import { useEffect } from 'react';
import type { GameActions } from '../hooks/useSocket.js';
import { audio } from '../services/audioEngine.js';
import { COLOR_HEX, TEAM_HEX, TEAM_LABEL } from '../services/palette.js';
import type { Player, Room } from '../types/index.js';

export function Scoreboard({ room, me, actions }: { room: Room; me: Player; actions: GameActions }) {
  const isHost = room.hostId === me.id;
  const ranked = [...room.players].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
  const winner = room.players.find((p) => p.id === room.result?.winnerId);

  let headline = 'Unentschieden';
  let color = 'var(--color-paper)';
  if (room.result?.winnerTeam) {
    headline = `${TEAM_LABEL[room.result.winnerTeam]} gewinnt`;
    color = TEAM_HEX[room.result.winnerTeam];
  } else if (winner) {
    headline = winner.id === me.id ? 'Du gewinnst' : `${winner.name} gewinnt`;
    color = COLOR_HEX[winner.color];
  }

  useEffect(() => audio.elimination(), []);

  return (
    <main className="safe-pad mx-auto flex min-h-dvh max-w-3xl flex-col justify-center gap-6">
      <header>
        <h1 className="text-5xl leading-none font-bold text-balance md:text-7xl" style={{ color }}>
          {headline}
        </h1>
        {room.mode === 'TEAM' && (
          <p className="mt-3 text-2xl font-bold tabular-nums">
            <span style={{ color: TEAM_HEX.RED }}>{room.teamScores.RED}</span> :{' '}
            <span style={{ color: TEAM_HEX.BLUE }}>{room.teamScores.BLUE}</span>
          </p>
        )}
      </header>

      <div className="overflow-x-auto">
        <table className="w-full text-right tabular-nums">
          <thead className="text-sm text-fog">
            <tr className="[&>th]:px-2 [&>th]:pb-2 [&>th]:font-normal">
              <th className="text-left">Spieler</th>
              <th>Kills</th>
              <th>Tode</th>
              <th>Köpfe</th>
              <th>Schaden</th>
              <th>Quote</th>
            </tr>
          </thead>
          <tbody>
            {ranked.map((p) => (
              <tr key={p.id} className={`border-t border-line [&>td]:px-2 [&>td]:py-3 ${p.id === me.id ? 'bg-panel-2 font-bold' : ''}`}>
                <td className="text-left">
                  <span className="flex items-center gap-2">
                    <span className="size-4 shrink-0 rounded-sm" style={{ backgroundColor: COLOR_HEX[p.color] }} />
                    <span className="truncate">{p.name}</span>
                  </span>
                </td>
                <td>{p.kills}</td>
                <td>{p.deaths}</td>
                <td>{p.headshots}</td>
                <td>{p.damageDealt}</td>
                <td>{p.shotsFired > 0 ? `${Math.round((p.shotsHit / p.shotsFired) * 100)} %` : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap gap-3">
        {isHost ? (
          <>
            <button type="button" onClick={() => actions.rematch(false)} className="btn btn-primary grow">
              <RotateCw size={20} /> Rematch
            </button>
            <button type="button" onClick={() => actions.rematch(true)} className="btn btn-ghost">
              <DoorOpen size={20} /> Zur Lobby
            </button>
          </>
        ) : (
          <p className="grid min-h-12 grow place-items-center font-semibold">Der Host entscheidet über das Rematch.</p>
        )}
        <button type="button" onClick={actions.leaveRoom} className="btn btn-ghost">
          <LogOut size={20} /> Verlassen
        </button>
      </div>
    </main>
  );
}
