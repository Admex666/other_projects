import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Lobby from './components/Lobby';
import { chooseAIAction } from './game/ai';
import { CARD_LABELS, GOOD_LABELS, GOOD_TYPES, MAX_HAND_SIZE } from './game/constants';
import { applyAction, createNewGame, startNextRound, validateAction } from './game/engine';
import {
  isMuted,
  playCardSound,
  playRoundEndSound,
  playTokenSound,
  playTurnChime,
  setMuted,
} from './game/sound';
import {
  generateGameId,
  getUrlGameId,
  loadLanToken,
  loadLocalGame,
  saveLanToken,
  saveLocalGame,
  setUrlGameId,
} from './game/storage';
import type { Card, GameAction, GameMode, GameState, GoodType, PlayerState } from './game/types';

interface FlyItem {
  id: string;
  src: string;
  from: { left: number; top: number; width: number; height: number };
  dx: number;
  dy: number;
  active: boolean;
  isToken?: boolean;
}

const GOOD_ORDER: Record<string, number> = {
  diamonds: 0,
  gold: 1,
  silver: 2,
  cloth: 3,
  spice: 4,
  leather: 5,
  camel: 6,
};

function sortCards(cards: Card[]): Card[] {
  return [...cards].sort((a, b) => GOOD_ORDER[a.type] - GOOD_ORDER[b.type]);
}

function visibleGoodsPoints(p: PlayerState): number {
  return p.goodsTokens.reduce((sum, t) => sum + t.value, 0);
}

function getWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export default function App() {
  const [gameId, setGameId] = useState<string | null>(() => getUrlGameId());
  const [state, setState] = useState<GameState | null>(() => {
    const id = getUrlGameId();
    return id ? loadLocalGame(id) : null;
  });

  const [selectedMarketIds, setSelectedMarketIds] = useState<string[]>([]);
  const [selectedHandIds, setSelectedHandIds] = useState<string[]>([]);
  const [tradeCamelCount, setTradeCamelCount] = useState<number>(0);
  const [hotseatHidden, setHotseatHidden] = useState<boolean>(false);
  const [muted, setMutedState] = useState<boolean>(() => isMuted());
  const [turnBanner, setTurnBanner] = useState<string | null>(null);
  const [flyItems, setFlyItems] = useState<FlyItem[]>([]);
  const [newCardIds, setNewCardIds] = useState<Set<string>>(new Set());

  const prevStateRef = useRef<GameState | null>(null);
  const prevTurnKeyRef = useRef<string>('');
  const prevCardRectsRef = useRef<Map<string, DOMRect>>(new Map());
  const prevZoneRectsRef = useRef<Map<string, DOMRect>>(new Map());

  // LAN WebSocket state
  const wsRef = useRef<WebSocket | null>(null);
  const [lanPlayerIndex, setLanPlayerIndex] = useState<0 | 1 | null>(null);
  const [lanToken, setLanToken] = useState<string | null>(null);
  const [lanWaiting, setLanWaiting] = useState<{ gameId: string; playerName: string } | null>(null);
  const [lanError, setLanError] = useState<string | null>(null);
  const [lanConnected, setLanConnected] = useState<boolean>(false);
  const [opponentConnected, setOpponentConnected] = useState<boolean>(true);

  const clearSelection = useCallback(() => {
    setSelectedMarketIds([]);
    setSelectedHandIds([]);
    setTradeCamelCount(0);
  }, []);

  const connectLanSocket = useCallback(
    (onOpenMsg: (ws: WebSocket) => void) => {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setLanError(null);
      const ws = new WebSocket(getWsUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        setLanConnected(true);
        onOpenMsg(ws);
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.type === 'error') {
          setLanError(msg.message || 'Connection error');
          return;
        }
        if (msg.type === 'joined') {
          setGameId(msg.gameId);
          setUrlGameId(msg.gameId);
          setLanPlayerIndex(msg.playerIndex);
          setLanToken(msg.playerToken);
          saveLanToken(msg.gameId, msg.playerToken);
          return;
        }
        if (msg.type === 'room_state') {
          const otherIdx = msg.playerIndex === 0 ? 1 : 0;
          setOpponentConnected(Boolean(msg.playersConnected?.[otherIdx]));
          if (msg.state) {
            setLanWaiting(null);
            setState(msg.state as GameState);
            clearSelection();
          } else {
            setLanWaiting({
              gameId: msg.gameId,
              playerName: msg.playerNames?.[0] || 'Player 1',
            });
          }
        }
      };

      ws.onclose = () => {
        setLanConnected(false);
      };

      ws.onerror = () => {
        setLanError('Could not connect to Local Wi-Fi server. Make sure "npm run dev" is running.');
      };
    },
    [clearSelection],
  );

  // Auto-reconnect LAN game on page refresh if ?game_id=... has a saved LAN token
  useEffect(() => {
    if (!gameId || state) return;
    const savedToken = loadLanToken(gameId);
    if (!savedToken) return;
    connectLanSocket((ws) => {
      ws.send(
        JSON.stringify({
          type: 'join_room',
          gameId,
          playerToken: savedToken,
        }),
      );
    });
  }, [gameId, state, connectLanSocket]);

  // Persist local (ai / hotseat) state to localStorage whenever it changes
  useEffect(() => {
    if (state && gameId && state.mode !== 'lan') {
      saveLocalGame(gameId, state);
    }
  }, [state, gameId]);

  // Trigger AI turn
  useEffect(() => {
    if (!state || state.phase !== 'playing' || state.mode !== 'ai' || state.currentPlayer !== 1) {
      return;
    }
    const timer = window.setTimeout(() => {
      const action = chooseAIAction(state);
      setState((prev) => (prev ? applyAction(prev, action) : prev));
    }, 650);
    return () => window.clearTimeout(timer);
  }, [state]);

  const handleStartLocal = (mode: Exclude<GameMode, 'lan'>, names: [string, string]) => {
    const id = generateGameId();
    const newState = createNewGame(mode, names);
    setGameId(id);
    setUrlGameId(id);
    saveLocalGame(id, newState);
    setState(newState);
    clearSelection();
    setHotseatHidden(mode === 'hotseat');
  };

  const handleCreateLan = (playerName: string) => {
    connectLanSocket((ws) => {
      ws.send(JSON.stringify({ type: 'create_room', playerName }));
    });
  };

  const handleJoinLan = (roomCode: string, playerName: string) => {
    const savedToken = loadLanToken(roomCode);
    connectLanSocket((ws) => {
      ws.send(
        JSON.stringify({
          type: 'join_room',
          gameId: roomCode,
          playerName,
          playerToken: savedToken ?? undefined,
        }),
      );
    });
  };

  const handleReturnToMenu = () => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setUrlGameId(null);
    setGameId(null);
    setState(null);
    setLanWaiting(null);
    setLanPlayerIndex(null);
    setLanToken(null);
    setLanError(null);
    clearSelection();
    setHotseatHidden(false);
  };

  const viewingPlayerIdx: 0 | 1 =
    state?.mode === 'lan'
      ? (lanPlayerIndex ?? 0)
      : state?.mode === 'hotseat'
        ? state.currentPlayer
        : 0;

  const viewingPlayer = state ? state.players[viewingPlayerIdx] : null;
  const opponentIdx: 0 | 1 = viewingPlayerIdx === 0 ? 1 : 0;
  const opponent = state ? state.players[opponentIdx] : null;

  const isHumanTurn = Boolean(
    state &&
      state.phase === 'playing' &&
      (state.mode === 'hotseat' ||
        (state.mode === 'ai' && state.currentPlayer === 0) ||
        (state.mode === 'lan' && state.currentPlayer === lanPlayerIndex)),
  );

  const selectedMarketGoods = useMemo(
    () =>
      state
        ? selectedMarketIds
            .map((id) => state.market.find((c) => c.id === id))
            .filter((c): c is Card => Boolean(c && c.type !== 'camel'))
        : [],
    [selectedMarketIds, state],
  );

  const selectedHandCards = useMemo(
    () =>
      viewingPlayer
        ? selectedHandIds
            .map((id) => viewingPlayer.hand.find((c) => c.id === id))
            .filter((c): c is Card => Boolean(c))
        : [],
    [selectedHandIds, viewingPlayer],
  );

  const sellGoodType: GoodType | null = useMemo(() => {
    if (selectedHandCards.length === 0) return null;
    const first = selectedHandCards[0].type;
    if (first === 'camel') return null;
    return selectedHandCards.every((c) => c.type === first) ? (first as GoodType) : null;
  }, [selectedHandCards]);

  const sortedHand = useMemo(
    () => (viewingPlayer ? sortCards(viewingPlayer.hand) : []),
    [viewingPlayer],
  );

  // Turn banner & sound notification
  useEffect(() => {
    if (!state || !viewingPlayer) return;
    if (state.phase === 'round_over' || state.phase === 'match_over') {
      playRoundEndSound();
      return;
    }
    if (state.phase !== 'playing') return;

    const turnKey = `${state.roundNumber}-${state.currentPlayer}-${hotseatHidden}`;
    if (turnKey !== prevTurnKeyRef.current) {
      prevTurnKeyRef.current = turnKey;
      if (isHumanTurn && !hotseatHidden) {
        playTurnChime();
        const label =
          state.mode === 'hotseat' ? `${viewingPlayer.name}'s Turn!` : 'Your Turn!';
        setTurnBanner(label);
        const timer = window.setTimeout(() => setTurnBanner(null), 1800);
        return () => window.clearTimeout(timer);
      }
    }
  }, [state, viewingPlayer, isHumanTurn, hotseatHidden]);

  // Flying cards & tokens + enter animations on state diff
  useLayoutEffect(() => {
    if (!state || !viewingPlayer || !opponent) {
      prevStateRef.current = state;
      return;
    }

    const prev = prevStateRef.current;
    const nextZoneRects = new Map<string, DOMRect>();
    document.querySelectorAll<HTMLElement>('[data-zone]').forEach((el) => {
      const key = el.dataset.zone;
      if (key) nextZoneRects.set(key, el.getBoundingClientRect());
    });

    if (prev && prev.roundNumber === state.roundNumber && prev !== state) {
      const oldRects = prevCardRectsRef.current;
      const oldZones = prevZoneRectsRef.current;
      const spawned: FlyItem[] = [];
      const entered = new Set<string>();

      const prevMarketIds = new Set(prev.market.map((c) => c.id));
      const currMarketIds = new Set(state.market.map((c) => c.id));
      const prevMyHandIds = new Set(prev.players[viewingPlayerIdx].hand.map((c) => c.id));
      const currMyHandIds = new Set(viewingPlayer.hand.map((c) => c.id));

      for (const c of state.market) {
        if (!prevMarketIds.has(c.id)) entered.add(c.id);
      }
      for (const c of viewingPlayer.hand) {
        if (!prevMyHandIds.has(c.id)) entered.add(c.id);
      }
      setNewCardIds(entered);

      const pushFly = (
        id: string,
        src: string,
        fromRect: DOMRect | undefined,
        toRect: DOMRect | undefined,
        isToken = false,
      ) => {
        if (!fromRect || !toRect) return;
        const dx = toRect.left + toRect.width / 2 - (fromRect.left + fromRect.width / 2);
        const dy = toRect.top + toRect.height / 2 - (fromRect.top + fromRect.height / 2);
        if (Math.hypot(dx, dy) < 10) return;
        spawned.push({
          id: `${id}_${Date.now()}_${Math.random()}`,
          src,
          from: {
            left: fromRect.left,
            top: fromRect.top,
            width: isToken ? 36 : fromRect.width,
            height: isToken ? 36 : fromRect.height,
          },
          dx,
          dy,
          active: false,
          isToken,
        });
      };

      // Cards leaving Market -> Hand / Herd / Opp Hand / Opp Herd
      for (const c of prev.market) {
        if (currMarketIds.has(c.id)) continue;
        const fromRect = oldRects.get(c.id);
        if (currMyHandIds.has(c.id)) {
          pushFly(c.id, `/cards/${c.type}.png`, fromRect, nextZoneRects.get('hand'));
        } else if (viewingPlayer.herd.some((h) => h.id === c.id)) {
          pushFly(c.id, `/cards/${c.type}.png`, fromRect, nextZoneRects.get('herd'));
        } else if (opponent.herd.some((h) => h.id === c.id)) {
          pushFly(c.id, `/cards/${c.type}.png`, fromRect, nextZoneRects.get('opp-herd'));
        } else {
          pushFly(c.id, `/cards/${c.type}.png`, fromRect, nextZoneRects.get('opp-hand'));
        }
      }

      // Cards leaving My Hand -> Market / Discard
      for (const c of prev.players[viewingPlayerIdx].hand) {
        if (currMyHandIds.has(c.id)) continue;
        const fromRect = oldRects.get(c.id);
        if (currMarketIds.has(c.id)) {
          pushFly(c.id, `/cards/${c.type}.png`, fromRect, nextZoneRects.get('market'));
        } else if (state.discard.some((d) => d.id === c.id)) {
          pushFly(c.id, `/cards/${c.type}.png`, fromRect, nextZoneRects.get('discard'));
        }
      }

      // Tokens sold -> Player or Opponent rupees
      let soldTokens = false;
      for (const good of GOOD_TYPES) {
        const prevPile = prev.goodsTokens[good];
        const currPile = state.goodsTokens[good];
        if (currPile.length < prevPile.length) {
          soldTokens = true;
          const buyerIsMe =
            viewingPlayer.goodsTokens.length > prev.players[viewingPlayerIdx].goodsTokens.length;
          const targetZone = buyerIsMe
            ? nextZoneRects.get('player-rupees')
            : nextZoneRects.get('opp-rupees');
          const fromZone = oldZones.get(`tokens-${good}`);
          const topVal = prevPile[0]?.value ?? 5;
          pushFly(`tok_${good}`, `/tokens/${good}_${topVal}.png`, fromZone, targetZone, true);
        }
      }

      if (soldTokens) {
        playTokenSound();
      } else if (spawned.length > 0 || entered.size > 0) {
        playCardSound();
      }

      if (spawned.length > 0) {
        setFlyItems(spawned);
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            setFlyItems((items) => items.map((it) => ({ ...it, active: true })));
          });
        });
        window.setTimeout(() => setFlyItems([]), 460);
      }
    }

    // Snapshot current card & zone rects for the next transition
    const nextCardRects = new Map<string, DOMRect>();
    document.querySelectorAll<HTMLElement>('[data-card-id]').forEach((el) => {
      const id = el.dataset.cardId;
      if (id) nextCardRects.set(id, el.getBoundingClientRect());
    });
    prevCardRectsRef.current = nextCardRects;
    prevZoneRectsRef.current = nextZoneRects;
    prevStateRef.current = state;
  }, [state, viewingPlayer, opponent, viewingPlayerIdx]);

  if (!state || !viewingPlayer || !opponent) {
    return (
      <Lobby
        initialJoinCode={gameId}
        lanError={lanError}
        waitingRoom={lanWaiting}
        onStartLocal={handleStartLocal}
        onCreateLan={handleCreateLan}
        onJoinLan={handleJoinLan}
        onCancelLan={handleReturnToMenu}
      />
    );
  }

  const dispatchAction = (action: GameAction) => {
    if (state.mode === 'lan') {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && gameId && lanToken) {
        wsRef.current.send(
          JSON.stringify({ type: 'action', gameId, playerToken: lanToken, action }),
        );
        clearSelection();
      }
      return;
    }
    setState((prev) => (prev ? applyAction(prev, action) : prev));
    clearSelection();
    if (state.mode === 'hotseat') {
      setHotseatHidden(true);
    }
  };

  const handleNextRound = () => {
    if (state.mode === 'lan') {
      wsRef.current?.send(
        JSON.stringify({ type: 'next_round', gameId, playerToken: lanToken }),
      );
      return;
    }
    setState((prev) => (prev ? startNextRound(prev) : prev));
    clearSelection();
    setHotseatHidden(state.mode === 'hotseat');
  };

  const handleRematch = () => {
    if (state.mode === 'lan') {
      wsRef.current?.send(
        JSON.stringify({ type: 'rematch', gameId, playerToken: lanToken }),
      );
      return;
    }
    const newId = generateGameId();
    const fresh = createNewGame(state.mode, [state.players[0].name, state.players[1].name]);
    setGameId(newId);
    setUrlGameId(newId);
    saveLocalGame(newId, fresh);
    setState(fresh);
    clearSelection();
    setHotseatHidden(state.mode === 'hotseat');
  };

  const toggleMarketCard = (card: Card) => {
    if (!isHumanTurn) return;
    if (card.type === 'camel') {
      const camelIds = state.market.filter((c) => c.type === 'camel').map((c) => c.id);
      const alreadyAllCamels =
        selectedMarketIds.length === camelIds.length &&
        camelIds.every((id) => selectedMarketIds.includes(id));
      setSelectedMarketIds(alreadyAllCamels ? [] : camelIds);
      return;
    }
    const withoutCamels = selectedMarketIds.filter(
      (id) => state.market.find((c) => c.id === id)?.type !== 'camel',
    );
    if (withoutCamels.includes(card.id)) {
      setSelectedMarketIds(withoutCamels.filter((id) => id !== card.id));
    } else {
      setSelectedMarketIds([...withoutCamels, card.id]);
    }
  };

  const toggleHandCard = (cardId: string) => {
    if (!isHumanTurn || hotseatHidden) return;
    setSelectedHandIds((prev) =>
      prev.includes(cardId) ? prev.filter((id) => id !== cardId) : [...prev, cardId],
    );
  };

  const takeSingleAction: GameAction | null =
    selectedMarketGoods.length === 1 && selectedMarketIds.length === 1
      ? { type: 'take_single', marketCardId: selectedMarketGoods[0].id }
      : null;

  const takeCamelsAction: GameAction = { type: 'take_camels' };

  const tradeAction: GameAction | null =
    selectedMarketGoods.length >= 2
      ? {
          type: 'trade',
          marketCardIds: selectedMarketGoods.map((c) => c.id),
          handCardIds: selectedHandIds,
          herdCamelCount: tradeCamelCount,
        }
      : null;

  const sellAction: GameAction | null =
    sellGoodType && selectedMarketIds.length === 0 && tradeCamelCount === 0
      ? { type: 'sell', good: sellGoodType, cardIds: selectedHandIds }
      : null;

  const canTakeSingle =
    isHumanTurn && takeSingleAction !== null && validateAction(state, takeSingleAction).valid;
  const canTakeCamels = isHumanTurn && validateAction(state, takeCamelsAction).valid;
  const tradeValidation = tradeAction ? validateAction(state, tradeAction) : null;
  const canTrade = isHumanTurn && Boolean(tradeValidation?.valid);
  const sellValidation = sellAction ? validateAction(state, sellAction) : null;
  const canSell = isHumanTurn && Boolean(sellValidation?.valid);

  let hintMessage = '';
  if (!isHumanTurn) {
    hintMessage =
      state.mode === 'lan'
        ? `Waiting for ${opponent.name}...`
        : 'Opponent is thinking...';
  } else if (selectedMarketGoods.length === 1 && viewingPlayer.hand.length >= MAX_HAND_SIZE) {
    hintMessage = 'Hand is full (7 cards) — trade or sell instead.';
  } else if (tradeAction && tradeValidation && !tradeValidation.valid) {
    hintMessage = tradeValidation.reason ?? '';
  } else if (sellAction && sellValidation && !sellValidation.valid) {
    hintMessage = sellValidation.reason ?? '';
  } else if (selectedHandCards.length > 0 && !sellGoodType && selectedMarketGoods.length === 0) {
    hintMessage = 'To sell, select cards of only one good type.';
  }

  const marketCamelsCount = state.market.filter((c) => c.type === 'camel').length;
  const topDiscard = state.discard[state.discard.length - 1];

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <h1>JAIPUR</h1>
          <span className="round-pill">Round {state.roundNumber}</span>
          {gameId && <span className="id-pill">ID: {gameId}</span>}
          {state.mode === 'lan' && (
            <span className={`conn-pill ${lanConnected && opponentConnected ? 'ok' : 'warn'}`}>
              {!lanConnected
                ? 'Reconnecting...'
                : opponentConnected
                  ? 'Wi-Fi Connected'
                  : 'Opponent Offline'}
            </span>
          )}
        </div>

        <div className="action-log">{state.lastActionLog}</div>

        <div className="controls-group">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              const next = !muted;
              setMuted(next);
              setMutedState(next);
            }}
            title={muted ? 'Unmute sounds' : 'Mute sounds'}
          >
            {muted ? '🔇 Muted' : '🔊 Sound'}
          </button>
          <button type="button" className="btn btn-ghost" onClick={handleReturnToMenu}>
            Main Menu
          </button>
          <button type="button" className="btn btn-primary" onClick={handleRematch}>
            New Match
          </button>
        </div>
      </header>

      {/* Opponent Bar */}
      <section className={`player-bar ${state.currentPlayer === opponentIdx ? 'active-turn' : ''}`}>
        <div className="player-meta">
          <span className="player-name">{opponent.name}</span>
          {state.currentPlayer === opponentIdx && state.phase === 'playing' && (
            <span className="turn-badge">Turn</span>
          )}
          <span className="seals-row" title="Seals of Excellence">
            {Array.from({ length: opponent.seals }).map((_, i) => (
              <img key={i} src="/tokens/seal.png" alt="Seal" />
            ))}
            {opponent.seals === 0 && <span className="token-empty">0 seals</span>}
          </span>
          <span className="stat-chip" data-zone="opp-rupees">
            <img src="/tokens/rupees.png" alt="Rupees" />
            {visibleGoodsPoints(opponent)}
            {opponent.bonusTokens.length > 0 ? ` + ${opponent.bonusTokens.length} bonus` : ''}
          </span>
          <span className="stat-chip" data-zone="opp-herd">
            <img src="/cards/camel_rotated.png" alt="Camels" />
            {opponent.herd.length} camels
          </span>
        </div>

        <div className="mini-cards" data-zone="opp-hand" title={`${opponent.hand.length} cards in hand`}>
          {opponent.hand.map((c) => (
            <img key={c.id} className="mini-card" src="/cards/back.png" alt="Card back" />
          ))}
        </div>
      </section>

      {/* Center Table: Tokens + Market */}
      <main className="table-grid">
        <aside className="tokens-panel">
          <h2 className="panel-title">Goods Tokens</h2>
          {GOOD_TYPES.map((good) => {
            const pile = state.goodsTokens[good];
            return (
              <div key={good} className="token-row">
                <span className="token-row-label">{GOOD_LABELS[good]}</span>
                <div className="token-stack" data-zone={`tokens-${good}`}>
                  {pile.length === 0 ? (
                    <span className="token-empty">Empty</span>
                  ) : (
                    pile.map((t) => (
                      <img
                        key={t.id}
                        className="token-img"
                        src={`/tokens/${t.good}_${t.value}.png`}
                        alt={`${GOOD_LABELS[t.good]} ${t.value}`}
                        title={`${GOOD_LABELS[t.good]}: ${t.value} rupees`}
                      />
                    ))
                  )}
                </div>
              </div>
            );
          })}

          <div className="bonus-row">
            {([3, 4, 5] as const).map((tier) => (
              <div key={tier} className="bonus-pile" title={`${tier}-card sale bonus`}>
                <img src={`/tokens/bonus_${tier}.png`} alt={`${tier}+ bonus`} />
                <span>×{state.bonusTokens[tier].length}</span>
              </div>
            ))}
            <div className="bonus-pile" title="Camel bonus (5 rupees)">
              <img src="/tokens/camel_5.png" alt="Camel 5" />
            </div>
          </div>
        </aside>

        <section className="market-panel">
          <div className="market-row">
            <div className="pile-box">
              <img className="card-static" src="/cards/back.png" alt="Deck" />
              <span className="pile-label">Deck: {state.deck.length}</span>
            </div>

            <div className="market-cards" data-zone="market">
              {state.market.map((card) => {
                const isSelected = selectedMarketIds.includes(card.id);
                const isNew = newCardIds.has(card.id);
                return (
                  <button
                    key={card.id}
                    type="button"
                    data-card-id={card.id}
                    className={`card-btn ${isSelected ? 'selected' : ''} ${isNew ? 'card-enter' : ''}`}
                    onClick={() => toggleMarketCard(card)}
                    title={CARD_LABELS[card.type]}
                  >
                    <img src={`/cards/${card.type}.png`} alt={CARD_LABELS[card.type]} />
                  </button>
                );
              })}
            </div>

            <div className="pile-box" data-zone="discard">
              {topDiscard ? (
                <img
                  className="card-static"
                  src={`/cards/${topDiscard.type}.png`}
                  alt={CARD_LABELS[topDiscard.type]}
                />
              ) : (
                <div className="empty-slot">Discard</div>
              )}
              <span className="pile-label">Discard: {state.discard.length}</span>
            </div>
          </div>
        </section>
      </main>

      {/* Active / Bottom Player Area */}
      <section className={`my-area ${isHumanTurn ? 'active-turn' : ''}`}>
        <div className="player-meta">
          <span className="player-name">{viewingPlayer.name} (You)</span>
          {isHumanTurn && <span className="turn-badge">Your Turn</span>}
          <span className="seals-row">
            {Array.from({ length: viewingPlayer.seals }).map((_, i) => (
              <img key={i} src="/tokens/seal.png" alt="Seal" />
            ))}
            {viewingPlayer.seals === 0 && <span className="token-empty">0 seals</span>}
          </span>
          <span className="stat-chip" data-zone="player-rupees">
            <img src="/tokens/rupees.png" alt="Rupees" />
            {visibleGoodsPoints(viewingPlayer) +
              viewingPlayer.bonusTokens.reduce((s, t) => s + t.value, 0)}{' '}
            rupees
          </span>
          {viewingPlayer.bonusTokens.length > 0 && (
            <span className="earned-bonuses" title="Earned bonus tokens">
              {viewingPlayer.bonusTokens.map((b) => (
                <span key={b.id} className="earned-bonus-chip token-pop">
                  <img src={`/tokens/bonus_${b.tier}.png`} alt={`${b.tier}+ bonus`} />
                  <span>+{b.value}</span>
                </span>
              ))}
            </span>
          )}
          <span className="stat-chip">
            Hand: {viewingPlayer.hand.length}/{MAX_HAND_SIZE}
          </span>
        </div>

        <div className="hand-and-herd">
          <div className="hand-cards" data-zone="hand">
            {sortedHand.length === 0 ? (
              <span className="token-empty">Your hand is empty</span>
            ) : (
              sortedHand.map((card) => {
                const isSelected = selectedHandIds.includes(card.id);
                const isNew = newCardIds.has(card.id);
                return (
                  <button
                    key={card.id}
                    type="button"
                    data-card-id={card.id}
                    className={`card-btn ${isSelected ? 'selected' : ''} ${isNew ? 'card-enter' : ''}`}
                    onClick={() => toggleHandCard(card.id)}
                    title={CARD_LABELS[card.type]}
                  >
                    <img src={`/cards/${card.type}.png`} alt={CARD_LABELS[card.type]} />
                  </button>
                );
              })
            )}
          </div>

          <div className="herd-box" data-zone="herd">
            <img
              src="/cards/camel_rotated.png"
              alt="Herd"
              style={{ width: 64, height: 46, borderRadius: 6 }}
            />
            <div className="herd-controls">
              <strong>Herd: {viewingPlayer.herd.length} camels</strong>
              <div className="stepper">
                <span>Use in trade:</span>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={!isHumanTurn || tradeCamelCount <= 0}
                  onClick={() => setTradeCamelCount((c) => Math.max(0, c - 1))}
                >
                  −
                </button>
                <strong>{tradeCamelCount}</strong>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={!isHumanTurn || tradeCamelCount >= viewingPlayer.herd.length}
                  onClick={() =>
                    setTradeCamelCount((c) => Math.min(viewingPlayer.herd.length, c + 1))
                  }
                >
                  +
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="action-bar">
          <button
            type="button"
            className="btn btn-teal"
            disabled={!canTakeSingle}
            onClick={() => takeSingleAction && dispatchAction(takeSingleAction)}
          >
            Take 1 Good
          </button>

          <button
            type="button"
            className="btn btn-gold"
            disabled={!canTakeCamels}
            onClick={() => dispatchAction(takeCamelsAction)}
          >
            Take All Camels ({marketCamelsCount})
          </button>

          <button
            type="button"
            className="btn btn-teal"
            disabled={!canTrade}
            onClick={() => tradeAction && dispatchAction(tradeAction)}
          >
            Trade ({selectedMarketGoods.length} ↔ {selectedHandIds.length + tradeCamelCount})
          </button>

          <button
            type="button"
            className="btn btn-primary"
            disabled={!canSell}
            onClick={() => sellAction && dispatchAction(sellAction)}
          >
            Sell {sellGoodType ? `${selectedHandIds.length} ${GOOD_LABELS[sellGoodType]}` : ''}
          </button>

          {(selectedMarketIds.length > 0 || selectedHandIds.length > 0 || tradeCamelCount > 0) && (
            <button type="button" className="btn btn-ghost" onClick={clearSelection}>
              Clear
            </button>
          )}

          {hintMessage && <span className="error-hint">{hintMessage}</span>}
        </div>
      </section>

      {/* Full-Screen Hotseat Turn Curtain */}
      {state.mode === 'hotseat' && state.phase === 'playing' && hotseatHidden && (
        <div className="hotseat-curtain">
          <div className="hotseat-curtain-card">
            <span className="turn-badge">Next Turn</span>
            <h2>Pass the device to {viewingPlayer.name}</h2>
            <p>{state.lastActionLog}</p>
            <button
              type="button"
              className="btn btn-gold btn-lg"
              onClick={() => setHotseatHidden(false)}
            >
              Show {viewingPlayer.name}&apos;s Cards
            </button>
          </div>
        </div>
      )}

      {/* Round / Match Summary Modal */}
      {state.roundSummary && (state.phase === 'round_over' || state.phase === 'match_over') && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <h2>
              {state.phase === 'match_over'
                ? `${state.players[state.matchWinner!].name} Wins the Match!`
                : `Round ${state.roundSummary.roundNumber} Complete`}
            </h2>
            <p>
              {state.roundSummary.reason === 'three_piles_empty'
                ? 'Three goods token piles were depleted.'
                : 'The draw deck ran out of cards.'}{' '}
              {state.roundSummary.winnerId !== null
                ? `${state.players[state.roundSummary.winnerId].name} earns a Seal of Excellence!`
                : 'The round ended in an exact tie!'}
            </p>

            <table className="score-table">
              <thead>
                <tr>
                  <th>Category</th>
                  <th>{state.players[0].name}</th>
                  <th>{state.players[1].name}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Goods Tokens</td>
                  <td>{state.roundSummary.scores[0].goodsPoints}</td>
                  <td>{state.roundSummary.scores[1].goodsPoints}</td>
                </tr>
                <tr>
                  <td>Bonus Tokens</td>
                  <td>{state.roundSummary.scores[0].bonusPoints}</td>
                  <td>{state.roundSummary.scores[1].bonusPoints}</td>
                </tr>
                <tr>
                  <td>
                    Camel Bonus ({state.roundSummary.scores[0].herdCount} vs{' '}
                    {state.roundSummary.scores[1].herdCount})
                  </td>
                  <td>{state.roundSummary.scores[0].camelPoints}</td>
                  <td>{state.roundSummary.scores[1].camelPoints}</td>
                </tr>
                <tr className="total-row">
                  <td>Total Rupees</td>
                  <td>{state.roundSummary.scores[0].totalPoints}</td>
                  <td>{state.roundSummary.scores[1].totalPoints}</td>
                </tr>
                <tr>
                  <td>Seals of Excellence</td>
                  <td>{state.players[0].seals} / 2</td>
                  <td>{state.players[1].seals} / 2</td>
                </tr>
              </tbody>
            </table>

            {state.phase === 'round_over' ? (
              <button type="button" className="btn btn-primary" onClick={handleNextRound}>
                Start Round {state.roundNumber + 1}
              </button>
            ) : (
              <div style={{ display: 'flex', gap: 10 }}>
                <button type="button" className="btn btn-primary" onClick={handleRematch}>
                  Play New Match
                </button>
                <button type="button" className="btn btn-ghost" onClick={handleReturnToMenu}>
                  Main Menu
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      {/* Turn Notification Banner */}
      {turnBanner && <div className="turn-banner-fx">{turnBanner}</div>}

      {/* Flying Cards & Tokens Overlay */}
      {flyItems.length > 0 && (
        <div className="fly-fx-layer" aria-hidden="true">
          {flyItems.map((item) => (
            <img
              key={item.id}
              src={item.src}
              alt=""
              className={`fly-item ${item.isToken ? 'is-token' : ''}`}
              style={{
                left: item.from.left,
                top: item.from.top,
                width: item.from.width,
                height: item.from.height,
                transform: item.active
                  ? `translate(${item.dx}px, ${item.dy}px) scale(${item.isToken ? 0.75 : 0.9})`
                  : 'translate(0, 0) scale(1)',
                opacity: item.active ? 0.15 : 1,
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
