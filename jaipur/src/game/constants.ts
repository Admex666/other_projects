import type { GoodType, CardType } from './types';

export const GOOD_TYPES: GoodType[] = ['diamonds', 'gold', 'silver', 'cloth', 'spice', 'leather'];

export const EXPENSIVE_GOODS: ReadonlySet<GoodType> = new Set(['diamonds', 'gold', 'silver']);

export const MAX_HAND_SIZE = 7;
export const MARKET_SIZE = 5;
export const SEALS_TO_WIN = 2;

export const CARD_COUNTS: Record<CardType, number> = {
  diamonds: 6,
  gold: 6,
  silver: 6,
  cloth: 8,
  spice: 8,
  leather: 10,
  camel: 11,
};

export const GOODS_TOKEN_VALUES: Record<GoodType, number[]> = {
  diamonds: [7, 7, 5, 5, 5],
  gold: [6, 6, 5, 5, 5],
  silver: [5, 5, 5, 5, 5],
  cloth: [5, 3, 3, 2, 2, 1, 1],
  spice: [5, 3, 3, 2, 2, 1, 1],
  leather: [4, 3, 2, 1, 1, 1, 1, 1, 1],
};

export const BONUS_TOKEN_VALUES: Record<3 | 4 | 5, number[]> = {
  3: [1, 1, 2, 2, 2, 3, 3],
  4: [4, 4, 5, 5, 6, 6],
  5: [8, 8, 9, 10, 10],
};

export const GOOD_LABELS: Record<GoodType, string> = {
  diamonds: 'Diamonds',
  gold: 'Gold',
  silver: 'Silver',
  cloth: 'Cloth',
  spice: 'Spice',
  leather: 'Leather',
};

export const CARD_LABELS: Record<CardType, string> = {
  ...GOOD_LABELS,
  camel: 'Camel',
};
