# Jaipur — Complete Rules & Component Specification

Sources:
- Official 2nd Edition Rulebook: `assets/sources/rules.pdf`
- Board Game Arena client (`250812-1233`): `assets/sources/jaipur.js`, `assets/sources/jaipur.css`

---

## 1. Components

### 1.1 Cards (55 total)
| Type | Count | Category |
|---|---:|---|
| `diamonds` | 6 | Expensive good |
| `gold` | 6 | Expensive good |
| `silver` | 6 | Expensive good |
| `cloth` | 8 | Regular good |
| `spice` | 8 | Regular good |
| `leather` | 10 | Regular good |
| `camel` | 11 | Camel |
| **Total** | **55** | |

### 1.2 Goods Tokens (38 total, descending value order)
| Good | Count | Values (Rupees, top to bottom) |
|---|---:|---|
| `diamonds` | 5 | `7, 7, 5, 5, 5` |
| `gold` | 5 | `6, 6, 5, 5, 5` |
| `silver` | 5 | `5, 5, 5, 5, 5` |
| `cloth` | 7 | `5, 3, 3, 2, 2, 1, 1` |
| `spice` | 7 | `5, 3, 3, 2, 2, 1, 1` |
| `leather` | 9 | `4, 3, 2, 1, 1, 1, 1, 1, 1` |
| **Total** | **38** | |

### 1.3 Bonus Tokens (18 total, shuffled face-down per pile)
| Sale Size | Count | Values (Rupees, hidden until drawn) |
|---|---:|---|
| 3 cards (`sales_bonus_3`) | 7 | `1, 1, 2, 2, 2, 3, 3` (`2×1, 3×2, 2×3`) |
| 4 cards (`sales_bonus_4`) | 6 | `4, 4, 5, 5, 6, 6` (`2×4, 2×5, 2×6`) |
| 5+ cards (`sales_bonus_5`) | 5 | `8, 8, 9, 10, 10` (`2×8, 1×9, 2×10`) |
| **Total** | **18** | |

### 1.4 Other Tokens
- **Camel Token** (1): worth **5 rupees** at the end of the round.
- **Seals of Excellence** (3): awarded to round winners. First to **2 Seals** wins the match.

---

## 2. Round Setup
1. Place **3 camel cards** face-up in the market.
2. Shuffle the remaining **52 cards**.
3. Deal **5 cards** to each player.
4. Place the remaining **42 cards** face-down as the draw deck.
5. Draw **2 cards** from the deck to fill the market to **5 cards**.
6. Each player moves all `camel` cards from their starting hand face-up into their **herd (paddock)**.
   - Camels in the herd do **not** count toward the 7-card hand limit.
7. Set up all 6 goods token piles in descending order, shuffle the 3 bonus token piles face-down, and place the Camel token beside them.
8. Starting player: random in Round 1; in subsequent rounds, the **loser of the previous round** starts.

---

## 3. Turn Structure
On your turn, perform **exactly one** of two main actions: **Take Cards** OR **Sell Cards**.

### 3.1 Take Cards (choose 1 of 3 options)
1. **Take 1 single good:**
   - Take 1 good card from the market into your hand.
   - Replace it with the top card of the deck.
   - *Constraint:* Your hand may not exceed **7 cards** at the end of your turn.
2. **Exchange (Trade) several goods:**
   - Select **2 or more** good cards from the market.
   - Return the **exact same number** of cards from your hand and/or herd (any mix of goods and camels).
   - *Constraints:*
     - Cannot exchange 1-for-1 (`>= 2` cards required).
     - Cannot both take and return the **same goods type** in the same exchange.
     - Resulting hand size must be `<= 7`. (Note: returning camels from herd while taking goods from market increases hand size, so check `hand.length + goodsTaken - goodsReturned <= 7`.)
   - Market remains at 5 cards (no deck draw).
3. **Take all camels:**
   - Take **all** camel cards currently in the market (must be `>= 1`) and place them in your herd.
   - Refill the market back to 5 cards by drawing from the deck.

### 3.2 Sell Cards
- Choose **one** good type (never camels) and discard **1 or more** cards of that type from your hand to the discard pile.
- *Constraint:* For the 3 expensive goods (**diamonds, gold, silver**), you must sell **at least 2 cards** (even if only 1 token of that type remains).
- **Reward:**
  - Take 1 token from the top (highest value) of that good's pile for each card sold (if the pile runs out mid-sale, take as many as remain).
  - If you sold **3**, **4**, or **5+** cards, draw 1 matching bonus token (`sales_bonus_3`, `sales_bonus_4`, or `sales_bonus_5`, if any remain in that pile).

---

## 4. End of Round & End of Game

### 4.1 Round End Triggers (checked immediately after an action)
A round ends immediately if **either**:
1. **3** of the 6 goods token piles are empty, **OR**
2. There are **not enough cards in the deck** to refill the market back to 5 cards.

### 4.2 Round Scoring
1. **Camel Bonus:** The player with **strictly more** camels in their herd receives the **Camel Token (5 rupees)**. If tied, neither receives it.
2. **Total Rupees:** Sum all goods tokens + bonus tokens + camel token (if earned).
3. **Seal of Excellence:** The player with the highest rupee total wins the round and takes **1 Seal of Excellence**.
4. **Tie-breakers:**
   1. Most **bonus tokens**
   2. Most **goods tokens**
   3. (If still tied, standard fallback: no seal or replay — BGA/rules handle exact ties via bonus/goods counts).

### 4.3 Match End
- The first player to reach **2 Seals of Excellence** wins the game.
- Otherwise, reset for a new round with the **loser of the previous round** starting.
