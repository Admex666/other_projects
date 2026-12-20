export type GoodType = 'diamonds' | 'gold' | 'silver' | 'cloth' | 'spice' | 'leather';
export type CardType = GoodType | 'camel';

export interface Card {
  id: string;
  type: CardType;
}

export interface GoodsToken {
  id: string;
  good: GoodType;
  value: number;
}

export interface BonusToken {
  id: string;
  tier: 3 | 4 | 5;
  value: number;
}

export type GameMode = 'ai' | 'hotseat' | 'lan';
export type GamePhase = 'playing' | 'round_over' | 'match_over';

export interface PlayerState {
  id: 0 | 1;
  name: string;
  isAI: boolean;
  hand: Card[];
  herd: Card[];
  goodsTokens: GoodsToken[];
  bonusTokens: BonusToken[];
  hasCamelToken: boolean;
  seals: number;
}

export interface RoundSummary {
  roundNumber: number;
  winnerId: 0 | 1 | null;
  camelWinnerId: 0 | 1 | null;
  scores: [
    {
      goodsPoints: number;
      bonusPoints: number;
      camelPoints: number;
      totalPoints: number;
      bonusCount: number;
      goodsCount: number;
      herdCount: number;
    },
    {
      goodsPoints: number;
      bonusPoints: number;
      camelPoints: number;
      totalPoints: number;
      bonusCount: number;
      goodsCount: number;
      herdCount: number;
    },
  ];
  reason: 'three_piles_empty' | 'deck_depleted';
}

export interface GameState {
  mode: GameMode;
  roundNumber: number;
  phase: GamePhase;
  currentPlayer: 0 | 1;
  startingPlayer: 0 | 1;
  players: [PlayerState, PlayerState];
  market: Card[];
  deck: Card[];
  discard: Card[];
  goodsTokens: Record<GoodType, GoodsToken[]>;
  bonusTokens: Record<3 | 4 | 5, BonusToken[]>;
  camelTokenAvailable: boolean;
  lastActionLog: string;
  roundSummary: RoundSummary | null;
  matchWinner: 0 | 1 | null;
}

export type GameAction =
  | { type: 'take_single'; marketCardId: string }
  | { type: 'take_camels' }
  | { type: 'trade'; marketCardIds: string[]; handCardIds: string[]; herdCamelCount: number }
  | { type: 'sell'; good: GoodType; cardIds: string[] };

export interface ActionValidation {
  valid: boolean;
  reason?: string;
}
