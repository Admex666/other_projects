import React from 'react'
import { Card } from '@/lib/game/deck'
import { PlayingCard } from './Card'
import { cn } from '@/lib/utils'

interface HandProps {
    cards: Card[]
    onPlayCard?: (card: Card) => void
    disabled?: boolean
    dimWhenDisabled?: boolean
    playableCardIds?: string[]
    selectedCardId?: string
    selectedCardIds?: string[]
    compact?: boolean
    className?: string
}

export function Hand({
    cards,
    onPlayCard,
    disabled,
    dimWhenDisabled = true,
    playableCardIds,
    selectedCardId,
    selectedCardIds,
    compact = false,
    className,
}: HandProps) {
    // We sort the cards by suit and rank for better UX
    const sortedCards = [...cards].sort((a, b) => {
        if (a.suit !== b.suit) return a.suit.localeCompare(b.suit)
        return b.basePowerLevel - a.basePowerLevel
    })

    const total = sortedCards.length

    return (
        <div className={cn('px-2 sm:px-4 pt-6 sm:pt-8 pb-3 sm:pb-5 w-full max-w-full overflow-x-auto', className)}>
            <div
                className={cn(
                    'mx-auto flex w-max items-end',
                    compact
                        ? '-space-x-8 sm:-space-x-9 lg:-space-x-10'
                        : '-space-x-8 sm:-space-x-10 lg:-space-x-11'
                )}
            >
                {sortedCards.map((card, idx) => {
                    const t = idx - (total - 1) / 2
                    const angle = t * (total > 9 ? 3.4 : 4.4)
                    const yOffset = Math.round(t * t * 1.35)

                    return (
                        <div
                            key={card.id}
                            className="relative transition-transform duration-300 transform"
                            style={{
                                transform: `rotate(${angle}deg) translateY(${yOffset}px)`,
                                zIndex: idx,
                            }}
                        >
                            <PlayingCard
                                card={card}
                                onClick={() => onPlayCard && onPlayCard(card)}
                                disabled={disabled || (playableCardIds !== undefined && !playableCardIds.includes(card.id))}
                                dimWhenDisabled={dimWhenDisabled}
                                selected={selectedCardId === card.id || selectedCardIds?.includes(card.id)}
                                className={compact ? 'w-[54px] sm:w-[68px] md:w-[76px] xl:w-[84px]' : undefined}
                            />
                        </div>
                    )
                })}
            </div>
        </div>
    )
}
