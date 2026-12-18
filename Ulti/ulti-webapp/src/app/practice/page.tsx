'use client'

import React, { useEffect, useState, useCallback, useRef } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '@/utils/supabase/client'
import { recordPracticeMatch } from '@/lib/game/persistence'
import { trackEvent } from '@/lib/analytics/events'
import {
    isSoundMuted,
    playTurnChime,
    playWinFanfare,
    toggleSoundMuted,
} from '@/lib/audio/soundEffects'
import { Card, Suit, generateDeck, shuffleDeck, dealCards } from '@/lib/game/deck'
import {
    BENCHMARK_DEALS,
    BenchmarkDeal,
    BidHistoryEntry,
    DoubleEntryReplay,
    HandReplay,
    SeatIndex,
    TrickReplay,
} from '@/lib/game/benchmark'
import {
    AVAILABLE_BIDS,
    Bid,
    applyDoubleToState,
    createBid,
    getNextCounterClockwisePlayer,
    isNoTrumpContract,
    isTeritettContract,
    isValidNextBid,
    normalizeBid,
    resolveAutoTrumpSelection,
    resolveTrickWinner,
    validatePlay,
} from '@/lib/game/rules'
import { calculateGameScore } from '@/lib/game/scoring'
import {
    BotLevel,
    BotVersion,
    chooseBotAnnounce,
    chooseBotBidByVersion,
    chooseBotCardByVersion,
    chooseBotDropCards,
    chooseBotTrump,
} from '@/lib/game/bot'
import { Game, GameStatus, TrickCard } from '@/store/gameStore'
import { Table, formatDoubleLabel } from '@/components/game/Table'
import { Hand } from '@/components/game/Hand'
import { BiddingPanel } from '@/components/game/BiddingPanel'
import { TrumpSelectionPanel } from '@/components/game/TrumpSelectionPanel'
import { AnnouncePanel, AnnounceAction } from '@/components/game/AnnouncePanel'
import { ScorePanel } from '@/components/game/ScorePanel'
import { PlayingCard } from '@/components/game/Card'

const HUMAN_ID = 'human'
const BOT1_ID = 'bot-1'
const BOT2_ID = 'bot-2'

const PLAYER_NAMES: Record<string, string> = {
    [HUMAN_ID]: 'Te',
    [BOT1_ID]: 'Bot Béla',
    [BOT2_ID]: 'Bot Klári',
}

const SUIT_LABELS: Record<Suit, string> = {
    piros: 'Piros',
    tok: 'Tök',
    zold: 'Zöld',
    makk: 'Makk',
}

const BETLI_CONTRACTS = new Set(['betli', 'rebetli', 'teritett_betli'])
const DURCHMARS_CONTRACTS = new Set([
    'durchmars',
    'teritett_durchmars',
    'szinnelkuli_durchmars',
    'redurchmars',
    'szinnelkuli_teritett_durchmars',
])

interface AnnounceHistoryEntry {
    player_id: string
    action: 'announced' | 'doubled' | 'throw_in' | 'pass'
}

const PRACTICE_REPLAYS_STORAGE_KEY = 'ulti_practice_replays'
const MAX_PRACTICE_REPLAYS = 20

function toSeatIndex(playerId: string): SeatIndex {
    if (playerId === HUMAN_ID) return 0
    if (playerId === BOT1_ID) return 1
    return 2
}

function toSeatPlayerId(playerId: string): string {
    return `seat-${toSeatIndex(playerId)}`
}

interface PracticeState {
    game: Game
    announceHistory: AnnounceHistoryEntry[]
    actionLog: string[]
    initialHands?: Record<SeatIndex, Card[]>
    replayBidHistory?: BidHistoryEntry[]
    humanTookTalonPending?: boolean
}

interface ResolvingTrick {
    winnerId: string
    phase: 'pause' | 'collect'
    nextStateAfterTrick: PracticeState
}

function getNextPlayer(currentId: string): string {
    return getNextCounterClockwisePlayer(currentId, HUMAN_ID, BOT1_ID, BOT2_ID)
}

function createPracticeState(dealerId: string, roundNumber: number): PracticeState {
    const deck = shuffleDeck(generateDeck())
    const dealt = dealCards(deck)

    const firstBidderId = getNextPlayer(dealerId)
    const thirdPlayerId = getNextPlayer(firstBidderId)

    const initialHandsMap: Record<string, Card[]> = {
        [dealerId]: dealt.player3,
        [firstBidderId]: dealt.player1,
        [thirdPlayerId]: dealt.player2,
    }

    const game: Game = {
        id: `practice-${roundNumber}`,
        room_id: 'practice',
        dealer_id: dealerId,
        active_player_id: firstBidderId,
        status: 'bidding',
        current_bid: null,
        trump_suit: null,
        state: {
            hands: initialHandsMap,
            talon: [],
            biddingHistory: [],
            announcements: [],
            doubles: [],
            currentTrick: [],
            tricksWon: [],
        },
    }

    return {
        game,
        announceHistory: [],
        actionLog: [`${roundNumber}. leosztás: ${PLAYER_NAMES[dealerId]} osztott, ${PLAYER_NAMES[firstBidderId]} kezd (12 lap).`],
        initialHands: {
            0: [...(initialHandsMap[HUMAN_ID] || [])],
            1: [...(initialHandsMap[BOT1_ID] || [])],
            2: [...(initialHandsMap[BOT2_ID] || [])],
        },
        replayBidHistory: [],
        humanTookTalonPending: false,
    }
}

function createArenaState(deal: BenchmarkDeal): PracticeState {
    const game: Game = {
        id: `arena-${deal.dealId}`,
        room_id: 'bot-arena',
        dealer_id: BOT2_ID,
        active_player_id: HUMAN_ID,
        status: 'bidding',
        current_bid: null,
        trump_suit: null,
        state: {
            hands: {
                [HUMAN_ID]: [...deal.hands[0]],
                [BOT1_ID]: [...deal.hands[1]],
                [BOT2_ID]: [...deal.hands[2]],
            },
            talon: [],
            biddingHistory: [],
            announcements: [],
            doubles: [],
            currentTrick: [],
            tricksWon: [],
        },
    }

    return {
        game,
        announceHistory: [],
        actionLog: [`Bot Aréna (${deal.dealId}): ${PLAYER_NAMES[BOT2_ID]} osztott, Te kezdesz (12 lap).`],
        initialHands: {
            0: [...deal.hands[0]],
            1: [...deal.hands[1]],
            2: [...deal.hands[2]],
        },
        replayBidHistory: [],
        humanTookTalonPending: false,
    }
}

function appendLog(logs: string[], entry: string): string[] {
    return [entry, ...logs].slice(0, 6)
}

function prepareCardPlay(
    prev: PracticeState,
    playerId: string,
    card: Card
): { immediateState: PracticeState; resolvingTrick: ResolvingTrick | null } {
    const { game } = prev
    const hands = game.state.hands || {}
    const playerHand = hands[playerId] || []
    const currentTrick = game.state.currentTrick || []
    const currentBid = game.current_bid

    const normalizedBid = currentBid ? normalizeBid(currentBid) : null
    const isNoTrump = normalizedBid
        ? isNoTrumpContract(normalizedBid.baseContract)
        : game.trump_suit === null
    const trumpSuit = (isNoTrump ? null : game.trump_suit) as Suit | null

    const nextHands: Record<string, Card[]> = {
        ...hands,
        [playerId]: playerHand.filter(c => c.id !== card.id),
    }

    const updatedTrick: TrickCard[] = [...currentTrick, { player_id: playerId, card }]
    const playLog = appendLog(
        prev.actionLog,
        `${PLAYER_NAMES[playerId]} kijátszotta: ${SUIT_LABELS[card.suit]} ${card.rank.toUpperCase()}`
    )

    if (updatedTrick.length < 3) {
        return {
            resolvingTrick: null,
            immediateState: {
                ...prev,
                actionLog: playLog,
                game: {
                    ...game,
                    active_player_id: getNextPlayer(playerId),
                    state: {
                        ...game.state,
                        hands: nextHands,
                        currentTrick: updatedTrick,
                    },
                },
            },
        }
    }

    const winnerEntry = resolveTrickWinner(updatedTrick, trumpSuit, isNoTrump)
    const winnerId = winnerEntry!.player_id
    const nextTricksWon = [...(game.state.tricksWon || []), { winner: winnerId, cards: updatedTrick }]
    let nextStatus = game.status
    let nextFinalResult = game.state.finalResult
    let nextLog = appendLog(playLog, `Ütést vitte: ${PLAYER_NAMES[winnerId]} (${nextTricksWon.length}/10)`)

    const baseContract = normalizedBid?.baseContract
    const bidWinnerId = currentBid?.player_id
    const earlyBetliLoss = Boolean(
        baseContract && bidWinnerId && BETLI_CONTRACTS.has(baseContract) && winnerId === bidWinnerId
    )
    const earlyDurchmarsLoss = Boolean(
        baseContract && bidWinnerId && DURCHMARS_CONTRACTS.has(baseContract) && winnerId !== bidWinnerId
    )
    const allHandsEmpty =
        (nextHands[HUMAN_ID]?.length || 0) === 0 &&
        (nextHands[BOT1_ID]?.length || 0) === 0 &&
        (nextHands[BOT2_ID]?.length || 0) === 0

    if (earlyBetliLoss || earlyDurchmarsLoss || allHandsEmpty) {
        nextStatus = 'finished'
        const nextGameState = {
            ...game.state,
            hands: nextHands,
            currentTrick: [],
            tricksWon: nextTricksWon,
        }
        if (currentBid) {
            nextFinalResult = calculateGameScore(
                nextGameState,
                currentBid,
                game.trump_suit,
                HUMAN_ID,
                BOT1_ID,
                BOT2_ID
            )
        }
        if (earlyBetliLoss) {
            nextLog = appendLog(nextLog, `Betli elbukva: ${PLAYER_NAMES[bidWinnerId!]} vitt egy ütést!`)
        } else if (earlyDurchmarsLoss) {
            nextLog = appendLog(nextLog, `Durchmars elbukva: ${PLAYER_NAMES[winnerId]} vitt egy ütést!`)
        }
    }

    const immediateState: PracticeState = {
        ...prev,
        actionLog: playLog,
        game: {
            ...game,
            state: {
                ...game.state,
                hands: nextHands,
                currentTrick: updatedTrick,
            },
        },
    }

    const nextStateAfterTrick: PracticeState = {
        ...prev,
        actionLog: nextLog,
        game: {
            ...game,
            status: nextStatus,
            active_player_id: winnerId,
            state: {
                ...game.state,
                hands: nextHands,
                currentTrick: [],
                tricksWon: nextTricksWon,
                finalResult: nextFinalResult,
            },
        },
    }

    return {
        immediateState,
        resolvingTrick: {
            winnerId,
            phase: 'pause',
            nextStateAfterTrick,
        },
    }
}

type BotConfig = { level: BotLevel; version: BotVersion }
type BotConfigs = { 'bot-1': BotConfig; 'bot-2': BotConfig }

const DEFAULT_BOT_CONFIGS: BotConfigs = {
    'bot-1': { level: 'L2', version: 'v02' },
    'bot-2': { level: 'L2', version: 'v02' },
}

const BOT_LEVEL_OPTIONS: { level: BotLevel; subtitle: string; title: string }[] = [
    { level: 'L1', subtitle: 'Alap', title: 'L1 (Alap)' },
    { level: 'L2', subtitle: 'Taktikus', title: 'L2 (Taktikus)' },
    { level: 'L3', subtitle: 'Mester', title: 'L3 (Mester)' },
]

function formatBotLabel(botId: 'bot-1' | 'bot-2', botConfigs: BotConfigs): string {
    const cfg = botConfigs[botId]
    return `${PLAYER_NAMES[botId]} [${cfg.level} ${cfg.version}]`
}

function advanceBotTurn(
    prev: PracticeState,
    botConfigs: BotConfigs
): { nextState: PracticeState; resolvingTrick: ResolvingTrick | null } {
    const { game } = prev
    const botId = game.active_player_id
    if (botId !== BOT1_ID && botId !== BOT2_ID) return { nextState: prev, resolvingTrick: null }

    const { level: botLevel, version: botVersion } = botConfigs[botId]

    const hands = game.state.hands || {}
    const botHand = hands[botId] || []
    const botName = PLAYER_NAMES[botId]

    if (game.status === 'bidding') {
        const decision = chooseBotBidByVersion(botVersion, botLevel, {
            playerId: botId,
            hand: botHand,
            talon: game.state.talon || [],
            currentHighestBid: game.current_bid,
            isFirstBidder: botHand.length === 12,
        })

        if (decision.action === 'pass') {
            const nextHistory = [...(game.state.biddingHistory || []), { player_id: botId, bid: 'pass' as const }]
            const consecutivePasses = nextHistory.slice(-3).filter(h => h.bid === 'pass').length
            let nextStatus: GameStatus = game.status
            let nextActive = getNextPlayer(botId)
            let nextTrumpSuit = game.trump_suit
            let nextActionLog = appendLog(prev.actionLog, `${botName} passzolt.`)

            if (game.current_bid && (botId === game.current_bid.player_id || consecutivePasses >= 3)) {
                nextActive = game.current_bid.player_id
                const { needsTrumpSelection, autoTrumpSuit } = resolveAutoTrumpSelection(game.current_bid)
                if (needsTrumpSelection) {
                    nextStatus = 'trump_selection'
                } else {
                    nextStatus = 'announce'
                    nextTrumpSuit = autoTrumpSuit
                    if (autoTrumpSuit === 'piros') {
                        nextActionLog = appendLog(nextActionLog, 'Adu automatikusan: ♥ Piros')
                    }
                }
            }

            const botSeat = toSeatIndex(botId)
            const botSeatPlayerId = `seat-${botSeat}`

            return {
                nextState: {
                    ...prev,
                    actionLog: nextActionLog,
                    replayBidHistory: [
                        ...(prev.replayBidHistory || []),
                        { seat: botSeat, playerId: botSeatPlayerId, action: 'pass' },
                    ],
                    game: {
                        ...game,
                        status: nextStatus,
                        active_player_id: nextActive,
                        trump_suit: nextTrumpSuit,
                        state: {
                            ...game.state,
                            biddingHistory: nextHistory,
                        },
                    },
                },
                resolvingTrick: null,
            }
        }

        if (decision.action === 'take_talon') {
            const currentTalon = game.state.talon || []
            const combined = [...botHand, ...currentTalon]
            const dropIds = decision.droppedCards ?? chooseBotDropCards(combined)
            const dropSet = new Set(dropIds)
            const droppedObjects = combined.filter(c => dropSet.has(c.id))
            const keptHand = combined.filter(c => !dropSet.has(c.id))
            const bid = decision.bid ?? createBid({ baseContract: 'parti', player_id: botId })
            const botSeat = toSeatIndex(botId)
            const botSeatPlayerId = `seat-${botSeat}`

            return {
                nextState: {
                    ...prev,
                    actionLog: appendLog(prev.actionLog, `${botName} felvette a talont és bemondta: ${bid.name}`),
                    replayBidHistory: [
                        ...(prev.replayBidHistory || []),
                        {
                            seat: botSeat,
                            playerId: botSeatPlayerId,
                            action: 'take_talon',
                            bid: { ...bid, player_id: botSeatPlayerId },
                            droppedCards: [dropIds[0], dropIds[1]],
                        },
                    ],
                    game: {
                        ...game,
                        current_bid: bid,
                        active_player_id: getNextPlayer(botId),
                        state: {
                            ...game.state,
                            hands: { ...hands, [botId]: keptHand },
                            talon: droppedObjects,
                            biddingHistory: [...(game.state.biddingHistory || []), { player_id: botId, bid }],
                        },
                    },
                },
                resolvingTrick: null,
            }
        }

        // place_bid (12-card first bidder or 10-card opening)
        const bid = decision.bid ?? createBid({ baseContract: 'parti', player_id: botId })
        let nextBotHand = botHand
        let nextTalon = game.state.talon || []
        let droppedPair: [string, string] | undefined

        if (botHand.length === 12) {
            const dropIds = decision.droppedCards ?? chooseBotDropCards(botHand)
            const dropSet = new Set(dropIds)
            nextTalon = botHand.filter(c => dropSet.has(c.id))
            nextBotHand = botHand.filter(c => !dropSet.has(c.id))
            droppedPair = [dropIds[0], dropIds[1]]
        }

        const botSeat = toSeatIndex(botId)
        const botSeatPlayerId = `seat-${botSeat}`

        return {
            nextState: {
                ...prev,
                actionLog: appendLog(prev.actionLog, `${botName} bemondta: ${bid.name}`),
                replayBidHistory: [
                    ...(prev.replayBidHistory || []),
                    {
                        seat: botSeat,
                        playerId: botSeatPlayerId,
                        action: 'place_bid',
                        bid: { ...bid, player_id: botSeatPlayerId },
                        droppedCards: droppedPair,
                    },
                ],
                game: {
                    ...game,
                    current_bid: bid,
                    active_player_id: getNextPlayer(botId),
                    state: {
                        ...game.state,
                        hands: { ...hands, [botId]: nextBotHand },
                        talon: nextTalon,
                        biddingHistory: [...(game.state.biddingHistory || []), { player_id: botId, bid }],
                    },
                },
            },
            resolvingTrick: null,
        }
    }

    if (game.status === 'trump_selection' && game.current_bid) {
        const chosenSuit = chooseBotTrump(botHand, game.current_bid)
        const normalized = normalizeBid(game.current_bid)
        const updatedBid =
            chosenSuit === 'piros' && !normalized.isPiros
                ? createBid({ ...normalized, isPiros: true, player_id: game.current_bid.player_id })
                : game.current_bid

        return {
            nextState: {
                ...prev,
                actionLog: appendLog(prev.actionLog, `${botName} adut választott: ${SUIT_LABELS[chosenSuit]}`),
                game: {
                    ...game,
                    trump_suit: chosenSuit,
                    current_bid: updatedBid,
                    status: 'announce',
                },
            },
            resolvingTrick: null,
        }
    }

    if (game.status === 'announce' && game.current_bid) {
        const currentBid = game.current_bid
        const normalized = normalizeBid(currentBid)
        const existingAnnouncements = (game.state.announcements || []).map(a => ({
            player_id: a.player_id,
            suit: a.suit as Suit,
            type: a.type,
        }))
        const doubles = game.state.doubles || []

        const decision = chooseBotAnnounce({
            playerId: botId,
            hand: botHand,
            trumpSuit: (game.trump_suit as Suit | null) ?? null,
            currentBid,
            existingAnnouncements,
            doubles,
            isBidder: currentBid.player_id === botId,
        })

        // Restrict 20/40 to Parti-based contracts just like /api/game/announce
        if (decision.action === 'announce_20_40' && normalized.baseContract === 'parti') {
            const nextAnnouncements = [
                ...(game.state.announcements || []),
                { player_id: botId, type: decision.type, suit: decision.suit },
            ]
            return {
                nextState: {
                    ...prev,
                    announceHistory: [...prev.announceHistory, { player_id: botId, action: 'announced' }],
                    actionLog: appendLog(prev.actionLog, `${botName} jelentette: ${decision.type} (${SUIT_LABELS[decision.suit]})`),
                    game: {
                        ...game,
                        state: {
                            ...game.state,
                            announcements: nextAnnouncements,
                        },
                    },
                },
                resolvingTrick: null,
            }
        }

        if (decision.action === 'double') {
            const isBotBidder = currentBid.player_id === botId
            const doubleResult = applyDoubleToState({
                doubles: doubles.filter(
                    (d): d is { player_id: string; type: 'kontra' | 'rekontra'; component?: string } =>
                        d.type === 'kontra' || d.type === 'rekontra'
                ),
                playerId: botId,
                isBidWinner: isBotBidder,
                currentBid,
                requestedType: isBotBidder ? 'rekontra' : 'kontra',
                requestedComponent: decision.component,
            })
            if (doubleResult.ok) {
                const labels = doubleResult.addedEntries
                    .map(entry => formatDoubleLabel(entry, currentBid))
                    .join(', ')
                return {
                    nextState: {
                        ...prev,
                        announceHistory: [...prev.announceHistory, { player_id: botId, action: 'doubled' }],
                        actionLog: appendLog(prev.actionLog, `${botName} mondta: ${labels}`),
                        game: {
                            ...game,
                            state: {
                                ...game.state,
                                doubles: [...doubles, ...doubleResult.addedEntries],
                            },
                        },
                    },
                    resolvingTrick: null,
                }
            }
        }

        // Pass
        const nextHistory: AnnounceHistoryEntry[] = [...prev.announceHistory, { player_id: botId, action: 'pass' }]
        const passes = nextHistory.slice(-3).filter(h => h.action === 'pass').length
        const finishAnnounce = passes >= 3

        return {
            nextState: {
                ...prev,
                announceHistory: nextHistory,
                actionLog: appendLog(prev.actionLog, `${botName} tovább passzolt.`),
                game: {
                    ...game,
                    status: finishAnnounce ? 'playing' : 'announce',
                    active_player_id: finishAnnounce ? currentBid.player_id : getNextPlayer(botId),
                },
            },
            resolvingTrick: null,
        }
    }

    if (game.status === 'playing' && game.current_bid) {
        const currentTrick = game.state.currentTrick || []
        const leadCard = currentTrick.length > 0 ? currentTrick[0].card : null
        const trumpSuit = (game.trump_suit as Suit | null) ?? null
        const chosenCard = chooseBotCardByVersion(botVersion, botLevel, {
            hand: botHand,
            leadCard,
            trickCards: currentTrick,
            trumpSuit,
            currentBid: game.current_bid,
            isBidder: game.current_bid.player_id === botId,
            tricksWon: game.state.tricksWon || [],
        })
        const { immediateState, resolvingTrick } = prepareCardPlay(prev, botId, chosenCard)
        return { nextState: immediateState, resolvingTrick }
    }

    return { nextState: prev, resolvingTrick: null }
}

const PRACTICE_SESSION_STORAGE_PREFIX = 'ulti_practice_session_'

interface PersistedPracticeSession {
    practiceId: string
    hasStarted: boolean
    roundNumber: number
    arenaDealId: string | null
    botConfigs: BotConfigs
    practice: PracticeState
}

function generatePracticeId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return `p-${crypto.randomUUID().slice(0, 8)}`
    }
    return `p-${Date.now().toString(36)}`
}

function updatePracticeUrl(nextPracticeId: string | null) {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    if (nextPracticeId) {
        params.set('practiceId', nextPracticeId)
    } else {
        params.delete('practiceId')
    }
    const query = params.toString()
    const nextUrl = query ? `${window.location.pathname}?${query}` : window.location.pathname
    window.history.replaceState(null, '', nextUrl)
}

export default function PracticePage() {
    const router = useRouter()
    const [practiceId, setPracticeId] = useState<string | null>(null)
    const [arenaDealId, setArenaDealId] = useState<string | null>(null)
    const [roundNumber, setRoundNumber] = useState(1)
    const [practice, setPractice] = useState<PracticeState>(() => createPracticeState(HUMAN_ID, 1))
    const [resolvingTrick, setResolvingTrick] = useState<ResolvingTrick | null>(null)
    const [selectedCardId, setSelectedCardId] = useState<string | undefined>()
    const [talonCardIds, setTalonCardIds] = useState<string[]>([])
    const [errorBanner, setErrorBanner] = useState<string | null>(null)
    const [botConfigs, setBotConfigs] = useState<BotConfigs>(DEFAULT_BOT_CONFIGS)
    const [hasStarted, setHasStarted] = useState(false)
    const savedRoundRef = useRef<string | null>(null)

    const { game, actionLog } = practice
    const myHand = game.state.hands?.[HUMAN_ID] || []
    const bot1Hand = game.state.hands?.[BOT1_ID] || []
    const bot2Hand = game.state.hands?.[BOT2_ID] || []

    const isMyTurn = game.active_player_id === HUMAN_ID
    const isBiddingPhase = game.status === 'bidding'
    const isTrumpSelectionPhase = game.status === 'trump_selection'
    const isAnnouncePhase = game.status === 'announce'
    const isPlayingPhase = game.status === 'playing'
    const isFinishedPhase = game.status === 'finished'

    const [soundMuted, setSoundMutedState] = useState(false)
    const prevIsMyTurnRef = useRef(isMyTurn)
    const prevIsFinishedRef = useRef(isFinishedPhase)

    useEffect(() => {
        const t = setTimeout(() => setSoundMutedState(isSoundMuted()), 0)
        return () => clearTimeout(t)
    }, [])

    useEffect(() => {
        if (isMyTurn && !prevIsMyTurnRef.current && !isFinishedPhase) {
            playTurnChime()
        }
        prevIsMyTurnRef.current = isMyTurn
    }, [isMyTurn, isFinishedPhase])

    useEffect(() => {
        const myDelta = game.state.finalResult?.scores?.[HUMAN_ID]?.moneyDelta ?? 0
        if (isFinishedPhase && !prevIsFinishedRef.current && myDelta > 0) {
            playWinFanfare()
        }
        prevIsFinishedRef.current = isFinishedPhase
    }, [isFinishedPhase, game.state.finalResult])

    const handleToggleSound = () => {
        setSoundMutedState(toggleSoundMuted())
    }

    // Restore saved session from ?practiceId=... or load Bot Arena deal if ?arenaDealId=... / ?dealId=... is present
    useEffect(() => {
        if (typeof window === 'undefined') return
        const params = new URLSearchParams(window.location.search)
        const urlPracticeId = params.get('practiceId')

        if (urlPracticeId) {
            try {
                const raw = window.localStorage.getItem(`${PRACTICE_SESSION_STORAGE_PREFIX}${urlPracticeId}`)
                if (raw) {
                    const parsed = JSON.parse(raw) as Partial<PersistedPracticeSession>
                    if (
                        parsed &&
                        parsed.practiceId === urlPracticeId &&
                        parsed.practice &&
                        parsed.practice.game &&
                        parsed.botConfigs
                    ) {
                        const restoredRound = typeof parsed.roundNumber === 'number' ? parsed.roundNumber : 1
                        const restoredPracticeId = parsed.practiceId
                        const restoredArenaDealId = parsed.arenaDealId ?? null
                        const restoredBotConfigs = parsed.botConfigs
                        const restoredPractice = parsed.practice
                        const restoredHasStarted = Boolean(parsed.hasStarted)
                        if (restoredPractice.game.status === 'finished') {
                            savedRoundRef.current = `${restoredPractice.game.id}:${restoredRound}`
                        }
                        queueMicrotask(() => {
                            setPracticeId(restoredPracticeId)
                            setRoundNumber(restoredRound)
                            setArenaDealId(restoredArenaDealId)
                            setBotConfigs(restoredBotConfigs)
                            setPractice(restoredPractice)
                            setHasStarted(restoredHasStarted)
                        })
                        return
                    }
                }
            } catch {
                // Ignore malformed saved session and fall back to normal initialization
            }
        }

        const dealId = params.get('arenaDealId') ?? params.get('dealId')
        if (!dealId) return
        const deal = BENCHMARK_DEALS.find(d => d.dealId === dealId)
        if (deal) {
            const nextId = generatePracticeId()
            updatePracticeUrl(nextId)
            queueMicrotask(() => {
                setPracticeId(nextId)
                setArenaDealId(deal.dealId)
                setPractice(createArenaState(deal))
                setHasStarted(true)
            })
        }
    }, [])

    // Persist active or finished practice session to localStorage
    useEffect(() => {
        if (typeof window === 'undefined' || !practiceId || !hasStarted) return
        const cleanPractice = resolvingTrick ? resolvingTrick.nextStateAfterTrick : practice
        const payload: PersistedPracticeSession = {
            practiceId,
            hasStarted,
            roundNumber,
            arenaDealId,
            botConfigs,
            practice: cleanPractice,
        }
        try {
            window.localStorage.setItem(`${PRACTICE_SESSION_STORAGE_PREFIX}${practiceId}`, JSON.stringify(payload))
        } catch {
            // Ignore localStorage quota or privacy mode errors
        }
    }, [practiceId, hasStarted, roundNumber, arenaDealId, botConfigs, practice, resolvingTrick])

    // Save finished practice match to Supabase and track analytics once per round
    useEffect(() => {
        if (game.status !== 'finished' || !game.state.finalResult) return

        const roundKey = `${game.id}:${roundNumber}`
        if (savedRoundRef.current === roundKey) return
        savedRoundRef.current = roundKey

        const finalResult = game.state.finalResult
        const humanScore = finalResult.scores[HUMAN_ID]?.moneyDelta ?? 0
        const bot1Score = finalResult.scores[BOT1_ID]?.moneyDelta ?? 0
        const bot2Score = finalResult.scores[BOT2_ID]?.moneyDelta ?? 0

        try {
            const rawTricks = game.state.tricksWon || []
            const tricks: TrickReplay[] = rawTricks.map((t, idx) => {
                const cards = t.cards.map(c => ({
                    seat: toSeatIndex(c.player_id),
                    playerId: toSeatPlayerId(c.player_id),
                    card: c.card,
                }))
                const cardPoints = cards.reduce(
                    (sum, tc) => sum + (tc.card.rank === 'asz' || tc.card.rank === 'x' ? 10 : 0),
                    0
                )
                return {
                    trickIndex: idx,
                    leadSeat: cards[0]?.seat ?? 0,
                    cards,
                    winnerSeat: toSeatIndex(t.winner),
                    points: cardPoints + (idx === rawTricks.length - 1 ? 10 : 0),
                }
            })

            const rawBid = game.current_bid ?? createBid({ baseContract: 'parti', player_id: HUMAN_ID })
            const bidderSeat = toSeatIndex(rawBid.player_id)
            const bidderId = `seat-${bidderSeat}`
            const replayEntry: HandReplay = {
                dealId: arenaDealId
                    ? `${arenaDealId}-r${roundNumber}-${Date.now().toString(36)}`
                    : `practice-r${roundNumber}-${Date.now().toString(36)}`,
                seed: 0,
                initialHands: practice.initialHands ?? { 0: [], 1: [], 2: [] },
                talon: game.state.talon || [],
                bidHistory: practice.replayBidHistory ?? [],
                finalContract: {
                    bidderSeat,
                    bidderId,
                    bid: { ...rawBid, player_id: bidderId },
                    trumpSuit: (game.trump_suit as Suit | null) ?? null,
                },
                announcements: (game.state.announcements || []).map(a => ({
                    seat: toSeatIndex(a.player_id),
                    playerId: toSeatPlayerId(a.player_id),
                    suit: a.suit as Suit,
                    type: a.type,
                })),
                doubles: (game.state.doubles || [])
                    .filter(d => d.type === 'kontra' || d.type === 'rekontra')
                    .map(d => ({
                        seat: toSeatIndex(d.player_id),
                        playerId: toSeatPlayerId(d.player_id),
                        type: d.type as DoubleEntryReplay['type'],
                        ...(d.component ? { component: d.component } : {}),
                    })),
                tricks,
                finalScores: {
                    0: humanScore,
                    1: bot1Score,
                    2: bot2Score,
                },
                bidderWon: finalResult.bidSuccessful,
            }

            const existingRaw = window.localStorage.getItem(PRACTICE_REPLAYS_STORAGE_KEY)
            const existingParsed = existingRaw ? JSON.parse(existingRaw) : []
            const existingList: HandReplay[] = Array.isArray(existingParsed) ? existingParsed : []
            const nextReplays = [replayEntry, ...existingList].slice(0, MAX_PRACTICE_REPLAYS)
            window.localStorage.setItem(PRACTICE_REPLAYS_STORAGE_KEY, JSON.stringify(nextReplays))
        } catch {
            // Ignore localStorage quota or privacy mode errors
        }

        void trackEvent('game_finished', {
            mode: 'practice',
            round_number: roundNumber,
            arena_deal_id: arenaDealId,
            bid_name: game.current_bid?.name ?? null,
            bid_successful: finalResult.bidSuccessful,
            human_score: humanScore,
            bot1_level: botConfigs[BOT1_ID].level,
            bot1_version: botConfigs[BOT1_ID].version,
            bot2_level: botConfigs[BOT2_ID].level,
            bot2_version: botConfigs[BOT2_ID].version,
        })

        const persistMatch = async () => {
            try {
                const supabase = createClient()
                const { data: { user } } = await supabase.auth.getUser()
                if (!user?.id) return

                await recordPracticeMatch(supabase, {
                    user_id: user.id,
                    round_number: roundNumber,
                    arena_deal_id: arenaDealId,
                    bot1_name: PLAYER_NAMES[BOT1_ID],
                    bot1_level: botConfigs[BOT1_ID].level,
                    bot1_version: botConfigs[BOT1_ID].version,
                    bot2_name: PLAYER_NAMES[BOT2_ID],
                    bot2_level: botConfigs[BOT2_ID].level,
                    bot2_version: botConfigs[BOT2_ID].version,
                    bid_name: game.current_bid?.name ?? null,
                    bid_base_value: game.current_bid?.baseValue ?? null,
                    bidder_seat: game.current_bid?.player_id ?? null,
                    trump_suit: game.trump_suit ?? null,
                    bid_successful: finalResult.bidSuccessful,
                    human_score: humanScore,
                    bot1_score: bot1Score,
                    bot2_score: bot2Score,
                    final_result: finalResult,
                })
            } catch (err: unknown) {
                console.warn('[practice] Failed to persist match:', err)
            }
        }

        void persistMatch()
    }, [
        game.id,
        game.status,
        game.state.finalResult,
        game.state.tricksWon,
        game.state.talon,
        game.state.announcements,
        game.state.doubles,
        game.current_bid,
        game.trump_suit,
        roundNumber,
        arenaDealId,
        botConfigs,
        practice.initialHands,
        practice.replayBidHistory,
    ])

    // Save Bot Arena result to localStorage when finished
    useEffect(() => {
        if (!arenaDealId || game.status !== 'finished' || !game.state.finalResult) return
        try {
            const raw = localStorage.getItem('ulti_bot_arena_results')
            const existing = raw ? JSON.parse(raw) : {}
            const finalResult = game.state.finalResult
            const humanScore = finalResult.scores[HUMAN_ID]?.moneyDelta ?? 0
            const bidderIsHuman = game.current_bid?.player_id === HUMAN_ID
            const finalScores = Object.fromEntries(
                Object.entries(finalResult.scores).map(([seat, entry]) => [seat, entry?.moneyDelta ?? 0])
            )
            const arenaResult = {
                dealId: arenaDealId,
                contractName: game.current_bid?.name || 'Passz',
                trumpSuit: game.trump_suit,
                bidderIsHuman,
                bidderSeat: game.current_bid?.player_id,
                bidSuccessful: finalResult.bidSuccessful,
                humanWon: bidderIsHuman ? finalResult.bidSuccessful : !finalResult.bidSuccessful,
                humanScore,
                finalScores,
                playedAt: new Date().toISOString(),
            }
            existing[arenaDealId] = arenaResult
            localStorage.setItem('ulti_bot_arena_results', JSON.stringify(existing))

            fetch('/api/bot-arena/save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    dealId: arenaDealId,
                    humanResult: arenaResult,
                }),
            }).catch(() => {})
        } catch {
            // ignore storage errors
        }
    }, [arenaDealId, game.status, game.state.finalResult, game.current_bid, game.trump_suit])

    // Trick resolution animation state machine (1200ms pause -> 550ms slide-to-winner)
    useEffect(() => {
        if (!resolvingTrick) return

        if (resolvingTrick.phase === 'pause') {
            const timer = setTimeout(() => {
                setResolvingTrick(prev => (prev ? { ...prev, phase: 'collect' } : null))
            }, 1200)
            return () => clearTimeout(timer)
        }

        const timer = setTimeout(() => {
            setPractice(resolvingTrick.nextStateAfterTrick)
            setResolvingTrick(null)
        }, 550)
        return () => clearTimeout(timer)
    }, [resolvingTrick])

    // Automatic bot turn execution
    useEffect(() => {
        if (!hasStarted) return
        if (resolvingTrick !== null) return
        if (game.status === 'finished') return
        if (game.active_player_id === HUMAN_ID) return

        const timer = setTimeout(() => {
            const outcome = advanceBotTurn(practice, botConfigs)
            setPractice(outcome.nextState)
            if (outcome.resolvingTrick) {
                setResolvingTrick(outcome.resolvingTrick)
            }
        }, 650)

        return () => clearTimeout(timer)
    }, [hasStarted, resolvingTrick, practice, game.status, game.active_player_id, botConfigs])

    const handleNextGame = useCallback(() => {
        if (arenaDealId) {
            router.push('/bot-arena')
            return
        }
        const nextRound = roundNumber + 1
        const nextDealer = getNextPlayer(game.dealer_id)
        const nextId = generatePracticeId()
        setPracticeId(nextId)
        updatePracticeUrl(nextId)
        setRoundNumber(nextRound)
        setResolvingTrick(null)
        setSelectedCardId(undefined)
        setTalonCardIds([])
        setErrorBanner(null)
        setPractice(createPracticeState(nextDealer, nextRound))
    }, [arenaDealId, router, roundNumber, game.dealer_id])

    const handleBid = (bidId: string, selectedBid?: Bid) => {
        if (!isMyTurn || !isBiddingPhase) return
        setErrorBanner(null)

        if (bidId === 'take_talon') {
            if (myHand.length !== 10 || (game.state.talon?.length || 0) !== 2) {
                setErrorBanner('Csak 10 lappal és elérhető talonnal veheted fel a talont!')
                return
            }
            setPractice(prev => ({
                ...prev,
                actionLog: appendLog(prev.actionLog, 'Te felvetted a talont.'),
                humanTookTalonPending: true,
                game: {
                    ...prev.game,
                    state: {
                        ...prev.game.state,
                        hands: {
                            ...(prev.game.state.hands || {}),
                            [HUMAN_ID]: [...myHand, ...(prev.game.state.talon || [])],
                        },
                        talon: [],
                    },
                },
            }))
            return
        }

        if (bidId === 'pass' || selectedBid?.baseContract === 'pass') {
            if (myHand.length === 12) {
                setErrorBanner('12 lappal nem passzolhatsz, licitálnod kell!')
                return
            }
            setPractice(prev => {
                const nextHistory = [...(prev.game.state.biddingHistory || []), { player_id: HUMAN_ID, bid: 'pass' as const }]
                const consecutivePasses = nextHistory.slice(-3).filter(h => h.bid === 'pass').length
                let nextStatus = prev.game.status
                let nextActive = getNextPlayer(HUMAN_ID)
                let nextTrumpSuit = prev.game.trump_suit
                let nextActionLog = appendLog(prev.actionLog, 'Te passzoltál.')

                if (prev.game.current_bid && (HUMAN_ID === prev.game.current_bid.player_id || consecutivePasses >= 3)) {
                    nextActive = prev.game.current_bid.player_id
                    const { needsTrumpSelection, autoTrumpSuit } = resolveAutoTrumpSelection(prev.game.current_bid)
                    if (needsTrumpSelection) {
                        nextStatus = 'trump_selection'
                    } else {
                        nextStatus = 'announce'
                        nextTrumpSuit = autoTrumpSuit
                        if (autoTrumpSuit === 'piros') {
                            nextActionLog = appendLog(nextActionLog, 'Adu automatikusan: ♥ Piros')
                        }
                    }
                }

                return {
                    ...prev,
                    actionLog: nextActionLog,
                    replayBidHistory: [
                        ...(prev.replayBidHistory || []),
                        { seat: 0, playerId: 'seat-0', action: 'pass' },
                    ],
                    game: {
                        ...prev.game,
                        status: nextStatus,
                        active_player_id: nextActive,
                        trump_suit: nextTrumpSuit,
                        state: {
                            ...prev.game.state,
                            biddingHistory: nextHistory,
                        },
                    },
                }
            })
            return
        }

        let bidObj: Bid | null = null
        if (selectedBid) {
            if (selectedBid.baseContract) {
                try {
                    bidObj = createBid({
                        id: selectedBid.id,
                        baseContract: selectedBid.baseContract,
                        hasUlti: selectedBid.hasUlti,
                        hasNegyAsz: selectedBid.hasNegyAsz,
                        isPiros: selectedBid.isPiros,
                        player_id: HUMAN_ID,
                    })
                } catch {
                    setErrorBanner('Érvénytelen licit kombináció!')
                    return
                }
            } else {
                bidObj = { ...selectedBid, player_id: HUMAN_ID }
            }
        } else {
            const matchedBid = AVAILABLE_BIDS.find(b => b.id === bidId)
            if (matchedBid) {
                bidObj = { ...matchedBid, player_id: HUMAN_ID }
            }
        }

        if (!bidObj) {
            setErrorBanner('Érvénytelen licitálási kód!')
            return
        }
        if (!isValidNextBid(game.current_bid, bidObj)) {
            setErrorBanner('A licitnek nagyobbnak kell lennie az eddiginél!')
            return
        }

        let nextHand = myHand
        let nextTalon = game.state.talon || []

        if (myHand.length === 12) {
            if (talonCardIds.length !== 2 || talonCardIds[0] === talonCardIds[1]) {
                setErrorBanner('Válassz ki 2 különböző lapot a talonba!')
                return
            }
            const dropSet = new Set(talonCardIds)
            nextTalon = myHand.filter(c => dropSet.has(c.id))
            nextHand = myHand.filter(c => !dropSet.has(c.id))
        }

        const droppedPair: [string, string] | undefined =
            myHand.length === 12 ? [talonCardIds[0], talonCardIds[1]] : undefined

        setTalonCardIds([])
        setPractice(prev => ({
            ...prev,
            actionLog: appendLog(prev.actionLog, `Te bemondtad: ${bidObj.name}`),
            humanTookTalonPending: false,
            replayBidHistory: [
                ...(prev.replayBidHistory || []),
                {
                    seat: 0,
                    playerId: 'seat-0',
                    action: prev.humanTookTalonPending ? 'take_talon' : 'place_bid',
                    bid: { ...bidObj, player_id: 'seat-0' },
                    droppedCards: droppedPair,
                },
            ],
            game: {
                ...prev.game,
                current_bid: bidObj,
                active_player_id: getNextPlayer(HUMAN_ID),
                state: {
                    ...prev.game.state,
                    hands: {
                        ...(prev.game.state.hands || {}),
                        [HUMAN_ID]: nextHand,
                    },
                    talon: nextTalon,
                    biddingHistory: [...(prev.game.state.biddingHistory || []), { player_id: HUMAN_ID, bid: bidObj }],
                },
            },
        }))
    }

    const handleSelectTrump = (suit: string) => {
        if (!isMyTurn || !isTrumpSelectionPhase) return
        setErrorBanner(null)
        const typedSuit = suit as Suit

        setPractice(prev => {
            const currentBid = prev.game.current_bid
            let updatedBid = currentBid
            if (currentBid) {
                const normalized = normalizeBid(currentBid)
                if (typedSuit === 'piros' && !normalized.isPiros) {
                    updatedBid = createBid({ ...normalized, isPiros: true, player_id: currentBid.player_id })
                }
            }

            return {
                ...prev,
                actionLog: appendLog(prev.actionLog, `Adu kiválasztva: ${SUIT_LABELS[typedSuit]}`),
                game: {
                    ...prev.game,
                    trump_suit: typedSuit,
                    current_bid: updatedBid,
                    status: 'announce',
                },
            }
        })
    }

    const handleAnnounce = (action: AnnounceAction) => {
        if (!isMyTurn || !isAnnouncePhase) return
        setErrorBanner(null)

        if (action.type === 'announce_20_40') {
            if (!game.current_bid || normalizeBid(game.current_bid).baseContract !== 'parti') {
                setErrorBanner('20 vagy 40 csak Parti alapú játékban jelenthető!')
                return
            }
            const { suit, type } = action.payload
            setPractice(prev => ({
                ...prev,
                announceHistory: [...prev.announceHistory, { player_id: HUMAN_ID, action: 'announced' }],
                actionLog: appendLog(prev.actionLog, `Te jelentetted: ${type} (${SUIT_LABELS[suit as Suit]})`),
                game: {
                    ...prev.game,
                    state: {
                        ...prev.game.state,
                        announcements: [
                            ...(prev.game.state.announcements || []),
                            { player_id: HUMAN_ID, type, suit },
                        ],
                    },
                },
            }))
            return
        }

        if (action.type === 'double') {
            if (!game.current_bid) {
                setErrorBanner('Nincs aktív licit!')
                return
            }
            const doubles = game.state.doubles || []
            const doubleResult = applyDoubleToState({
                doubles: doubles.filter(
                    (d): d is { player_id: string; type: 'kontra' | 'rekontra'; component?: string } =>
                        d.type === 'kontra' || d.type === 'rekontra'
                ),
                playerId: HUMAN_ID,
                isBidWinner: game.current_bid.player_id === HUMAN_ID,
                currentBid: game.current_bid,
                requestedType: action.payload.type,
                requestedComponent: action.payload.component,
            })
            if (!doubleResult.ok) {
                setErrorBanner(doubleResult.error)
                return
            }
            const labels = doubleResult.addedEntries
                .map(entry => formatDoubleLabel(entry, game.current_bid))
                .join(', ')
            setPractice(prev => ({
                ...prev,
                announceHistory: [...prev.announceHistory, { player_id: HUMAN_ID, action: 'doubled' }],
                actionLog: appendLog(prev.actionLog, `Te mondtad: ${labels}`),
                game: {
                    ...prev.game,
                    state: {
                        ...prev.game.state,
                        doubles: [
                            ...(prev.game.state.doubles || []),
                            ...doubleResult.addedEntries,
                        ],
                    },
                },
            }))
            return
        }

        if (action.type === 'throw_in') {
            if (!game.current_bid || (game.state.doubles?.length || 0) === 0) {
                setErrorBanner('Bedobás csak kontra esetén lehetséges!')
                return
            }
            setPractice(prev => {
                const nextHistory: AnnounceHistoryEntry[] = [...prev.announceHistory, { player_id: HUMAN_ID, action: 'throw_in' }]
                const finalResult = calculateGameScore(
                    prev.game.state,
                    prev.game.current_bid!,
                    prev.game.trump_suit,
                    HUMAN_ID,
                    BOT1_ID,
                    BOT2_ID
                )
                return {
                    ...prev,
                    announceHistory: nextHistory,
                    actionLog: appendLog(prev.actionLog, 'Bedobás kontrával — a játék véget ért!'),
                    game: {
                        ...prev.game,
                        status: 'finished',
                        state: {
                            ...prev.game.state,
                            finalResult,
                        },
                    },
                }
            })
            return
        }

        // pass
        setPractice(prev => {
            const nextHistory: AnnounceHistoryEntry[] = [...prev.announceHistory, { player_id: HUMAN_ID, action: 'pass' }]
            const passes = nextHistory.slice(-3).filter(h => h.action === 'pass').length
            const finishAnnounce = passes >= 3

            return {
                ...prev,
                announceHistory: nextHistory,
                actionLog: appendLog(prev.actionLog, 'Te tovább passzoltál.'),
                game: {
                    ...prev.game,
                    status: finishAnnounce ? 'playing' : 'announce',
                    active_player_id: finishAnnounce
                        ? (prev.game.current_bid?.player_id || getNextPlayer(prev.game.dealer_id))
                        : getNextPlayer(HUMAN_ID),
                },
            }
        })
    }

    const handlePlayCard = (card: Card) => {
        if (!isMyTurn || resolvingTrick !== null) return
        setErrorBanner(null)

        if (isBiddingPhase && myHand.length === 12) {
            if (talonCardIds.includes(card.id)) {
                setTalonCardIds(talonCardIds.filter(id => id !== card.id))
            } else if (talonCardIds.length < 2) {
                setTalonCardIds([...talonCardIds, card.id])
            }
            return
        }

        if (!isPlayingPhase) return

        if (selectedCardId === card.id) {
            const currentTrick = game.state.currentTrick || []
            const trickCards = currentTrick.map(t => t.card)
            const leadCard = trickCards.length > 0 ? trickCards[0] : null
            const normalized = game.current_bid ? normalizeBid(game.current_bid) : null
            const isNoTrump = normalized ? isNoTrumpContract(normalized.baseContract) : game.trump_suit === null
            const trumpSuit = (isNoTrump ? null : game.trump_suit) as Suit | null

            const validation = validatePlay(card, myHand, leadCard, trickCards, trumpSuit, isNoTrump)
            if (!validation.isValid) {
                setErrorBanner(validation.error || 'Szabálytalan kijátszás!')
                setSelectedCardId(undefined)
                return
            }

            setSelectedCardId(undefined)
            const outcome = prepareCardPlay(practice, HUMAN_ID, card)
            setPractice(outcome.immediateState)
            if (outcome.resolvingTrick) {
                setResolvingTrick(outcome.resolvingTrick)
            }
        } else {
            setSelectedCardId(card.id)
        }
    }

    const normalizedCurrentBid = game.current_bid ? normalizeBid(game.current_bid) : null
    const playableCardIds = (() => {
        if (!isPlayingPhase || !isMyTurn || resolvingTrick !== null) return undefined
        const currentTrick = game.state.currentTrick || []
        const trickCards = currentTrick.map(t => t.card)
        const leadCard = trickCards.length > 0 ? trickCards[0] : null
        const isNoTrump = normalizedCurrentBid
            ? isNoTrumpContract(normalizedCurrentBid.baseContract)
            : game.trump_suit === null
        const trumpSuit = (isNoTrump ? null : game.trump_suit) as Suit | null
        return myHand
            .filter(c => validatePlay(c, myHand, leadCard, trickCards, trumpSuit, isNoTrump).isValid)
            .map(c => c.id)
    })()
    const showTeritettHands = Boolean(
        isPlayingPhase &&
        normalizedCurrentBid &&
        isTeritettContract(normalizedCurrentBid.baseContract) &&
        (game.state.tricksWon?.length || 0) >= 1
    )

    const updateBotConfig = (botId: 'bot-1' | 'bot-2', patch: Partial<BotConfig>) => {
        setBotConfigs(prev => ({
            ...prev,
            [botId]: { ...prev[botId], ...patch },
        }))
    }

    const handleStartPractice = () => {
        const nextId = generatePracticeId()
        setPracticeId(nextId)
        setHasStarted(true)
        updatePracticeUrl(nextId)
        void trackEvent('practice_started', {
            bot1_level: botConfigs[BOT1_ID].level,
            bot1_version: botConfigs[BOT1_ID].version,
            bot2_level: botConfigs[BOT2_ID].level,
            bot2_version: botConfigs[BOT2_ID].version,
        })
    }

    if (!hasStarted) {
        const botCards: { id: 'bot-1' | 'bot-2'; title: string; roleHint: string }[] = [
            { id: BOT1_ID, title: 'Bot Béla', roleHint: 'Balra / 1. hely' },
            { id: BOT2_ID, title: 'Bot Klári', roleHint: 'Jobbra / 2. hely' },
        ]

        return (
            <div className="min-h-screen bg-slate-900 text-white flex flex-col items-center justify-center p-4">
                <div className="w-full max-w-2xl bg-slate-950/90 border border-white/10 rounded-3xl shadow-2xl p-6 sm:p-8 flex flex-col gap-6">
                    <div className="flex items-center justify-between gap-3">
                        <button
                            type="button"
                            onClick={() => router.push('/dashboard')}
                            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs sm:text-sm font-bold transition"
                        >
                            ← Főoldal
                        </button>
                        <span className="text-xs font-semibold text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-3 py-1 rounded-full">
                            {roundNumber}. kör
                        </span>
                    </div>

                    <div className="text-center space-y-1">
                        <h1 className="text-2xl sm:text-3xl font-black text-white">Gyakorlás beállítása</h1>
                        <p className="text-xs sm:text-sm text-slate-400">
                            Állítsd be külön-külön a két bot ellenfél erősségét és verzióját!
                        </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {botCards.map(({ id, title, roleHint }) => {
                            const cfg = botConfigs[id]
                            return (
                                <div
                                    key={id}
                                    className="bg-slate-900/90 border border-white/10 rounded-2xl p-4 flex flex-col gap-4"
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <div>
                                            <h2 className="text-base font-bold text-white">{title}</h2>
                                            <p className="text-xs text-slate-400">{roleHint}</p>
                                        </div>
                                        <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-slate-800 text-emerald-300 border border-white/10">
                                            {cfg.level} {cfg.version}
                                        </span>
                                    </div>

                                    <div className="space-y-1.5">
                                        <span className="text-xs font-semibold text-slate-400 block">Verzió</span>
                                        <div
                                            className="grid grid-cols-2 gap-1.5 bg-slate-800/80 rounded-xl p-1 border border-white/10"
                                            role="group"
                                            aria-label={`${title} verzió`}
                                        >
                                            {(['v01', 'v02'] as BotVersion[]).map(v => (
                                                <button
                                                    key={v}
                                                    type="button"
                                                    onClick={() => updateBotConfig(id, { version: v })}
                                                    aria-pressed={cfg.version === v}
                                                    className={`py-1.5 rounded-lg text-xs font-bold transition ${
                                                        cfg.version === v
                                                            ? 'bg-sky-500 text-slate-950 shadow-sm'
                                                            : 'text-slate-300 hover:text-white'
                                                    }`}
                                                >
                                                    {v}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    <div className="space-y-1.5">
                                        <span className="text-xs font-semibold text-slate-400 block">Erősség</span>
                                        <div
                                            className="flex flex-col gap-1.5"
                                            role="group"
                                            aria-label={`${title} erősség`}
                                        >
                                            {BOT_LEVEL_OPTIONS.map(({ level, title: levelTitle }) => (
                                                <button
                                                    key={level}
                                                    type="button"
                                                    onClick={() => updateBotConfig(id, { level })}
                                                    aria-pressed={cfg.level === level}
                                                    className={`w-full px-3 py-2 rounded-xl text-xs font-bold text-left transition border ${
                                                        cfg.level === level
                                                            ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow-sm'
                                                            : 'bg-slate-800/70 text-slate-300 border-white/10 hover:text-white hover:bg-slate-800'
                                                    }`}
                                                >
                                                    {levelTitle}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            )
                        })}
                    </div>

                    <button
                        type="button"
                        onClick={handleStartPractice}
                        className="w-full py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-base transition shadow-lg shadow-emerald-950/50 cursor-pointer"
                    >
                        Játék Indítása →
                    </button>
                </div>
            </div>
        )
    }

    return (
        <div className="min-h-dvh w-full bg-slate-900 flex flex-col items-center justify-between overflow-x-hidden">

            {/* Top Bar */}
            <div className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-white text-xs sm:text-sm bg-black/60 backdrop-blur-md z-30">
                <div className="flex items-center gap-3">
                    <button
                        onClick={() => router.push('/dashboard')}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold transition"
                    >
                        ← Főoldal
                    </button>
                    <span className="font-bold text-emerald-400">🤖 Gyakorlás ({roundNumber}. kör)</span>
                    <span className="hidden sm:inline text-slate-400">
                        Licit: <strong className="text-white">{game.current_bid ? `${game.current_bid.name} (${game.current_bid.baseValue} pont)` : 'Folyamatban'}</strong>
                    </span>
                </div>

                {/* Active bots summary & modify button */}
                <div className="flex flex-wrap items-center gap-2 bg-slate-900/80 border border-white/10 rounded-xl px-2.5 py-1">
                    <span className="text-xs font-semibold text-slate-200">
                        {formatBotLabel(BOT1_ID, botConfigs)}
                    </span>
                    <span className="text-slate-500">·</span>
                    <span className="text-xs font-semibold text-slate-200">
                        {formatBotLabel(BOT2_ID, botConfigs)}
                    </span>
                    <button
                        type="button"
                        onClick={() => {
                            setPracticeId(null)
                            setHasStarted(false)
                            if (typeof window !== 'undefined') {
                                window.history.replaceState(null, '', '/practice')
                            }
                        }}
                        className="ml-1 px-2.5 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-white/10 text-emerald-300 text-xs font-bold transition cursor-pointer"
                    >
                        Botok módosítása
                    </button>
                </div>

                {/* Active turn indicator & EV Review link */}
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={handleToggleSound}
                        aria-label={soundMuted ? 'Hang bekapcsolása' : 'Hang némítása'}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-white/10 text-slate-200 font-bold transition cursor-pointer"
                    >
                        {soundMuted ? '🔇 Néma' : '🔊 Hang'}
                    </button>
                    <Link
                        href="/ev-review"
                        className="px-3 py-1 rounded-lg bg-indigo-600/90 hover:bg-indigo-500 text-white font-bold transition shadow-sm"
                    >
                        🧠 EV Értékelés
                    </Link>
                    {isMyTurn ? (
                        <span className="bg-green-600 px-3 py-1 rounded-full text-white font-bold animate-pulse">
                            Te jössz!
                        </span>
                    ) : (
                        <span className="bg-slate-700 px-3 py-1 rounded-full text-slate-200 font-semibold">
                            {PLAYER_NAMES[game.active_player_id]} gondolkodik...
                        </span>
                    )}
                </div>
            </div>

            {/* Action Log Banner & Error Banner */}
            <div className="w-full max-w-5xl px-4 pt-2 z-20 flex flex-col gap-1">
                {actionLog.length > 0 && (
                    <div className="bg-black/45 border border-white/10 text-slate-200 text-xs sm:text-sm px-3 py-1.5 rounded-xl flex items-center justify-between gap-4">
                        <span className="truncate">
                            <strong className="text-emerald-400">Esemény:</strong> {actionLog[0]}
                        </span>
                        {actionLog[1] && (
                            <span className="hidden md:inline truncate text-slate-400 text-xs">
                                Előző: {actionLog[1]}
                            </span>
                        )}
                    </div>
                )}
                {errorBanner && (
                    <div className="bg-red-600/90 text-white text-xs sm:text-sm font-bold px-3 py-1.5 rounded-xl text-center shadow-lg">
                        {errorBanner}
                    </div>
                )}
            </div>

            {/* Terített Revealed Bot Hands */}
            {showTeritettHands && (
                <div className="w-full max-w-5xl px-4 pt-2 z-20 grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {[BOT1_ID, BOT2_ID].map(bId => (
                        <div key={bId} className="bg-black/50 border border-amber-500/30 rounded-xl p-2 flex items-center gap-2 overflow-x-auto">
                            <span className="text-xs font-bold text-amber-300 shrink-0">{PLAYER_NAMES[bId]}:</span>
                            <div className="flex gap-1">
                                {(game.state.hands?.[bId] || []).map(c => (
                                    <div key={c.id} className="scale-75 origin-left -mr-3">
                                        <PlayingCard card={c} disabled />
                                    </div>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* Main Table Area */}
            <div className="w-full max-w-6xl mx-auto flex-1 flex flex-col justify-center px-2 z-30 relative">

                {isBiddingPhase && isMyTurn && (
                    <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 z-50 w-[92%] sm:w-[540px]">
                        <BiddingPanel
                            currentHighestBid={game.current_bid}
                            onBid={handleBid}
                            disabled={myHand.length === 12 && talonCardIds.length !== 2}
                            isTenCards={myHand.length === 10}
                            isOwnBid={game.current_bid?.player_id === HUMAN_ID}
                        />
                    </div>
                )}

                {isTrumpSelectionPhase && isMyTurn && (
                    <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 z-50 w-[90%] sm:w-[500px]">
                        <TrumpSelectionPanel onSelectTrump={handleSelectTrump} />
                    </div>
                )}

                {isAnnouncePhase && (
                    <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 z-50 w-[90%] sm:w-[500px]">
                        <AnnouncePanel
                            game={game}
                            myId={HUMAN_ID}
                            myHand={myHand}
                            onAnnounce={handleAnnounce}
                        />
                    </div>
                )}

                {isFinishedPhase && (
                    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
                        <ScorePanel
                            game={game}
                            myId={HUMAN_ID}
                            playerNames={PLAYER_NAMES}
                            onNextGame={handleNextGame}
                            onBack={() => router.push('/dashboard')}
                            backLabel="Vissza a Főoldalra"
                        />
                    </div>
                )}

                <Table
                    currentTrick={game.state.currentTrick || []}
                    trumpSuit={game.trump_suit}
                    talonCount={game.state.talon?.length || 0}
                    currentBid={game.current_bid}
                    announcements={game.state.announcements}
                    doubles={game.state.doubles}
                    leftPlayer={{ id: BOT1_ID, name: formatBotLabel(BOT1_ID, botConfigs), cardCount: bot1Hand.length }}
                    rightPlayer={{ id: BOT2_ID, name: formatBotLabel(BOT2_ID, botConfigs), cardCount: bot2Hand.length }}
                    bidWinnerId={game.current_bid?.player_id || null}
                    activePlayerId={game.active_player_id}
                    isBidding={isBiddingPhase}
                    biddingHistory={game.state.biddingHistory}
                    playerNames={PLAYER_NAMES}
                    myId={HUMAN_ID}
                    trickWinnerId={resolvingTrick?.winnerId || null}
                    isCollectingTrick={resolvingTrick?.phase === 'collect'}
                    gameStatus={game.status}
                    tricksCompleted={game.state.tricksWon?.length || 0}
                />
            </div>

            {/* Player's Hand */}
            <div className="w-full z-20 pb-4 bg-gradient-to-t from-black/85 to-transparent pt-2">
                {game.current_bid?.player_id && (
                    <div className="flex flex-col items-center gap-1 -mb-4 relative z-30">
                        {game.current_bid.player_id === HUMAN_ID ? (
                            <span className="bg-amber-400 text-slate-950 text-xs sm:text-sm font-black px-4 py-1 rounded-full shadow-lg">
                                👑 TE — {isBiddingPhase ? 'Jelenlegi Játékos' : 'JÁTÉKOS (Felvevő)'}
                            </span>
                        ) : (
                            <span className="bg-sky-600 text-white text-xs sm:text-sm font-black px-4 py-1 rounded-full shadow-lg">
                                🛡️ TE — VÉDŐ
                            </span>
                        )}
                        {(((game.state.announcements || []).some(a => a.player_id === HUMAN_ID)) ||
                            ((game.state.doubles || []).some(d => d.player_id === HUMAN_ID))) && (
                            <div className="flex flex-wrap gap-1 justify-center">
                                {(game.state.announcements || [])
                                    .filter(a => a.player_id === HUMAN_ID)
                                    .map((a, i) => (
                                        <span key={`ha-${i}`} className="bg-blue-500/30 border border-blue-400/60 text-blue-200 text-[11px] font-bold px-2 py-0.5 rounded-md">
                                            {a.type} ({a.suit})
                                        </span>
                                    ))}
                                {(game.state.doubles || [])
                                    .filter(d => d.player_id === HUMAN_ID)
                                    .map((d, i) => (
                                        <span key={`hd-${i}`} className="bg-red-500/35 border border-red-400/70 text-red-200 text-[11px] font-extrabold uppercase px-2 py-0.5 rounded-md">
                                            {formatDoubleLabel(d, game.current_bid)}
                                        </span>
                                    ))}
                            </div>
                        )}
                    </div>
                )}
                <Hand
                    cards={myHand}
                    disabled={!isMyTurn || resolvingTrick !== null || (!isPlayingPhase && !(isBiddingPhase && myHand.length === 12))}
                    dimWhenDisabled={isPlayingPhase}
                    playableCardIds={playableCardIds}
                    onPlayCard={handlePlayCard}
                    selectedCardId={selectedCardId}
                    selectedCardIds={talonCardIds}
                />
                {isMyTurn && isPlayingPhase && (
                    <div className="text-center text-white text-xs mt-1 opacity-70">
                        Kattints kétszer a kártyára a kijátszáshoz!
                    </div>
                )}
                {isMyTurn && isBiddingPhase && myHand.length === 12 && (
                    <div className="text-center text-amber-400 font-bold text-sm mt-2 animate-pulse">
                        Válassz ki 2 lapot a talonba a bemondás előtt! ({talonCardIds.length}/2)
                    </div>
                )}
            </div>
        </div>
    )
}
