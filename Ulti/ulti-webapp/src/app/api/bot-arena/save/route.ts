import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'

interface SavedArenaRun {
    dealId: string
    humanResult: {
        dealId: string
        contractName: string
        humanWon: boolean
        humanScore: number
        playedAt: string
        bidderSeat?: number
        trumpSuit?: string | null
        tricks?: unknown
        finalScores?: Record<string, number>
        [key: string]: unknown
    }
    botSummary?: unknown
    savedAt: string
}

export async function POST(req: NextRequest) {
    try {
        const body = await req.json()
        const { dealId, humanResult, botSummary } = body ?? {}

        if (!dealId || typeof dealId !== 'string' || !humanResult || typeof humanResult !== 'object') {
            return NextResponse.json(
                { ok: false, error: 'Missing required fields: dealId, humanResult' },
                { status: 400 }
            )
        }

        const dataDir = path.join(process.cwd(), 'data')
        const filePath = path.join(dataDir, 'bot-arena-results.json')

        if (!fs.existsSync(dataDir)) {
            fs.mkdirSync(dataDir, { recursive: true })
        }

        let existing: Record<string, SavedArenaRun> = {}
        if (fs.existsSync(filePath)) {
            try {
                const raw = fs.readFileSync(filePath, 'utf-8')
                const parsed = JSON.parse(raw)
                if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                    existing = parsed
                }
            } catch {
                existing = {}
            }
        }

        existing[dealId] = {
            dealId,
            humanResult,
            ...(botSummary !== undefined ? { botSummary } : {}),
            savedAt: new Date().toISOString(),
        }

        fs.writeFileSync(filePath, JSON.stringify(existing, null, 2), 'utf-8')

        return NextResponse.json({ ok: true, path: 'data/bot-arena-results.json' })
    } catch (err) {
        return NextResponse.json(
            { ok: false, error: err instanceof Error ? err.message : 'Failed to save results' },
            { status: 500 }
        )
    }
}
