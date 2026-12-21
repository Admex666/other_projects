import {
  BONUS_TOKEN_VALUES,
  CARD_COUNTS,
  CARD_LABELS,
  EXPENSIVE_GOODS,
  GOOD_LABELS,
  GOOD_TYPES,
  GOODS_TOKEN_VALUES,
  MARKET_SIZE,
  MAX_HAND_SIZE,
  SEALS_TO_WIN,
} from './constants';
import type {
  ActionValidation,
  BonusToken,
  Card,
  CardType,
  GameAction,
  GameMode,
  GameState,
  GoodsToken,
  GoodType,
  PlayerState,
  RoundSummary,
} from './types';

export type Rng = () => number;

export function shuffle<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function createGoodsTokens(): Record<GoodType, GoodsToken[]> {
  const result = {} as Record<GoodType, GoodsToken[]>;
  for (const good of GOOD_TYPES) {
    result[good] = GOODS_TOKEN_VALUES[good].map((value, idx) => ({
      id: `${good}_${idx}_${value}`,
      good,
      value,
    }));
  }
  return result;
}

function createBonusTokens(rng: Rng): Record<3 | 4 | 5, BonusToken[]> {
  return {
    3: shuffle(
      BONUS_TOKEN_VALUES[3].map((value, idx) => ({ id: `b3_${idx}`, tier: 3 as const, value })),
      rng,
    ),
    4: shuffle(
      BONUS_TOKEN_VALUES[4].map((value, idx) => ({ id: `b4_${idx}`, tier: 4 as const, value })),
      rng,
    ),
    5: shuffle(
      BONUS_TOKEN_VALUES[5].map((value, idx) => ({ id: `b5_${idx}`, tier: 5 as const, value })),
      rng,
    ),
  };
}

function createDeck(): Card[] {
  const cards: Card[] = [];
  let seq = 1;
  for (const [type, count] of Object.entries(CARD_COUNTS) as [CardType, number][]) {
    for (let i = 0; i < count; i++) {
      cards.push({ id: `c_${seq++}_${type}`, type });
    }
  }
  return cards;
}

function setupRoundBoard(
  players: [PlayerState, PlayerState],
  mode: GameMode,
  roundNumber: number,
  startingPlayer: 0 | 1,
  rng: Rng,
): GameState {
  const allCards = createDeck();
  const initialCamels: Card[] = [];
  const remaining: Card[] = [];

  for (const card of allCards) {
    if (card.type === 'camel' && initialCamels.length < 3) {
      initialCamels.push(card);
    } else {
      remaining.push(card);
    }
  }

  const deck = shuffle(remaining, rng);
  const p0Cards = deck.splice(0, 5);
  const p1Cards = deck.splice(0, 5);
  const marketAdditions = deck.splice(0, 2);
  const market = [...initialCamels, ...marketAdditions];

  const resetPlayer = (p: PlayerState, dealt: Card[]): PlayerState => ({
    ...p,
    hand: dealt.filter((c) => c.type !== 'camel'),
    herd: dealt.filter((c) => c.type === 'camel'),
    goodsTokens: [],
    bonusTokens: [],
    hasCamelToken: false,
  });

  return {
    mode,
    roundNumber,
    phase: 'playing',
    currentPlayer: startingPlayer,
    startingPlayer,
    players: [resetPlayer(players[0], p0Cards), resetPlayer(players[1], p1Cards)],
    market,
    deck,
    discard: [],
    goodsTokens: createGoodsTokens(),
    bonusTokens: createBonusTokens(rng),
    camelTokenAvailable: true,
    lastActionLog: `Round ${roundNumber} started.`,
    roundSummary: null,
    matchWinner: null,
  };
}

export function createNewGame(
  mode: GameMode,
  playerNames: [string, string] = ['Player 1', mode === 'ai' ? 'Maharaja AI' : 'Player 2'],
  startingPlayer: 0 | 1 = 0,
  rng: Rng = Math.random,
): GameState {
  const basePlayers: [PlayerState, PlayerState] = [
    {
      id: 0,
      name: playerNames[0],
      isAI: false,
      hand: [],
      herd: [],
      goodsTokens: [],
      bonusTokens: [],
      hasCamelToken: false,
      seals: 0,
    },
    {
      id: 1,
      name: playerNames[1],
      isAI: mode === 'ai',
      hand: [],
      herd: [],
      goodsTokens: [],
      bonusTokens: [],
      hasCamelToken: false,
      seals: 0,
    },
  ];

  return setupRoundBoard(basePlayers, mode, 1, startingPlayer, rng);
}

export function startNextRound(state: GameState, rng: Rng = Math.random): GameState {
  if (state.phase !== 'round_over') {
    throw new Error('Cannot start next round unless current phase is round_over.');
  }
  const winnerId = state.roundSummary?.winnerId;
  const nextStarter: 0 | 1 = winnerId === 0 ? 1 : winnerId === 1 ? 0 : state.startingPlayer === 0 ? 1 : 0;
  return setupRoundBoard(state.players, state.mode, state.roundNumber + 1, nextStarter, rng);
}

export function validateAction(state: GameState, action: GameAction): ActionValidation {
  if (state.phase !== 'playing') {
    return { valid: false, reason: 'Round is not active.' };
  }

  const player = state.players[state.currentPlayer];

  switch (action.type) {
    case 'take_single': {
      if (player.hand.length >= MAX_HAND_SIZE) {
        return { valid: false, reason: 'Hand limit (7 cards) reached.' };
      }
      const card = state.market.find((c) => c.id === action.marketCardId);
      if (!card) {
        return { valid: false, reason: 'Selected card is not in the market.' };
      }
      if (card.type === 'camel') {
        return { valid: false, reason: 'Use "Take Camels" to take camels.' };
      }
      return { valid: true };
    }

    case 'take_camels': {
      const hasCamels = state.market.some((c) => c.type === 'camel');
      if (!hasCamels) {
        return { valid: false, reason: 'There are no camels in the market.' };
      }
      return { valid: true };
    }

    case 'trade': {
      const { marketCardIds, handCardIds, herdCamelCount } = action;
      if (marketCardIds.length < 2) {
        return { valid: false, reason: 'You must take at least 2 cards from the market to trade.' };
      }
      const uniqueMarketIds = new Set(marketCardIds);
      if (uniqueMarketIds.size !== marketCardIds.length) {
        return { valid: false, reason: 'Duplicate market cards selected.' };
      }
      const uniqueHandIds = new Set(handCardIds);
      if (uniqueHandIds.size !== handCardIds.length) {
        return { valid: false, reason: 'Duplicate hand cards selected.' };
      }
      if (herdCamelCount < 0 || herdCamelCount > player.herd.length) {
        return { valid: false, reason: 'Invalid number of camels from herd.' };
      }
      if (handCardIds.length + herdCamelCount !== marketCardIds.length) {
        return { valid: false, reason: 'You must return the exact same number of cards you take.' };
      }

      const marketCards: Card[] = [];
      for (const id of marketCardIds) {
        const card = state.market.find((c) => c.id === id);
        if (!card) {
          return { valid: false, reason: 'Selected card is not in the market.' };
        }
        if (card.type === 'camel') {
          return { valid: false, reason: 'You cannot take camels as part of a trade.' };
        }
        marketCards.push(card);
      }

      const handCards: Card[] = [];
      for (const id of handCardIds) {
        const card = player.hand.find((c) => c.id === id);
        if (!card) {
          return { valid: false, reason: 'Selected card is not in your hand.' };
        }
        handCards.push(card);
      }

      const takenTypes = new Set(marketCards.map((c) => c.type));
      for (const card of handCards) {
        if (takenTypes.has(card.type)) {
          return { valid: false, reason: 'Cannot take and return the same type of good.' };
        }
      }

      const resultingHandSize = player.hand.length - handCards.length + marketCards.length;
      if (resultingHandSize > MAX_HAND_SIZE) {
        return { valid: false, reason: 'Trade would exceed the 7-card hand limit.' };
      }

      return { valid: true };
    }

    case 'sell': {
      const { good, cardIds } = action;
      if (cardIds.length === 0) {
        return { valid: false, reason: 'Select at least 1 card to sell.' };
      }
      if (EXPENSIVE_GOODS.has(good) && cardIds.length < 2) {
        return {
          valid: false,
          reason: `${GOOD_LABELS[good]} requires at least 2 cards per sale.`,
        };
      }
      const uniqueIds = new Set(cardIds);
      if (uniqueIds.size !== cardIds.length) {
        return { valid: false, reason: 'Duplicate cards selected.' };
      }
      for (const id of cardIds) {
        const card = player.hand.find((c) => c.id === id);
        if (!card || card.type !== good) {
          return { valid: false, reason: 'All sold cards must be in your hand and of the same good.' };
        }
      }
      return { valid: true };
    }
  }
}

function scorePlayer(p: PlayerState, getsCamel: boolean) {
  const goodsPoints = p.goodsTokens.reduce((sum, t) => sum + t.value, 0);
  const bonusPoints = p.bonusTokens.reduce((sum, t) => sum + t.value, 0);
  const camelPoints = getsCamel ? 5 : 0;
  return {
    goodsPoints,
    bonusPoints,
    camelPoints,
    totalPoints: goodsPoints + bonusPoints + camelPoints,
    bonusCount: p.bonusTokens.length,
    goodsCount: p.goodsTokens.length,
    herdCount: p.herd.length,
  };
}

function finalizeRound(state: GameState, reason: 'three_piles_empty' | 'deck_depleted'): GameState {
  const [p0, p1] = state.players;
  const camelWinnerId: 0 | 1 | null =
    p0.herd.length > p1.herd.length ? 0 : p1.herd.length > p0.herd.length ? 1 : null;

  const s0 = scorePlayer(p0, camelWinnerId === 0);
  const s1 = scorePlayer(p1, camelWinnerId === 1);

  let winnerId: 0 | 1 | null = null;
  if (s0.totalPoints !== s1.totalPoints) {
    winnerId = s0.totalPoints > s1.totalPoints ? 0 : 1;
  } else if (s0.bonusCount !== s1.bonusCount) {
    winnerId = s0.bonusCount > s1.bonusCount ? 0 : 1;
  } else if (s0.goodsCount !== s1.goodsCount) {
    winnerId = s0.goodsCount > s1.goodsCount ? 0 : 1;
  }

  const nextP0: PlayerState = {
    ...p0,
    hasCamelToken: camelWinnerId === 0,
    seals: p0.seals + (winnerId === 0 ? 1 : 0),
  };
  const nextP1: PlayerState = {
    ...p1,
    hasCamelToken: camelWinnerId === 1,
    seals: p1.seals + (winnerId === 1 ? 1 : 0),
  };

  const matchWinner: 0 | 1 | null =
    nextP0.seals >= SEALS_TO_WIN ? 0 : nextP1.seals >= SEALS_TO_WIN ? 1 : null;

  const roundSummary: RoundSummary = {
    roundNumber: state.roundNumber,
    winnerId,
    camelWinnerId,
    scores: [s0, s1],
    reason,
  };

  return {
    ...state,
    phase: matchWinner !== null ? 'match_over' : 'round_over',
    players: [nextP0, nextP1],
    camelTokenAvailable: camelWinnerId === null,
    roundSummary,
    matchWinner,
  };
}

export function applyAction(state: GameState, action: GameAction): GameState {
  const check = validateAction(state, action);
  if (!check.valid) {
    throw new Error(check.reason ?? 'Invalid action');
  }

  const playerIdx = state.currentPlayer;
  const otherIdx: 0 | 1 = playerIdx === 0 ? 1 : 0;
  const player = state.players[playerIdx];

  let nextMarket = [...state.market];
  let nextDeck = [...state.deck];
  let nextDiscard = [...state.discard];
  let nextHand = [...player.hand];
  let nextHerd = [...player.herd];
  let nextGoodsTokens = { ...state.goodsTokens };
  let nextBonusTokens = { ...state.bonusTokens };
  let nextPlayerGoods = [...player.goodsTokens];
  let nextPlayerBonus = [...player.bonusTokens];
  let deckDepleted = false;
  let log = '';

  switch (action.type) {
    case 'take_single': {
      const idx = nextMarket.findIndex((c) => c.id === action.marketCardId);
      const [taken] = nextMarket.splice(idx, 1);
      nextHand.push(taken);
      if (nextDeck.length > 0) {
        nextMarket.push(nextDeck.shift()!);
      } else {
        deckDepleted = true;
      }
      log = `${player.name} took 1 ${CARD_LABELS[taken.type]}.`;
      break;
    }

    case 'take_camels': {
      const camels = nextMarket.filter((c) => c.type === 'camel');
      nextMarket = nextMarket.filter((c) => c.type !== 'camel');
      nextHerd.push(...camels);
      const needed = MARKET_SIZE - nextMarket.length;
      if (nextDeck.length < needed) {
        nextMarket.push(...nextDeck.splice(0, nextDeck.length));
        deckDepleted = true;
      } else {
        nextMarket.push(...nextDeck.splice(0, needed));
      }
      log = `${player.name} took ${camels.length} camel${camels.length > 1 ? 's' : ''}.`;
      break;
    }

    case 'trade': {
      const marketSet = new Set(action.marketCardIds);
      const handSet = new Set(action.handCardIds);
      const takenCards = nextMarket.filter((c) => marketSet.has(c.id));
      const returnedHandCards = nextHand.filter((c) => handSet.has(c.id));
      const returnedCamels = nextHerd.splice(0, action.herdCamelCount);

      nextMarket = nextMarket.filter((c) => !marketSet.has(c.id));
      nextMarket.push(...returnedHandCards, ...returnedCamels);

      nextHand = nextHand.filter((c) => !handSet.has(c.id));
      nextHand.push(...takenCards);

      log = `${player.name} traded ${takenCards.length} cards at the market.`;
      break;
    }

    case 'sell': {
      const soldSet = new Set(action.cardIds);
      const soldCards = nextHand.filter((c) => soldSet.has(c.id));
      nextHand = nextHand.filter((c) => !soldSet.has(c.id));
      nextDiscard.push(...soldCards);

      const pile = [...nextGoodsTokens[action.good]];
      const takenTokens = pile.splice(0, soldCards.length);
      nextGoodsTokens[action.good] = pile;
      nextPlayerGoods.push(...takenTokens);

      let bonusValue = 0;
      if (soldCards.length >= 3) {
        const tier: 3 | 4 | 5 = soldCards.length >= 5 ? 5 : (soldCards.length as 3 | 4);
        const bonusPile = [...nextBonusTokens[tier]];
        if (bonusPile.length > 0) {
          const bonus = bonusPile.shift()!;
          nextBonusTokens[tier] = bonusPile;
          nextPlayerBonus.push(bonus);
          bonusValue = bonus.value;
        }
      }

      const tokenSum = takenTokens.reduce((s, t) => s + t.value, 0);
      log = `${player.name} sold ${soldCards.length} ${GOOD_LABELS[action.good]} for ${tokenSum}${
        bonusValue > 0 ? ` + ? bonus` : ''
      } rupees.`;
      break;
    }
  }

  const updatedPlayer: PlayerState = {
    ...player,
    hand: nextHand,
    herd: nextHerd,
    goodsTokens: nextPlayerGoods,
    bonusTokens: nextPlayerBonus,
  };

  const nextPlayers: [PlayerState, PlayerState] =
    playerIdx === 0 ? [updatedPlayer, state.players[1]] : [state.players[0], updatedPlayer];

  const nextState: GameState = {
    ...state,
    currentPlayer: otherIdx,
    players: nextPlayers,
    market: nextMarket,
    deck: nextDeck,
    discard: nextDiscard,
    goodsTokens: nextGoodsTokens,
    bonusTokens: nextBonusTokens,
    lastActionLog: log,
  };

  if (deckDepleted) {
    return finalizeRound(nextState, 'deck_depleted');
  }

  const emptyPiles = GOOD_TYPES.filter((g) => nextGoodsTokens[g].length === 0).length;
  if (emptyPiles >= 3) {
    return finalizeRound(nextState, 'three_piles_empty');
  }

  return nextState;
}
