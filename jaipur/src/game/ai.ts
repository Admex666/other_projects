import { EXPENSIVE_GOODS, GOOD_TYPES, MAX_HAND_SIZE } from './constants';
import { validateAction } from './engine';
import type { Card, GameAction, GameState, GoodType } from './types';

function groupHandByGood(hand: Card[]): Record<GoodType, Card[]> {
  const groups: Record<GoodType, Card[]> = {
    diamonds: [],
    gold: [],
    silver: [],
    cloth: [],
    spice: [],
    leather: [],
  };
  for (const card of hand) {
    if (card.type !== 'camel') {
      groups[card.type].push(card);
    }
  }
  return groups;
}

function estimateSaleValue(state: GameState, good: GoodType, count: number): number {
  const tokens = state.goodsTokens[good].slice(0, count);
  let pts = tokens.reduce((sum, t) => sum + t.value, 0);
  if (count === 3 && state.bonusTokens[3].length > 0) pts += 2;
  else if (count === 4 && state.bonusTokens[4].length > 0) pts += 5;
  else if (count >= 5 && state.bonusTokens[5].length > 0) pts += 9;
  return pts;
}

export function chooseAIAction(state: GameState): GameAction {
  const player = state.players[state.currentPlayer];
  const groups = groupHandByGood(player.hand);
  const marketGoods = state.market.filter((c) => c.type !== 'camel');
  const marketCamels = state.market.filter((c) => c.type === 'camel');

  const candidates: { action: GameAction; score: number }[] = [];

  // 1. Evaluate selling each good type
  for (const good of GOOD_TYPES) {
    const cards = groups[good];
    if (cards.length === 0) continue;
    if (EXPENSIVE_GOODS.has(good) && cards.length < 2) continue;

    const action: GameAction = {
      type: 'sell',
      good,
      cardIds: cards.map((c) => c.id),
    };
    if (!validateAction(state, action).valid) continue;

    const value = estimateSaleValue(state, good, cards.length);
    let score = value;
    // Prefer selling sets of 3+ or expensive goods, discourage 1-card sales unless hand is full
    if (cards.length >= 3) score += 4;
    if (cards.length === 1 && player.hand.length < MAX_HAND_SIZE) score -= 3;
    if (player.hand.length === MAX_HAND_SIZE) score += 4;
    candidates.push({ action, score });
  }

  // 2. Evaluate taking a single good
  if (player.hand.length < MAX_HAND_SIZE) {
    for (const card of marketGoods) {
      const good = card.type as GoodType;
      const action: GameAction = { type: 'take_single', marketCardId: card.id };
      if (!validateAction(state, action).valid) continue;

      const topToken = state.goodsTokens[good][0]?.value ?? 1;
      const alreadyHave = groups[good].length;
      let score = topToken + alreadyHave * 2.2;
      if (EXPENSIVE_GOODS.has(good)) score += 2.5;
      if (alreadyHave === 2) score += 3; // Completes a 3-card bonus!
      candidates.push({ action, score });
    }
  }

  // 3. Evaluate taking camels
  if (marketCamels.length > 0) {
    const action: GameAction = { type: 'take_camels' };
    if (validateAction(state, action).valid) {
      const opponent = state.players[state.currentPlayer === 0 ? 1 : 0];
      let score = marketCamels.length * 2.6;
      if (player.herd.length <= opponent.herd.length && player.herd.length + marketCamels.length > opponent.herd.length) {
        score += 3;
      }
      if (player.herd.length === 0) score += 2;
      if (marketCamels.length === 1 && player.hand.length < MAX_HAND_SIZE - 1) score -= 2;
      candidates.push({ action, score });
    }
  }

  // 4. Evaluate trading camels for valuable market goods (2 or 3 cards)
  if (player.herd.length >= 2 && marketGoods.length >= 2) {
    const sortedMarket = [...marketGoods].sort((a, b) => {
      const va = state.goodsTokens[a.type as GoodType][0]?.value ?? 1;
      const vb = state.goodsTokens[b.type as GoodType][0]?.value ?? 1;
      return vb - va;
    });
    const maxTake = Math.min(
      3,
      sortedMarket.length,
      player.herd.length,
      MAX_HAND_SIZE - player.hand.length,
    );
    if (maxTake >= 2) {
      const takeIds = sortedMarket.slice(0, maxTake).map((c) => c.id);
      const action: GameAction = {
        type: 'trade',
        marketCardIds: takeIds,
        handCardIds: [],
        herdCamelCount: maxTake,
      };
      if (validateAction(state, action).valid) {
        const gain = sortedMarket
          .slice(0, maxTake)
          .reduce((s, c) => s + (state.goodsTokens[c.type as GoodType][0]?.value ?? 1), 0);
        candidates.push({ action, score: gain * 0.9 });
      }
    }
  }

  if (candidates.length === 0) {
    // Fallback: any valid action
    for (const card of marketGoods) {
      const action: GameAction = { type: 'take_single', marketCardId: card.id };
      if (validateAction(state, action).valid) return action;
    }
    if (validateAction(state, { type: 'take_camels' }).valid) {
      return { type: 'take_camels' };
    }
    throw new Error('No valid AI action found');
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].action;
}
