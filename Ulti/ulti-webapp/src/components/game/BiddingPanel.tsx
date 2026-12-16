'use client'

import React, { useEffect, useMemo, useState } from 'react'
import {
    BaseContract,
    Bid,
    createBid,
    isNoTrumpContract,
    isValidBidCombination,
    isValidNextBid,
} from '@/lib/game/rules'

interface BiddingPanelProps {
    currentHighestBid: Bid | null
    onBid: (bidId: string, bid?: Bid) => void
    disabled?: boolean
    isTenCards?: boolean
    isOwnBid?: boolean
}

type SelectableBaseContract = Exclude<BaseContract, 'pass'>

const BASE_CONTRACT_OPTIONS: { value: SelectableBaseContract; label: string; points: number }[] = [
    { value: 'parti', label: 'Parti', points: 1 },
    { value: '40-100', label: '40-100', points: 4 },
    { value: 'betli', label: 'Betli', points: 5 },
    { value: 'durchmars', label: 'Durchmars', points: 6 },
    { value: 'szinnelkuli_durchmars', label: 'Színnélküli Durchmars', points: 6 },
    { value: '20-100', label: '20-100', points: 8 },
    { value: 'rebetli', label: 'ReBetli', points: 10 },
    { value: 'teritett_durchmars', label: 'Terített Durchmars', points: 12 },
    { value: 'redurchmars', label: 'ReDurchmars', points: 12 },
    { value: 'teritett_betli', label: 'Terített Betli', points: 20 },
    { value: 'szinnelkuli_teritett_durchmars', label: 'Színnélküli Terített Durchmars', points: 24 },
]

export function BiddingPanel({ currentHighestBid, onBid, disabled, isTenCards, isOwnBid }: BiddingPanelProps) {
    const [baseContract, setBaseContract] = useState<SelectableBaseContract>('parti')
    const [hasUlti, setHasUlti] = useState(false)
    const [hasNegyAsz, setHasNegyAsz] = useState(false)
    const [isPiros, setIsPiros] = useState(false)

    const isNoTrump = isNoTrumpContract(baseContract)
    const canUlti = !isNoTrump && isValidBidCombination({ baseContract, hasUlti: true, hasNegyAsz: false, isPiros: false })
    const canNegyAsz = !isNoTrump && isValidBidCombination({ baseContract, hasUlti: false, hasNegyAsz: true, isPiros: false })
    const canPiros = !isNoTrump && isValidBidCombination({ baseContract, hasUlti: false, hasNegyAsz: false, isPiros: true })

    const handleSelectBaseContract = (nextBase: SelectableBaseContract) => {
        setBaseContract(nextBase)
        const nextNoTrump = isNoTrumpContract(nextBase)
        if (nextNoTrump || !isValidBidCombination({ baseContract: nextBase, hasUlti: true, hasNegyAsz: false, isPiros: false })) {
            setHasUlti(false)
        }
        if (nextNoTrump || !isValidBidCombination({ baseContract: nextBase, hasUlti: false, hasNegyAsz: true, isPiros: false })) {
            setHasNegyAsz(false)
        }
        if (nextNoTrump || !isValidBidCombination({ baseContract: nextBase, hasUlti: false, hasNegyAsz: false, isPiros: true })) {
            setIsPiros(false)
        }
    }

    const effectiveUlti = canUlti && hasUlti
    const effectiveNegyAsz = canNegyAsz && hasNegyAsz
    const effectivePiros = canPiros && isPiros

    const previewBid = createBid({
        baseContract,
        hasUlti: effectiveUlti,
        hasNegyAsz: effectiveNegyAsz,
        isPiros: effectivePiros,
    })

    const isHigherThanCurrent = isValidNextBid(currentHighestBid, previewBid)
    const canSubmit = !disabled && isHigherThanCurrent

    const hasAnyValidHigherBid = useMemo(() => {
        if (!currentHighestBid) return true
        const allBases: SelectableBaseContract[] = [
            'parti',
            '40-100',
            '20-100',
            'betli',
            'rebetli',
            'teritett_betli',
            'durchmars',
            'teritett_durchmars',
            'szinnelkuli_durchmars',
            'redurchmars',
            'szinnelkuli_teritett_durchmars',
        ]
        for (const base of allBases) {
            const noTrump = isNoTrumpContract(base)
            for (const ulti of noTrump ? [false] : [false, true]) {
                for (const negyAsz of noTrump ? [false] : [false, true]) {
                    for (const piros of noTrump ? [false] : [false, true]) {
                        if (!isValidBidCombination({ baseContract: base, hasUlti: ulti, hasNegyAsz: negyAsz, isPiros: piros })) {
                            continue
                        }
                        const candidate = createBid({ baseContract: base, hasUlti: ulti, hasNegyAsz: negyAsz, isPiros: piros })
                        if (isValidNextBid(currentHighestBid, candidate)) {
                            return true
                        }
                    }
                }
            }
        }
        return false
    }, [currentHighestBid])

    useEffect(() => {
        if (isTenCards && !disabled && !hasAnyValidHigherBid) {
            const timer = setTimeout(() => {
                onBid('pass')
            }, 300)
            return () => clearTimeout(timer)
        }
    }, [isTenCards, disabled, hasAnyValidHigherBid, onBid])

    return (
        <div className="bg-white/95 backdrop-blur-sm p-3.5 sm:p-4 rounded-2xl shadow-2xl border-2 border-slate-200 max-h-[78vh] overflow-y-auto">
            <h3 className="text-lg sm:text-xl font-bold text-center mb-3 text-slate-800">
                Licitálás
            </h3>

            {currentHighestBid && (
                <div className="text-center mb-3 p-2 bg-slate-100 rounded-lg">
                    <span className="text-xs sm:text-sm text-slate-600 block">Jelenlegi legnagyobb licit:</span>
                    <span className="font-bold text-red-600 text-base sm:text-lg">
                        {currentHighestBid.name} ({currentHighestBid.baseValue} pont)
                    </span>
                </div>
            )}

            {isTenCards ? (
                <div className="space-y-3">
                    {isOwnBid && (
                        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs sm:text-sm font-bold text-center">
                            Mindenki passzolt a licitedre!
                        </div>
                    )}
                    <div className="grid grid-cols-2 gap-2.5">
                        <button
                            type="button"
                            onClick={() => onBid('take_talon')}
                            disabled={disabled}
                            className={`px-4 py-3 rounded-xl font-bold transition-all text-sm sm:text-base ${
                                disabled
                                    ? 'opacity-50 cursor-not-allowed bg-slate-100 text-slate-400'
                                    : 'bg-red-50 hover:bg-red-100 text-red-700 border border-red-200'
                            }`}
                        >
                            {isOwnBid ? 'Visszaveszem a talont (Önrablás)' : 'Felveszem'}
                        </button>
                        <button
                            type="button"
                            onClick={() => onBid('pass')}
                            disabled={disabled}
                            className={`px-4 py-3 rounded-xl font-bold transition-all text-sm sm:text-base ${
                                disabled
                                    ? 'opacity-50 cursor-not-allowed bg-slate-100 text-slate-400'
                                    : 'bg-slate-200 hover:bg-slate-300 text-slate-700'
                            }`}
                        >
                            {isOwnBid ? 'Lejátszom az eredetit' : 'Passz'}
                        </button>
                    </div>
                </div>
            ) : (
                <div className="space-y-3">
                    <div>
                        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                            Alapjáték
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                            {BASE_CONTRACT_OPTIONS.map(option => {
                                const isSelected = baseContract === option.value
                                return (
                                    <button
                                        key={option.value}
                                        type="button"
                                        onClick={() => handleSelectBaseContract(option.value)}
                                        className={`px-2.5 py-2 rounded-lg text-left transition-all border text-xs sm:text-sm font-semibold ${
                                            isSelected
                                                ? 'bg-red-600 text-white border-red-700 shadow-sm'
                                                : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border-slate-200'
                                        }`}
                                    >
                                        <div className="truncate leading-tight">{option.label}</div>
                                        <div className={`text-[11px] ${isSelected ? 'text-red-100' : 'text-slate-500'}`}>
                                            {option.points} pont
                                        </div>
                                    </button>
                                )
                            })}
                        </div>
                    </div>

                    <div>
                        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                            Kiegészítők
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                            <button
                                type="button"
                                disabled={!canUlti}
                                onClick={() => setHasUlti(prev => !prev)}
                                className={`px-2 py-2 rounded-lg text-xs sm:text-sm font-bold border transition-all ${
                                    !canUlti
                                        ? 'opacity-40 cursor-not-allowed bg-slate-100 text-slate-400 border-slate-200'
                                        : effectiveUlti
                                            ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-sm'
                                            : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                                }`}
                            >
                                + Ulti (+4)
                            </button>
                            <button
                                type="button"
                                disabled={!canNegyAsz}
                                onClick={() => setHasNegyAsz(prev => !prev)}
                                className={`px-2 py-2 rounded-lg text-xs sm:text-sm font-bold border transition-all ${
                                    !canNegyAsz
                                        ? 'opacity-40 cursor-not-allowed bg-slate-100 text-slate-400 border-slate-200'
                                        : effectiveNegyAsz
                                            ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-sm'
                                            : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                                }`}
                            >
                                + Négy Ász (+4)
                            </button>
                            <button
                                type="button"
                                disabled={!canPiros}
                                onClick={() => setIsPiros(prev => !prev)}
                                className={`px-2 py-2 rounded-lg text-xs sm:text-sm font-bold border transition-all ${
                                    !canPiros
                                        ? 'opacity-40 cursor-not-allowed bg-slate-100 text-slate-400 border-slate-200'
                                        : effectivePiros
                                            ? 'bg-rose-600 text-white border-rose-700 shadow-sm'
                                            : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                                }`}
                            >
                                Piros (2x)
                            </button>
                        </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-slate-100 border border-slate-200 text-center">
                        <div className="text-xs text-slate-500">Kiválasztott licit:</div>
                        <div className="font-extrabold text-slate-900 text-sm sm:text-base">
                            {previewBid.name} ({previewBid.baseValue} pont)
                        </div>
                        {!isHigherThanCurrent && currentHighestBid && (
                            <div className="text-xs text-red-600 font-semibold mt-0.5">
                                Nagyobbnak kell lennie {currentHighestBid.baseValue} pontnál.
                            </div>
                        )}
                    </div>

                    {disabled && (
                        <div className="p-2 rounded-xl bg-amber-50 border border-amber-300 text-amber-800 text-xs sm:text-sm font-bold text-center">
                            Előbb válassz ki 2 lapot alul a kezedből a talonba!
                        </div>
                    )}

                    <button
                        type="button"
                        disabled={!canSubmit}
                        onClick={() => onBid(previewBid.id, previewBid)}
                        className={`w-full py-2.5 px-4 rounded-xl font-bold text-sm sm:text-base transition-all ${
                            !canSubmit
                                ? 'opacity-50 cursor-not-allowed bg-slate-200 text-slate-400'
                                : 'bg-red-600 hover:bg-red-700 text-white shadow-md'
                        }`}
                    >
                        Licitálok: {previewBid.name} ({previewBid.baseValue} pont)
                    </button>
                </div>
            )}
        </div>
    )
}
