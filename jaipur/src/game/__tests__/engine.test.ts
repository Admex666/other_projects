import { describe, expect, it } from 'vitest';
import { chooseAIAction } from '../ai';
import { GOOD_TYPES, MARKET_SIZE, MAX_HAND_SIZE } from '../constants';
import { applyAction, createNewGame, startNextRound, validateAction } from '../engine';

function makeSeededRng(seed = 42) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

describe('Jaipur engine', () => {
  it('initializes a valid 55-card round setup', () => {
    const state = createNewGame('hotseat', ['Alice', 'Bob'], 0, makeSeededRng(1));
    expect(state.market).toHaveLength(MARKET_SIZE);
    expect(state.market.filter((c) => c.type === 'camel').length).toBeGreaterThanOrEqual(3);

    const totalCards =
      state.market.length +
      state.deck.length +
      state.discard.length +
      state.players[0].hand.length +
      state.players[0].herd.length +
      state.players[1].hand.length +
      state.players[1].herd.length;

    expect(totalCards).toBe(55);
    expect(state.players[0].hand.length + state.players[0].herd.length).toBe(5);
    expect(state.players[1].hand.length + state.players[1].herd.length).toBe(5);
    expect(state.players[0].hand.every((c) => c.type !== 'camel')).toBe(true);
    expect(state.players[1].hand.every((c) => c.type !== 'camel')).toBe(true);

    const totalGoodsTokens = GOOD_TYPES.reduce((s, g) => s + state.goodsTokens[g].length, 0);
    expect(totalGoodsTokens).toBe(38);
    expect(state.bonusTokens[3]).toHaveLength(7);
    expect(state.bonusTokens[4]).toHaveLength(6);
    expect(state.bonusTokens[5]).toHaveLength(5);
  });

  it('allows taking camels and refills market to 5', () => {
    const state = createNewGame('hotseat', ['Alice', 'Bob'], 0, makeSeededRng(2));
    const camelsInMarket = state.market.filter((c) => c.type === 'camel').length;
    const initialDeck = state.deck.length;

    const next = applyAction(state, { type: 'take_camels' });
    expect(next.players[0].herd.length).toBe(state.players[0].herd.length + camelsInMarket);
    expect(next.market).toHaveLength(MARKET_SIZE);
    expect(next.deck).toHaveLength(initialDeck - camelsInMarket);
    expect(next.currentPlayer).toBe(1);
  });

  it('enforces expensive goods minimum 2 cards to sell', () => {
    const state = createNewGame('hotseat', ['Alice', 'Bob'], 0, makeSeededRng(3));
    state.players[0].hand = [{ id: 'd1', type: 'diamonds' }];
    const check = validateAction(state, {
      type: 'sell',
      good: 'diamonds',
      cardIds: ['d1'],
    });
    expect(check.valid).toBe(false);

    state.players[0].hand.push({ id: 'd2', type: 'diamonds' });
    const next = applyAction(state, {
      type: 'sell',
      good: 'diamonds',
      cardIds: ['d1', 'd2'],
    });
    expect(next.players[0].goodsTokens.map((t) => t.value)).toEqual([7, 7]);
    expect(next.goodsTokens.diamonds).toHaveLength(3);
  });

  it('awards bonus token when selling 3+ cards', () => {
    const state = createNewGame('hotseat', ['Alice', 'Bob'], 0, makeSeededRng(4));
    state.players[0].hand = [
      { id: 'l1', type: 'leather' },
      { id: 'l2', type: 'leather' },
      { id: 'l3', type: 'leather' },
    ];
    const next = applyAction(state, {
      type: 'sell',
      good: 'leather',
      cardIds: ['l1', 'l2', 'l3'],
    });
    expect(next.players[0].goodsTokens.map((t) => t.value)).toEqual([4, 3, 2]);
    expect(next.players[0].bonusTokens).toHaveLength(1);
    expect(next.players[0].bonusTokens[0].tier).toBe(3);
    expect(next.bonusTokens[3]).toHaveLength(6);
  });

  it('enforces trade rules (min 2, no same good, <= 7 hand size)', () => {
    const state = createNewGame('hotseat', ['Alice', 'Bob'], 0, makeSeededRng(5));
    state.market = [
      { id: 'm1', type: 'diamonds' },
      { id: 'm2', type: 'gold' },
      { id: 'm3', type: 'camel' },
      { id: 'm4', type: 'camel' },
      { id: 'm5', type: 'camel' },
    ];
    state.players[0].hand = [
      { id: 'h1', type: 'leather' },
      { id: 'h2', type: 'diamonds' },
    ];
    state.players[0].herd = [{ id: 'c1', type: 'camel' }];

    // Same good type (diamonds) cannot be both taken and returned
    expect(
      validateAction(state, {
        type: 'trade',
        marketCardIds: ['m1', 'm2'],
        handCardIds: ['h1', 'h2'],
        herdCamelCount: 0,
      }).valid,
    ).toBe(false);

    // Valid trade using 1 hand card + 1 herd camel
    const validTrade = {
      type: 'trade' as const,
      marketCardIds: ['m1', 'm2'],
      handCardIds: ['h1'],
      herdCamelCount: 1,
    };
    expect(validateAction(state, validTrade).valid).toBe(true);
    const next = applyAction(state, validTrade);
    expect(next.players[0].hand.map((c) => c.type).sort()).toEqual(['diamonds', 'diamonds', 'gold']);
    expect(next.players[0].herd).toHaveLength(0);
    expect(next.market).toHaveLength(MARKET_SIZE);
  });

  it('ends round when 3 goods piles are empty and starts next round with loser', () => {
    const state = createNewGame('hotseat', ['Alice', 'Bob'], 0, makeSeededRng(6));
    state.goodsTokens.diamonds = [];
    state.goodsTokens.gold = [];
    state.goodsTokens.silver = [{ id: 's1', good: 'silver', value: 5 }];
    state.players[0].hand = [
      { id: 's_a', type: 'silver' },
      { id: 's_b', type: 'silver' },
    ];

    const ended = applyAction(state, {
      type: 'sell',
      good: 'silver',
      cardIds: ['s_a', 's_b'],
    });

    expect(ended.phase).toBe('round_over');
    expect(ended.roundSummary?.reason).toBe('three_piles_empty');
    expect(ended.roundSummary?.winnerId).toBe(0);
    expect(ended.players[0].seals).toBe(1);

    const round2 = startNextRound(ended, makeSeededRng(7));
    expect(round2.roundNumber).toBe(2);
    expect(round2.phase).toBe('playing');
    expect(round2.currentPlayer).toBe(1); // Loser of round 1 starts
  });

  it('plays a full AI vs AI simulation to match completion without errors', () => {
    let state = createNewGame('ai', ['AI-1', 'AI-2'], 0, makeSeededRng(99));
    let safety = 0;
    while (state.phase !== 'match_over' && safety < 500) {
      if (state.phase === 'playing') {
        const action = chooseAIAction(state);
        state = applyAction(state, action);
        expect(state.players[0].hand.length).toBeLessThanOrEqual(MAX_HAND_SIZE);
        expect(state.players[1].hand.length).toBeLessThanOrEqual(MAX_HAND_SIZE);
      } else if (state.phase === 'round_over') {
        state = startNextRound(state, makeSeededRng(100 + safety));
      }
      safety++;
    }
    expect(state.phase).toBe('match_over');
    expect(state.matchWinner).not.toBeNull();
  });
});
