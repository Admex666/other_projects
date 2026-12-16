import React from 'react'
import { Card } from '@/lib/game/deck'
import { PlayingCard } from './Card'

interface HandProps {
    cards: Card[]
    onPlayCard?: (card: Card) => void
    disabled?: boolean
    dimWhenDisabled?: boolean
    playableCardIds?: string[]
    selectedCardId?: string
    selectedCardIds?: string[]
}

export function Hand({ cards, onPlayCard, disabled, dimWhenDisabled = true, playableCardIds, selectedCardId, selectedCardIds }: HandProps) {
    // We sort the cards by suit and rank for better UX
    const sortedCards = [...cards].sort((a, b) => {
        if (a.suit !== b.suit) return a.suit.localeCompare(b.suit)
        return b.basePowerLevel - a.basePowerLevel
    })

    return (
        <div className="px-2 sm:px-4 pt-10 sm:pt-14 pb-4 sm:pb-8 overflow-x-auto w-full max-w-5xl mx-auto">
            <div className="mx-auto flex w-max items-end -space-x-7 sm:-space-x-10 md:-space-x-12">
                {sortedCards.map((card, idx) => (
                    <div
                        key={card.id}
                        className="relative transition-transform duration-300 transform"
                        style={{
                            // Fan effect: rotate cards slightly based on position
                            transform: `rotate(${(idx - cards.length / 2) * 5}deg) translateY(${Math.abs(idx - cards.length / 2) * 2}px)`,
                            zIndex: idx
                        }}
                    >
                        <PlayingCard
                            card={card}
                            onClick={() => onPlayCard && onPlayCard(card)}
                            disabled={disabled || (playableCardIds !== undefined && !playableCardIds.includes(card.id))}
                            dimWhenDisabled={dimWhenDisabled}
                            selected={selectedCardId === card.id || selectedCardIds?.includes(card.id)}
                        />
                    </div>
                ))}
            </div>
        </div>
    )
}
