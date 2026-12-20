import type { GameState } from './types';

const PREFIX = 'jaipur_local_game_';
const LAN_TOKEN_PREFIX = 'jaipur_lan_token_';

export function generateGameId(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let id = '';
  for (let i = 0; i < 4; i++) {
    id += chars[Math.floor(Math.random() * chars.length)];
  }
  return id;
}

export function getUrlGameId(): string | null {
  const params = new URLSearchParams(window.location.search);
  const val = params.get('game_id');
  return val ? val.trim().toUpperCase() : null;
}

export function setUrlGameId(gameId: string | null): void {
  const url = new URL(window.location.href);
  if (gameId) {
    url.searchParams.set('game_id', gameId);
  } else {
    url.searchParams.delete('game_id');
  }
  window.history.replaceState({}, '', url.toString());
}

export function saveLocalGame(gameId: string, state: GameState): void {
  try {
    window.localStorage.setItem(PREFIX + gameId, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalGame(gameId: string): GameState | null {
  try {
    const raw = window.localStorage.getItem(PREFIX + gameId);
    if (!raw) return null;
    return JSON.parse(raw) as GameState;
  } catch {
    return null;
  }
}

export function saveLanToken(gameId: string, token: string): void {
  try {
    window.localStorage.setItem(LAN_TOKEN_PREFIX + gameId, token);
  } catch {
    // Ignore
  }
}

export function loadLanToken(gameId: string): string | null {
  try {
    return window.localStorage.getItem(LAN_TOKEN_PREFIX + gameId);
  } catch {
    return null;
  }
}
