import http from 'node:http';
import os from 'node:os';
import { randomBytes } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';
import { applyAction, createNewGame, startNextRound } from '../src/game/engine';
import type { GameAction, GameState, PlayerState } from '../src/game/types';

interface Room {
  gameId: string;
  playerNames: [string | null, string | null];
  playerTokens: [string | null, string | null];
  sockets: [WebSocket | null, WebSocket | null];
  state: GameState | null;
}

const rooms = new Map<string, Room>();

function makeRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? makeRoomCode() : code;
}

function makeToken(): string {
  return randomBytes(16).toString('hex');
}

function getLanIps(): string[] {
  const nets = os.networkInterfaces();
  const candidates: { name: string; address: string; score: number }[] = [];
  for (const [name, list] of Object.entries(nets)) {
    if (!list) continue;
    for (const net of list) {
      if (net.family !== 'IPv4' || net.internal) continue;
      if (net.address.startsWith('169.254.')) continue; // skip APIPA
      const lower = name.toLowerCase();
      if (
        lower.includes('wintun') ||
        lower.includes('vethernet') ||
        lower.includes('virtual') ||
        lower.includes('wsl') ||
        lower.includes('vmware')
      ) {
        continue;
      }
      let score = 0;
      if (lower.includes('wi-fi') || lower.includes('wifi') || lower.includes('wlan')) score += 10;
      if (net.address.startsWith('192.168.') && !net.address.startsWith('192.168.137.')) score += 5;
      candidates.push({ name, address: net.address, score });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates.map((c) => c.address);
}

function sanitizeStateForPlayer(state: GameState, viewerIdx: 0 | 1): GameState {
  const otherIdx: 0 | 1 = viewerIdx === 0 ? 1 : 0;
  const revealAll = state.phase === 'round_over' || state.phase === 'match_over';
  if (revealAll) return state;

  const maskPlayer = (p: PlayerState): PlayerState => ({
    ...p,
    hand: p.hand.map((_, i) => ({ id: `hidden_${i}`, type: 'leather' })),
    bonusTokens: p.bonusTokens.map((b) => ({ ...b, value: 0 })),
  });

  const players: [PlayerState, PlayerState] =
    otherIdx === 0
      ? [maskPlayer(state.players[0]), state.players[1]]
      : [state.players[0], maskPlayer(state.players[1])];

  return {
    ...state,
    players,
    deck: state.deck.map((_, i) => ({ id: `deck_${i}`, type: 'leather' })),
  };
}

function send(ws: WebSocket | null, payload: unknown) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoom(room: Room) {
  for (const idx of [0, 1] as const) {
    const ws = room.sockets[idx];
    if (!ws) continue;
    send(ws, {
      type: 'room_state',
      gameId: room.gameId,
      playerIndex: idx,
      playerNames: room.playerNames,
      playersConnected: [
        Boolean(room.sockets[0] && room.sockets[0].readyState === WebSocket.OPEN),
        Boolean(room.sockets[1] && room.sockets[1].readyState === WebSocket.OPEN),
      ],
      state: room.state ? sanitizeStateForPlayer(room.state, idx) : null,
    });
  }
}

const server = http.createServer((req, res) => {
  if (req.url === '/api/lan-ip') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ips: getLanIps() }));
    return;
  }
  if (req.url === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }
  res.writeHead(404);
  res.end('Not found');
});

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  let boundRoom: Room | null = null;
  let boundIdx: 0 | 1 | null = null;

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());

      if (msg.type === 'create_room') {
        const name = String(msg.playerName || 'Player 1').trim() || 'Player 1';
        const gameId = makeRoomCode();
        const token = makeToken();
        const room: Room = {
          gameId,
          playerNames: [name, null],
          playerTokens: [token, null],
          sockets: [ws, null],
          state: null,
        };
        rooms.set(gameId, room);
        boundRoom = room;
        boundIdx = 0;
        send(ws, { type: 'joined', gameId, playerIndex: 0, playerToken: token });
        broadcastRoom(room);
        return;
      }

      if (msg.type === 'join_room') {
        const gameId = String(msg.gameId || '').trim().toUpperCase();
        const room = rooms.get(gameId);
        if (!room) {
          send(ws, { type: 'error', message: `Room "${gameId}" not found.` });
          return;
        }

        // Reconnect by token
        if (msg.playerToken) {
          const existingIdx = room.playerTokens.indexOf(String(msg.playerToken));
          if (existingIdx === 0 || existingIdx === 1) {
            room.sockets[existingIdx] = ws;
            boundRoom = room;
            boundIdx = existingIdx;
            send(ws, {
              type: 'joined',
              gameId,
              playerIndex: existingIdx,
              playerToken: msg.playerToken,
            });
            broadcastRoom(room);
            return;
          }
        }

        if (room.playerTokens[1] !== null) {
          send(ws, { type: 'error', message: 'Room is already full.' });
          return;
        }

        const name = String(msg.playerName || 'Player 2').trim() || 'Player 2';
        const token = makeToken();
        room.playerNames[1] = name;
        room.playerTokens[1] = token;
        room.sockets[1] = ws;
        room.state = createNewGame('lan', [room.playerNames[0] || 'Player 1', name], 0);
        boundRoom = room;
        boundIdx = 1;

        send(ws, { type: 'joined', gameId, playerIndex: 1, playerToken: token });
        broadcastRoom(room);
        return;
      }

      if (msg.type === 'action') {
        const room = rooms.get(String(msg.gameId || '').toUpperCase());
        if (!room || !room.state) return;
        const idx = room.playerTokens.indexOf(String(msg.playerToken));
        if (idx !== 0 && idx !== 1) return;
        if (room.state.currentPlayer !== idx) {
          send(ws, { type: 'error', message: 'Not your turn.' });
          return;
        }
        room.state = applyAction(room.state, msg.action as GameAction);
        broadcastRoom(room);
        return;
      }

      if (msg.type === 'next_round') {
        const room = rooms.get(String(msg.gameId || '').toUpperCase());
        if (!room || !room.state || room.state.phase !== 'round_over') return;
        const idx = room.playerTokens.indexOf(String(msg.playerToken));
        if (idx !== 0 && idx !== 1) return;
        room.state = startNextRound(room.state);
        broadcastRoom(room);
        return;
      }

      if (msg.type === 'rematch') {
        const room = rooms.get(String(msg.gameId || '').toUpperCase());
        if (!room) return;
        const idx = room.playerTokens.indexOf(String(msg.playerToken));
        if (idx !== 0 && idx !== 1) return;
        room.state = createNewGame('lan', [
          room.playerNames[0] || 'Player 1',
          room.playerNames[1] || 'Player 2',
        ]);
        broadcastRoom(room);
        return;
      }
    } catch (err) {
      send(ws, {
        type: 'error',
        message: err instanceof Error ? err.message : 'Server error',
      });
    }
  });

  ws.on('close', () => {
    if (boundRoom && boundIdx !== null && boundRoom.sockets[boundIdx] === ws) {
      boundRoom.sockets[boundIdx] = null;
      broadcastRoom(boundRoom);
    }
  });
});

const PORT = Number(process.env.PORT || 3001);
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Jaipur LAN WebSocket server listening on http://0.0.0.0:${PORT}`);
});
