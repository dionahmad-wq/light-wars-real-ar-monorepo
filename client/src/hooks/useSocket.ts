import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type {
  ClientToServerEvents,
  CreateRoomPayload,
  EmpReceivedEvent,
  EmpReply,
  HitEvent,
  JoinRoomPayload,
  Player,
  PlayerUpdatePayload,
  Result,
  Room,
  ServerToClientEvents,
  SessionInfo,
  ShootPayload,
  ShotReply,
} from '../types/index.js';

type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export type GameEvent =
  | { type: 'hit'; event: HitEvent }
  | { type: 'emp'; event: EmpReceivedEvent }
  | { type: 'respawn'; playerId: string };

interface StoredSession {
  code: string;
  token: string;
  name: string;
}

/** Leer = gleiche Herkunft (Vite-Proxy oder vom Server ausgelieferter Client). */
const SERVER_URL = import.meta.env.VITE_SERVER_URL?.trim() || undefined;
const SESSION_KEY = 'lightwars.session';
/** Render Free braucht nach einer Pause bis zu einer Minute zum Aufwachen. */
const REQUEST_TIMEOUT_MS = 10_000;

export function useSocket() {
  const socketRef = useRef<GameSocket | null>(null);
  const listeners = useRef(new Set<(event: GameEvent) => void>());
  const [connected, setConnected] = useState(false);
  const [room, setRoom] = useState<Room | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [notice, setNotice] = useState<{ id: number; text: string } | null>(null);

  const showNotice = useCallback((text: string) => setNotice({ id: Date.now(), text }), []);

  const reset = useCallback(() => {
    clearSession();
    setRoom(null);
    setPlayerId(null);
  }, []);

  const applySession = useCallback((session: SessionInfo) => {
    const self = session.room.players.find((p) => p.id === session.playerId);
    saveSession({ code: session.room.code, token: session.token, name: self?.name ?? 'Spieler' });
    setPlayerId(session.playerId);
    setRoom(session.room);
    setClockOffset(session.room.serverTime - Date.now());
  }, []);

  useEffect(() => {
    const socket: GameSocket = io(SERVER_URL, { transports: ['websocket', 'polling'], reconnectionDelayMax: 4_000 });
    socketRef.current = socket;

    socket.on('connect', () => {
      setConnected(true);
      const stored = readSession();
      if (!stored) return;
      // Nach Neuladen oder Funkloch in den laufenden Raum zurückkehren.
      const urlCode = new URLSearchParams(location.search).get('room')?.toUpperCase();
      if (urlCode && urlCode !== stored.code) {
        clearSession();
        return;
      }
      void request<SessionInfo>((ack) =>
        socket.timeout(REQUEST_TIMEOUT_MS).emit('room:join', { ...stored, weapon: 'pulse' }, ack),
      ).then((result) => {
        if (result.ok) applySession(result.data);
        else if (socket.connected) {
          reset();
          setNotice({ id: Date.now(), text: result.message });
        }
      });
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on('room:state', (next) => {
      setRoom(next);
      setClockOffset(next.serverTime - Date.now());
    });
    socket.on('match:tick', (tick) => {
      setClockOffset((old) => {
        const fresh = tick.serverTime - Date.now();
        return Math.abs(fresh - old) > 60 ? fresh : old;
      });
      setRoom((current) => (current ? { ...current, ...tick } : current));
    });
    socket.on('error:message', (error) => showNotice(error.message));
    const publish = (event: GameEvent): void => listeners.current.forEach((l) => l(event));
    socket.on('combat:hit', (event) => publish({ type: 'hit', event }));
    socket.on('combat:emp_received', (event) => publish({ type: 'emp', event }));
    socket.on('player:respawned', (event) => publish({ type: 'respawn', playerId: event.playerId }));

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [applySession, reset, showNotice]);

  const patchSelf = useCallback(
    (patch: (self: Player) => Partial<Player>) => {
      setRoom((current) =>
        current
          ? { ...current, players: current.players.map((p) => (p.id === playerId ? { ...p, ...patch(p) } : p)) }
          : current,
      );
    },
    [playerId],
  );

  const actions = useMemo(() => {
    const send = <T>(emit: (socket: ReturnType<GameSocket['timeout']>, ack: TimeoutAck<T>) => void): Promise<Result<T>> => {
      const socket = socketRef.current;
      if (!socket?.connected) {
        return Promise.resolve({ ok: false, code: 'BAD_REQUEST', message: 'Noch keine Verbindung zum Server.' });
      }
      return request<T>((ack) => emit(socket.timeout(REQUEST_TIMEOUT_MS), ack));
    };
    const enter = async (promise: Promise<Result<SessionInfo>>): Promise<boolean> => {
      const result = await promise;
      if (result.ok) applySession(result.data);
      else showNotice(result.message);
      return result.ok;
    };
    return {
      createRoom: (payload: CreateRoomPayload) => enter(send((s, ack) => s.emit('room:create', payload, ack))),
      joinRoom: (payload: JoinRoomPayload) => enter(send((s, ack) => s.emit('room:join', payload, ack))),
      leaveRoom: () => {
        socketRef.current?.emit('room:leave');
        reset();
      },
      updatePlayer: (payload: PlayerUpdatePayload) => socketRef.current?.emit('player:update', payload),
      startMatch: () => socketRef.current?.emit('match:start'),
      rematch: (toLobby: boolean) => socketRef.current?.emit('room:rematch', { toLobby }),
      reload: () => socketRef.current?.emit('combat:reload'),
      shoot: async (payload: ShootPayload): Promise<ShotReply | null> => {
        patchSelf((p) => ({ ammo: Math.max(0, p.ammo - 1) }));
        const result = await send<ShotReply>((s, ack) => s.emit('combat:shoot', payload, ack));
        if (!result.ok) return null;
        patchSelf(() => ({ ammo: result.data.ammo, reloadUntil: result.data.reloadUntil }));
        return result.data;
      },
      emp: async (targetId: string): Promise<EmpReply | null> => {
        const result = await send<EmpReply>((s, ack) => s.emit('combat:emp', { targetId }, ack));
        if (!result.ok) return null;
        patchSelf(() => ({ empReadyAt: result.data.empReadyAt }));
        return result.data;
      },
      showNotice,
    };
  }, [applySession, patchSelf, reset, showNotice]);

  const subscribe = useCallback((listener: (event: GameEvent) => void) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);

  const me = room?.players.find((p) => p.id === playerId) ?? null;
  return { connected, room, me, clockOffset, notice, actions, subscribe };
}

export type GameConnection = ReturnType<typeof useSocket>;
export type GameActions = GameConnection['actions'];

type TimeoutAck<T> = (error: Error | null, result: Result<T>) => void;

function request<T>(emit: (ack: TimeoutAck<T>) => void): Promise<Result<T>> {
  return new Promise((resolve) => {
    emit((error, result) =>
      resolve(error ? { ok: false, code: 'BAD_REQUEST', message: 'Der Server antwortet nicht. Versuch es noch einmal.' } : result),
    );
  });
}

function saveSession(session: StoredSession): void {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ohne Speicher entfällt nur das Zurückkehren nach dem Neuladen.
  }
}

function clearSession(): void {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // siehe saveSession
  }
}

function readSession(): StoredSession | null {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null');
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { code, token, name } = parsed as Partial<StoredSession>;
    return typeof code === 'string' && typeof token === 'string' && typeof name === 'string' ? { code, token, name } : null;
  } catch {
    return null;
  }
}
