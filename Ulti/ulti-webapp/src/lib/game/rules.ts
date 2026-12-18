import { Card, Suit, getCardPower } from './deck'

/**
 * Szabály 1: Színre színt kell adni.
 * Szabály 2: Ha nincs a hívott színből, ADUT kell tenni (ha van).
 * Szabály 3: Ha van a szükséges színből (akár hívott, akár adu), FELÜLÜTNI (íberelni) kötelező!
 */

export interface ValidationResult {
    isValid: boolean
    error?: string
}

/**
 * Determines the winning entry of a trick based on trump suit and game mode (Adujáték vs Színnélküli).
 */
export function resolveTrickWinner<T extends { card: Card }>(
    trickCards: T[],
    trumpSuit: Suit | null,
    isNoTrump: boolean = trumpSuit === null
): T | null {
    if (trickCards.length === 0) return null

    const effectiveNoTrump = isNoTrump || trumpSuit === null
    let currentWinner = trickCards[0]

    for (let i = 1; i < trickCards.length; i++) {
        const entry = trickCards[i]
        const card = entry.card
        const winnerCard = currentWinner.card

        if (!effectiveNoTrump && trumpSuit && card.suit === trumpSuit && winnerCard.suit !== trumpSuit) {
            currentWinner = entry
        } else if (
            card.suit === winnerCard.suit &&
            getCardPower(card, effectiveNoTrump) > getCardPower(winnerCard, effectiveNoTrump)
        ) {
            currentWinner = entry
        }
    }

    return currentWinner
}

/**
 * Validates if the card played is allowed according to the current trick state.
 *
 * @param playedCard The card the player intends to play
 * @param playerHand The remaining cards in the player's hand
 * @param leadCard The first card played in this trick (if any)
 * @param trickCards The cards already played in this trick (including leadCard)
 * @param trumpSuit The current trump suit (null if Színnélküli)
 * @param isNoTrump Whether the game is Színnélküli (defaults to trumpSuit === null)
 */
export function validatePlay(
    playedCard: Card,
    playerHand: Card[],
    leadCard: Card | null,
    trickCards: Card[],
    trumpSuit: Suit | null,
    isNoTrump: boolean = trumpSuit === null
): ValidationResult {
    // 1. If leadCard is null, this is the first card of the trick. Anything goes.
    if (!leadCard) return { isValid: true }

    const effectiveNoTrump = isNoTrump || trumpSuit === null
    const hasLedSuit = playerHand.some(c => c.suit === leadCard.suit)
    const hasTrumpSuit = !effectiveNoTrump && trumpSuit !== null
        ? playerHand.some(c => c.suit === trumpSuit)
        : false

    const trickEntries = (trickCards.length > 0 ? trickCards : [leadCard]).map(card => ({ card }))
    const currentWinner = resolveTrickWinner(trickEntries, trumpSuit, effectiveNoTrump)!.card

    // 1. Must follow suit (színre szín)
    if (hasLedSuit) {
        if (playedCard.suit !== leadCard.suit) {
            return { isValid: false, error: `Színre színt kell adni! Van ${leadCard.suit} a kezedben.` }
        }

        // 3. Must overtrick (íberelni) if possible
        if (playedCard.suit === currentWinner.suit) {
            const winnerPower = getCardPower(currentWinner, effectiveNoTrump)
            const canOvertrickLead = playerHand.some(
                c => c.suit === leadCard.suit && getCardPower(c, effectiveNoTrump) > winnerPower
            )
            if (canOvertrickLead && getCardPower(playedCard, effectiveNoTrump) <= winnerPower) {
                return { isValid: false, error: 'Felül kell ütni (íberelni), mert van rá lehetőséged a hivatott színből!' }
            }
        }
        return { isValid: true }
    }

    // 2. Cannot follow suit. Must play trump if available.
    if (hasTrumpSuit && trumpSuit) {
        if (playedCard.suit !== trumpSuit) {
            return { isValid: false, error: `Nincs színed, adut (${trumpSuit}) kell tenned!` }
        }

        // Must overtrick an existing trump if possible
        if (currentWinner.suit === trumpSuit) {
            const winnerPower = getCardPower(currentWinner, effectiveNoTrump)
            const canOvertrickTrump = playerHand.some(
                c => c.suit === trumpSuit && getCardPower(c, effectiveNoTrump) > winnerPower
            )
            if (canOvertrickTrump && getCardPower(playedCard, effectiveNoTrump) <= winnerPower) {
                return { isValid: false, error: 'Adut aduba felül kell ütni!' }
            }
        }
        return { isValid: true }
    }

    // 3. Cannot follow suit and no trumps. Can play anything.
    return { isValid: true }
}

export type BaseContract =
    | 'pass'
    | 'parti'
    | '40-100'
    | '20-100'
    | 'betli'
    | 'rebetli'
    | 'teritett_betli'
    | 'durchmars'
    | 'teritett_durchmars'
    | 'szinnelkuli_durchmars'
    | 'redurchmars'
    | 'szinnelkuli_teritett_durchmars'

export interface Bid {
    id: string
    player_id: string
    name: string // e.g., 'Passz', 'Parti', 'Parti + Ulti', '40-100', 'Durchmars'
    baseValue: number
    includesTrump: boolean
    baseContract?: BaseContract
    hasUlti?: boolean
    hasNegyAsz?: boolean
    isPiros?: boolean
}

export interface CreateBidParams {
    baseContract: BaseContract
    player_id?: string
    hasUlti?: boolean
    hasNegyAsz?: boolean
    isPiros?: boolean
    id?: string
    name?: string
}

const BASE_CONTRACT_VALUES: Record<BaseContract, number> = {
    'pass': 0,
    'parti': 1,
    '40-100': 4,
    'betli': 5,
    'durchmars': 6,
    'szinnelkuli_durchmars': 6,
    '20-100': 8,
    'rebetli': 10,
    'teritett_durchmars': 12,
    'redurchmars': 12,
    'teritett_betli': 20,
    'szinnelkuli_teritett_durchmars': 24,
}

export const BASE_CONTRACT_NAMES: Record<BaseContract, string> = {
    'pass': 'Passz',
    'parti': 'Parti',
    '40-100': '40-100',
    '20-100': '20-100',
    'betli': 'Betli',
    'rebetli': 'ReBetli',
    'teritett_betli': 'Terített Betli',
    'durchmars': 'Durchmars',
    'teritett_durchmars': 'Terített Durchmars',
    'szinnelkuli_durchmars': 'Színnélküli Durchmars',
    'redurchmars': 'ReDurchmars',
    'szinnelkuli_teritett_durchmars': 'Színnélküli Terített Durchmars',
}

const NO_TRUMP_CONTRACTS: ReadonlySet<BaseContract> = new Set([
    'betli',
    'rebetli',
    'teritett_betli',
    'szinnelkuli_durchmars',
    'redurchmars',
    'szinnelkuli_teritett_durchmars',
])

export function isNoTrumpContract(baseContract: BaseContract): boolean {
    return NO_TRUMP_CONTRACTS.has(baseContract)
}

/**
 * Determines whether a winning bid requires manual trump selection or resolves automatically.
 * No-trump and pass contracts require no trump (`null`), Piros contracts automatically
 * set trump to `'piros'`, and other trump contracts require manual trump selection.
 */
export function resolveAutoTrumpSelection(
    bid: Pick<Bid, 'id' | 'baseContract' | 'hasUlti' | 'hasNegyAsz' | 'isPiros'>
): { needsTrumpSelection: boolean; autoTrumpSuit: Suit | null } {
    const normalized = normalizeBid(bid)
    if (normalized.baseContract === 'pass' || isNoTrumpContract(normalized.baseContract)) {
        return { needsTrumpSelection: false, autoTrumpSuit: null }
    }
    if (normalized.isPiros) {
        return { needsTrumpSelection: false, autoTrumpSuit: 'piros' }
    }
    return { needsTrumpSelection: true, autoTrumpSuit: null }
}

export function isTeritettContract(baseContract: BaseContract): boolean {
    return (
        baseContract === 'teritett_betli' ||
        baseContract === 'teritett_durchmars' ||
        baseContract === 'szinnelkuli_teritett_durchmars'
    )
}

export function getNextCounterClockwisePlayer(
    currentId: string,
    p1: string,
    p2: string,
    p3: string
): string {
    if (currentId === p1) return p3
    if (currentId === p3) return p2
    return p1
}

export function normalizeBid(bid: Pick<Bid, 'id' | 'baseContract' | 'hasUlti' | 'hasNegyAsz' | 'isPiros'>): {
    baseContract: BaseContract
    hasUlti: boolean
    hasNegyAsz: boolean
    isPiros: boolean
} {
    if (bid.baseContract) {
        return {
            baseContract: bid.baseContract,
            hasUlti: Boolean(bid.hasUlti),
            hasNegyAsz: Boolean(bid.hasNegyAsz),
            isPiros: Boolean(bid.isPiros),
        }
    }
    if (bid.id === 'ulti') {
        return {
            baseContract: 'parti',
            hasUlti: true,
            hasNegyAsz: Boolean(bid.hasNegyAsz),
            isPiros: Boolean(bid.isPiros),
        }
    }
    const inferred = (bid.id in BASE_CONTRACT_VALUES ? bid.id : 'pass') as BaseContract
    return {
        baseContract: inferred,
        hasUlti: Boolean(bid.hasUlti),
        hasNegyAsz: Boolean(bid.hasNegyAsz),
        isPiros: Boolean(bid.isPiros),
    }
}

export function isValidBidCombination(
    bid: Pick<Bid, 'baseContract' | 'hasUlti' | 'hasNegyAsz' | 'isPiros'>
): boolean {
    const baseContract = bid.baseContract
    if (!baseContract || !(baseContract in BASE_CONTRACT_VALUES)) return false

    const hasUlti = Boolean(bid.hasUlti)
    const hasNegyAsz = Boolean(bid.hasNegyAsz)
    const isPiros = Boolean(bid.isPiros)

    if (baseContract === 'pass') {
        return !hasUlti && !hasNegyAsz && !isPiros
    }

    // Színnélküli games cannot combine with anything and cannot be Piros
    if (isNoTrumpContract(baseContract)) {
        return !hasUlti && !hasNegyAsz && !isPiros
    }

    // Négy Ász cannot combine with Durchmars / Terített Durchmars
    if ((baseContract === 'durchmars' || baseContract === 'teritett_durchmars') && hasNegyAsz) {
        return false
    }

    return true
}

export function calculateBidBaseValue(
    bid: Pick<Bid, 'baseContract' | 'hasUlti' | 'hasNegyAsz' | 'isPiros'>
): number {
    const baseContract = bid.baseContract ?? 'pass'
    if (baseContract === 'pass') return 0

    let total = BASE_CONTRACT_VALUES[baseContract] ?? 0
    if (bid.hasUlti) total += 4
    if (bid.hasNegyAsz) total += 4
    if (bid.isPiros && !isNoTrumpContract(baseContract)) {
        total *= 2
    }
    return total
}

export function createBid(params: CreateBidParams): Bid {
    const hasUlti = Boolean(params.hasUlti)
    const hasNegyAsz = Boolean(params.hasNegyAsz)
    const isPiros = Boolean(params.isPiros)

    if (!isValidBidCombination({ baseContract: params.baseContract, hasUlti, hasNegyAsz, isPiros })) {
        throw new Error(`Érvénytelen licit kombináció: ${params.baseContract}`)
    }

    const baseValue = calculateBidBaseValue({ baseContract: params.baseContract, hasUlti, hasNegyAsz, isPiros })
    const includesTrump = params.baseContract !== 'pass' && !isNoTrumpContract(params.baseContract)

    const idParts: string[] = []
    if (isPiros) idParts.push('piros')
    idParts.push(params.baseContract)
    if (hasUlti) idParts.push('ulti')
    if (hasNegyAsz) idParts.push('negy_asz')

    const nameParts: string[] = []
    if (isPiros) nameParts.push('Piros')
    nameParts.push(BASE_CONTRACT_NAMES[params.baseContract])
    if (hasUlti) nameParts.push('Ulti')
    if (hasNegyAsz) nameParts.push('Négy Ász')

    return {
        id: params.id ?? idParts.join('_'),
        player_id: params.player_id ?? '',
        name: params.name ?? nameParts.join(' + ').replace('Piros + ', 'Piros '),
        baseValue,
        includesTrump,
        baseContract: params.baseContract,
        hasUlti,
        hasNegyAsz,
        isPiros,
    }
}

export const AVAILABLE_BIDS: Bid[] = [
    createBid({ id: 'pass', baseContract: 'pass' }),
    createBid({ id: 'parti', baseContract: 'parti' }),
    createBid({ id: '40-100', baseContract: '40-100' }),
    createBid({ id: 'parti_ulti', baseContract: 'parti', hasUlti: true }),
    createBid({ id: 'parti_negy_asz', baseContract: 'parti', hasNegyAsz: true }),
    createBid({ id: 'betli', baseContract: 'betli' }),
    createBid({ id: 'durchmars', baseContract: 'durchmars' }),
    createBid({ id: 'szinnelkuli_durchmars', baseContract: 'szinnelkuli_durchmars' }),
    createBid({ id: '20-100', baseContract: '20-100' }),
    createBid({ id: 'rebetli', baseContract: 'rebetli' }),
    createBid({ id: 'teritett_durchmars', baseContract: 'teritett_durchmars' }),
    createBid({ id: 'redurchmars', baseContract: 'redurchmars' }),
    createBid({ id: 'teritett_betli', baseContract: 'teritett_betli' }),
    createBid({ id: 'szinnelkuli_teritett_durchmars', baseContract: 'szinnelkuli_teritett_durchmars' }),
]

export function isValidNextBid(currentHighestBid: Bid | null, newBid: Bid): boolean {
    if (newBid.id === 'pass' || newBid.baseContract === 'pass') return true

    const normalizedNew = normalizeBid(newBid)
    if (!isValidBidCombination(normalizedNew)) return false

    if (!currentHighestBid) return true
    return newBid.baseValue > currentHighestBid.baseValue
}

export interface DoubleEntry {
    player_id?: string
    type: string
    component?: string
}

/**
 * Returns the list of independent doubleable component keys for a bid
 * (e.g., ['parti', 'ulti'], ['40-100', 'ulti'], ['betli']).
 */
export function getContractComponents(
    bid: Pick<Bid, 'id' | 'baseContract' | 'hasUlti' | 'hasNegyAsz' | 'isPiros'>
): string[] {
    const norm = normalizeBid(bid)
    if (norm.baseContract === 'pass') return []
    const components: string[] = [norm.baseContract]
    if (norm.hasUlti) components.push('ulti')
    if (norm.hasNegyAsz) components.push('negy_asz')
    return components
}

function getMatchingDoubles(doubles: DoubleEntry[], componentKey: string): DoubleEntry[] {
    return doubles.filter(d => !d.component || d.component === 'all' || d.component === componentKey)
}

export function hasComponentKontra(doubles: DoubleEntry[], componentKey: string): boolean {
    return getMatchingDoubles(doubles, componentKey).some(d => d.type === 'kontra')
}

export function hasComponentRekontra(doubles: DoubleEntry[], componentKey: string): boolean {
    return getMatchingDoubles(doubles, componentKey).some(d => d.type === 'rekontra')
}

/**
 * Computes effective double count (0, 1 = Kontra, 2 = Rekontra) for a single component.
 * Caps each level (kontra, rekontra) at 1 per component and total effective doubles at 2.
 */
export function getComponentEffectiveDoubles(doubles: DoubleEntry[], componentKey: string): number {
    const matching = getMatchingDoubles(doubles, componentKey)
    const hasKontra = matching.some(d => d.type === 'kontra')
    const hasRekontra = matching.some(d => d.type === 'rekontra')
    const otherCount = matching.filter(d => d.type !== 'kontra' && d.type !== 'rekontra').length
    return Math.min(2, (hasKontra ? 1 : 0) + (hasRekontra ? 1 : 0) + otherCount)
}

export type ApplyDoubleResult<T extends DoubleEntry = DoubleEntry> =
    | { ok: true; nextDoubles: T[]; addedEntries: T[] }
    | { ok: false; error: string }

/**
 * Validates and applies a per-component Kontra or Rekontra action.
 * Defenders may Kontra any un-kontra'd component (or 'all' remaining);
 * the bidder may Rekontra any kontra'd, un-rekontra'd component (or 'all' eligible).
 */
export function applyDoubleToState<T extends DoubleEntry & { player_id: string; type: 'kontra' | 'rekontra' }>(params: {
    doubles: T[]
    playerId: string
    isBidWinner: boolean
    currentBid: Pick<Bid, 'id' | 'baseContract' | 'hasUlti' | 'hasNegyAsz' | 'isPiros'>
    requestedType?: string
    requestedComponent?: string
}): ApplyDoubleResult<T> {
    const { doubles, playerId, isBidWinner, currentBid, requestedType, requestedComponent } = params
    const components = getContractComponents(currentBid)
    if (components.length === 0) {
        return { ok: false, error: 'Nincs aktív licit!' }
    }

    const component = requestedComponent || 'all'
    if (component !== 'all' && !components.includes(component)) {
        return { ok: false, error: 'Érvénytelen kontra komponens!' }
    }

    const addedEntries: T[] = []

    if (!isBidWinner) {
        if (requestedType && requestedType !== 'kontra') {
            return { ok: false, error: 'Védő csak kontrát mondhat!' }
        }
        if (component === 'all') {
            const targets = components.filter(c => !hasComponentKontra(doubles, c))
            if (targets.length === 0) {
                return { ok: false, error: 'Minden komponens már kontrázva van!' }
            }
            if (targets.length === components.length) {
                addedEntries.push({ player_id: playerId, type: 'kontra', component: 'all' } as T)
            } else {
                for (const c of targets) {
                    addedEntries.push({ player_id: playerId, type: 'kontra', component: c } as T)
                }
            }
        } else {
            if (hasComponentKontra(doubles, component)) {
                return { ok: false, error: 'Ez a komponens már kontrázva van!' }
            }
            addedEntries.push({ player_id: playerId, type: 'kontra', component } as T)
        }
    } else {
        if (requestedType && requestedType !== 'rekontra') {
            return { ok: false, error: 'A felvevő csak rekontrázhat!' }
        }
        if (component === 'all') {
            const targets = components.filter(c => hasComponentKontra(doubles, c) && !hasComponentRekontra(doubles, c))
            if (targets.length === 0) {
                return { ok: false, error: 'Nincs kontrázott komponens, amit rekontrázhatnál!' }
            }
            if (targets.length === components.length) {
                addedEntries.push({ player_id: playerId, type: 'rekontra', component: 'all' } as T)
            } else {
                for (const c of targets) {
                    addedEntries.push({ player_id: playerId, type: 'rekontra', component: c } as T)
                }
            }
        } else {
            if (!hasComponentKontra(doubles, component)) {
                return { ok: false, error: 'Csak kontrázott komponenst lehet rekontrázni!' }
            }
            if (hasComponentRekontra(doubles, component)) {
                return { ok: false, error: 'Ez a komponens már rekontrázva van!' }
            }
            addedEntries.push({ player_id: playerId, type: 'rekontra', component } as T)
        }
    }

    return {
        ok: true,
        nextDoubles: [...doubles, ...addedEntries],
        addedEntries,
    }
}
