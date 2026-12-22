import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { Server, type Socket } from 'socket.io';
import type { ClientToServerEvents, Result, ServerToClientEvents, SessionInfo } from '../../client/src/types/index.js';
import { GameError } from './errors.js';
import { GameLoop, type Broadcaster } from './gameLoop.js';
import { RoomManager, toPublicPlayer, toPublicRoom, type ServerPlayer, type ServerRoom } from './rooms.js';
import { parseCreate, parseEmp, parseJoin, parseRematch, parseShoot, parseUpdate } from './validation.js';

interface SocketData {
  roomCode?: string;
  playerId?: string;
  tokens: number;
  refilledAt: number;
}
type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

const PORT = Number(process.env.PORT ?? 3001);
const allowedOrigins = (process.env.CLIENT_ORIGIN ?? '')
  .split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);
/** Ohne CLIENT_ORIGIN ist jede Herkunft erlaubt (praktisch für Tunnel und Previews). */
const corsOptions = { origin: allowedOrigins.length > 0 ? allowedOrigins : true };

const app = express();
app.disable('x-powered-by');
app.use(cors(corsOptions));
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', rooms: manager.rooms.size, uptimeSec: Math.round(process.uptime()) });
});

// Ist der Client gebaut, liefert `npm start` ihn gleich mit aus. Auf Render wird nur der Server gebaut.
// npm startet Workspace-Skripte immer in /server.
const clientDist = path.resolve(process.cwd(), '../client/dist');
if (existsSync(path.join(clientDist, 'index.html'))) app.use(express.static(clientDist));

const http = createServer(app);
const io = new Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>(http, {
  cors: corsOptions,
  maxHttpBufferSize: 10_000,
  pingInterval: 10_000,
  // Das Kompilieren der KI-Shader kann langsame Handys mehrere Sekunden blockieren.
  pingTimeout: 25_000,
});

const manager = new RoomManager();
const broadcaster: Broadcaster = {
  roomState: (room) => io.to(room.code).emit('room:state', toPublicRoom(room)),
  tick: (room, now) =>
    io.to(room.code).emit('match:tick', {
      serverTime: now,
      phase: room.phase,
      phaseEndsAt: room.phaseEndsAt,
      teamScores: room.teamScores,
      players: [...room.players.values()].map(toPublicPlayer),
    }),
  hit: (room, event) => io.to(room.code).emit('combat:hit', event),
  empReceived: (target, event) => {
    if (target.socketId) io.to(target.socketId).emit('combat:emp_received', event);
  },
  respawned: (room, playerId) => io.to(room.code).emit('player:respawned', { playerId }),
};
const loop = new GameLoop(manager, broadcaster);
loop.run();

const RATE_CAPACITY = 40;
const RATE_PER_SEC = 20;
function takeToken(data: SocketData): boolean {
  const now = Date.now();
  data.tokens = Math.min(RATE_CAPACITY, data.tokens + ((now - data.refilledAt) / 1_000) * RATE_PER_SEC);
  data.refilledAt = now;
  if (data.tokens < 1) return false;
  data.tokens -= 1;
  return true;
}

function toFailure(error: unknown): { ok: false } & Extract<Result<never>, { ok: false }> {
  if (error instanceof GameError) return { ok: false, code: error.code, message: error.message };
  console.error('[socket]', error);
  return { ok: false, code: 'BAD_REQUEST', message: 'Unerwarteter Serverfehler.' };
}

function membership(socket: GameSocket): { room: ServerRoom; player: ServerPlayer } {
  const room = manager.rooms.get(socket.data.roomCode ?? '');
  const player = room?.players.get(socket.data.playerId ?? '');
  if (!room || !player) throw new GameError('NOT_IN_ROOM', 'Du bist in keinem Raum.');
  return { room, player };
}

function requireHost(socket: GameSocket): ServerRoom {
  const { room, player } = membership(socket);
  if (room.hostId !== player.id) throw new GameError('NOT_HOST', 'Das darf nur der Host.');
  return room;
}

function leave(socket: GameSocket): void {
  const { roomCode, playerId } = socket.data;
  socket.data.roomCode = undefined;
  socket.data.playerId = undefined;
  if (!roomCode || !playerId) return;
  void socket.leave(roomCode);
  const room = manager.rooms.get(roomCode);
  if (!room) return;
  manager.remove(room, playerId);
  if (manager.rooms.has(roomCode)) broadcaster.roomState(room);
}

function enter(socket: GameSocket, room: ServerRoom, player: ServerPlayer): SessionInfo {
  socket.data.roomCode = room.code;
  socket.data.playerId = player.id;
  void socket.join(room.code);
  broadcaster.roomState(room);
  return { playerId: player.id, token: player.token, room: toPublicRoom(room) };
}

io.on('connection', (socket: GameSocket) => {
  socket.data.tokens = RATE_CAPACITY;
  socket.data.refilledAt = Date.now();

  /** Führt einen Handler mit Rate-Limit aus; Fehler gehen als error:message an den Client. */
  const guarded = (action: () => void): void => {
    try {
      if (!takeToken(socket.data)) throw new GameError('RATE_LIMITED', 'Zu viele Aktionen, kurz warten.');
      action();
    } catch (error) {
      const { code, message } = toFailure(error);
      socket.emit('error:message', { code, message });
    }
  };
  /** Wie guarded, antwortet aber über die Socket.IO-Bestätigung. */
  const answered = <T>(ack: unknown, action: () => T): void => {
    if (typeof ack !== 'function') return;
    let result: Result<T>;
    try {
      if (!takeToken(socket.data)) throw new GameError('RATE_LIMITED', 'Zu viele Aktionen, kurz warten.');
      result = { ok: true, data: action() };
    } catch (error) {
      result = toFailure(error);
    }
    (ack as (r: Result<T>) => void)(result);
  };

  socket.on('room:create', (payload, ack) =>
    answered(ack, () => {
      const data = parseCreate(payload);
      leave(socket);
      const { room, player } = manager.create(data, socket.id);
      return enter(socket, room, player);
    }),
  );

  socket.on('room:join', (payload, ack) =>
    answered(ack, () => {
      const data = parseJoin(payload);
      const current = manager.rooms.get(socket.data.roomCode ?? '')?.players.get(socket.data.playerId ?? '');
      if (current && current.token !== data.token) leave(socket);
      const { room, player, previousSocketId } = manager.join(data, socket.id);
      if (previousSocketId && previousSocketId !== socket.id) {
        const old = io.sockets.sockets.get(previousSocketId);
        if (old) {
          old.data.roomCode = undefined;
          old.data.playerId = undefined;
          old.disconnect(true);
        }
      }
      return enter(socket, room, player);
    }),
  );

  socket.on('room:leave', () => guarded(() => leave(socket)));

  socket.on('player:update', (payload) =>
    guarded(() => {
      const { room, player } = membership(socket);
      manager.update(room, player, parseUpdate(payload));
      broadcaster.roomState(room);
    }),
  );

  socket.on('match:start', () => guarded(() => loop.start(requireHost(socket), Date.now())));

  socket.on('room:rematch', (payload) =>
    guarded(() => {
      const { toLobby } = parseRematch(payload);
      const room = requireHost(socket);
      if (toLobby) loop.toLobby(room);
      else loop.start(room, Date.now());
    }),
  );

  socket.on('combat:shoot', (payload, ack) =>
    answered(ack, () => {
      const { room, player } = membership(socket);
      return loop.shoot(room, player, parseShoot(payload), Date.now());
    }),
  );

  socket.on('combat:reload', () =>
    guarded(() => {
      const { room, player } = membership(socket);
      loop.reload(room, player, Date.now());
    }),
  );

  socket.on('combat:emp', (payload, ack) =>
    answered(ack, () => {
      const { room, player } = membership(socket);
      return loop.emp(room, player, parseEmp(payload).targetId, Date.now());
    }),
  );

  socket.on('disconnect', () => {
    const room = manager.rooms.get(socket.data.roomCode ?? '');
    const player = room?.players.get(socket.data.playerId ?? '');
    if (!room || !player || player.socketId !== socket.id) return;
    manager.markDisconnected(room, player, Date.now());
    broadcaster.roomState(room);
  });
});

http.listen(PORT, () => console.log(`Light Wars Server läuft auf Port ${PORT}`));

function shutdown(): void {
  loop.stop();
  void io.close();
  setTimeout(() => process.exit(0), 3_000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
