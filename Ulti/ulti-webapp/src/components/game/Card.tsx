import React from 'react'
import { Card as CardType, Rank, Suit } from '@/lib/game/deck'
import { cn } from '@/lib/utils'

interface CardProps {
    card: CardType
    onClick?: () => void
    disabled?: boolean
    dimWhenDisabled?: boolean
    className?: string
    selected?: boolean
}

const SUIT_TO_FILE: Record<Suit, string> = {
    piros: 'heart',
    tok: 'bell',
    zold: 'leaf',
    makk: 'acorn',
}

const RANK_TO_FILE: Record<Rank, string> = {
    vii: 'seven',
    viii: 'eight',
    ix: 'nine',
    x: 'ten',
    also: 'unter',
    felso: 'ober',
    kiraly: 'king',
    asz: 'ace',
}

const SUIT_LABELS: Record<Suit, string> = {
    piros: 'Piros',
    tok: 'Tök',
    zold: 'Zöld',
    makk: 'Makk',
}

const RANK_LABELS: Record<Rank, string> = {
    vii: 'VII',
    viii: 'VIII',
    ix: 'IX',
    x: 'X (Tízes)',
    also: 'Alsó',
    felso: 'Felső',
    kiraly: 'Király',
    asz: 'Ász',
}

export function PlayingCard({ card, onClick, disabled, dimWhenDisabled = true, className, selected }: CardProps) {
    const suitFile = SUIT_TO_FILE[card.suit]
    const rankFile = RANK_TO_FILE[card.rank]
    const cardLabel = `${SUIT_LABELS[card.suit]} ${RANK_LABELS[card.rank]}`
    const imageSrc = `/cards/${suitFile}-${rankFile}.png`

    return (
        <div
            title={cardLabel}
            onClick={!disabled ? onClick : undefined}
            className={cn(
                "group relative flex items-center justify-center w-[62px] sm:w-24 md:w-[104px] aspect-[181/293] rounded-xl border-2 bg-amber-50 shadow-md transition-all duration-200 select-none",
                disabled
                    ? (dimWhenDisabled ? "opacity-35 grayscale-[40%] cursor-not-allowed" : "opacity-100 cursor-default")
                    : "hover:-translate-y-4 hover:shadow-xl cursor-pointer",
                selected ? "border-blue-500 ring-2 ring-blue-400 -translate-y-4" : "border-slate-300",
                className
            )}
        >
            <img
                src={imageSrc}
                alt={cardLabel}
                draggable={false}
                className="w-full h-full object-contain rounded-[10px]"
            />
            <span className="pointer-events-none absolute -top-9 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-slate-950/95 px-2.5 py-1 text-xs font-bold text-white opacity-0 shadow-lg ring-1 ring-white/15 transition-opacity duration-150 group-hover:opacity-100 z-50">
                {cardLabel}
            </span>
        </div>
    )
}
