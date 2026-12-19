import { NextResponse } from 'next/server'
import prisma from '@/lib/prisma'

const ALLOWED_EVENTS = new Set([
  'landing_view',
  'explorer_start',
  'explorer_complete',
  'result_view',
  'bi_demo_click',
  'sample_report_click',
  'loom_click',
  'email_submit',
  'pilot_interest',
  'meeting_request',
])

interface TelemetryRow {
  id: string
  visitorId: string
  eventType: string
  utmSource: string | null
  utmMedium: string | null
  utmCampaign: string | null
  utmContent: string | null
  payloadJson: string
  createdAt: string | Date
}

function getSupabaseConfig() {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, '')
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (url && key) {
    return { url, key }
  }
  return null
}

function aggregateEvents(rows: TelemetryRow[], storageMode: 'supabase' | 'sqlite') {
  const counts: Record<string, number> = {}
  const visitors = new Set<string>()
  const byVariant: Record<string, Record<string, number>> = {}
  const contactMap: Record<
    string,
    {
      cid: string
      visitorId: string
      utmContent: string | null
      utmCampaign: string | null
      events: string[]
      lastEvent: string
      lastSeen: string
      answers: Record<string, unknown> | null
    }
  > = {}

  // Rows are expected newest-first; iterate oldest-first for progression
  const chronological = [...rows].reverse()

  for (const row of chronological) {
    counts[row.eventType] = (counts[row.eventType] || 0) + 1
    visitors.add(row.visitorId)

    const variantKey = row.utmContent || 'direct'
    if (!byVariant[variantKey]) byVariant[variantKey] = {}
    byVariant[variantKey][row.eventType] = (byVariant[variantKey][row.eventType] || 0) + 1

    let parsedPayload: Record<string, unknown> = {}
    try {
      parsedPayload = JSON.parse(row.payloadJson || '{}')
    } catch {
      parsedPayload = {}
    }

    const cidRaw = typeof parsedPayload.cid === 'string' && parsedPayload.cid.trim()
      ? parsedPayload.cid.trim()
      : null
    const contactKey = cidRaw || row.visitorId

    if (!contactMap[contactKey]) {
      contactMap[contactKey] = {
        cid: cidRaw || 'anon',
        visitorId: row.visitorId,
        utmContent: row.utmContent,
        utmCampaign: row.utmCampaign,
        events: [],
        lastEvent: row.eventType,
        lastSeen: new Date(row.createdAt).toISOString(),
        answers: null,
      }
    }

    const entry = contactMap[contactKey]
    if (!entry.events.includes(row.eventType)) {
      entry.events.push(row.eventType)
    }
    entry.lastEvent = row.eventType
    entry.lastSeen = new Date(row.createdAt).toISOString()
    if (row.utmContent) entry.utmContent = row.utmContent
    if (row.utmCampaign) entry.utmCampaign = row.utmCampaign
    if (parsedPayload.size || parsedPayload.friction || parsedPayload.email) {
      entry.answers = parsedPayload
    }
  }

  const contacts = Object.values(contactMap).sort(
    (a, b) => new Date(b.lastSeen).getTime() - new Date(a.lastSeen).getTime()
  )

  return {
    ok: true,
    storageMode,
    totalEvents: rows.length,
    uniqueVisitors: visitors.size,
    counts,
    byVariant,
    contacts: contacts.slice(0, 100),
    recent: rows.slice(0, 40),
  }
}

/**
 * POST /api/telemetry/b2b
 * Records Collaboration Explorer & B2B funnel events to Supabase (if configured) or local SQLite.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json()
    const eventType = String(body.eventType || '').trim()

    if (!ALLOWED_EVENTS.has(eventType)) {
      return NextResponse.json(
        { error: `Érvénytelen eseménytípus: ${eventType}` },
        { status: 400 }
      )
    }

    const visitorId = String(body.visitorId || 'anon').slice(0, 100)
    const utmSource = body.utmSource ? String(body.utmSource).slice(0, 100) : null
    const utmMedium = body.utmMedium ? String(body.utmMedium).slice(0, 100) : null
    const utmCampaign = body.utmCampaign ? String(body.utmCampaign).slice(0, 100) : null
    const utmContent = body.utmContent ? String(body.utmContent).slice(0, 100) : null

    const payloadObj: Record<string, unknown> =
      body.payload && typeof body.payload === 'object' ? { ...body.payload } : {}
    if (body.cid && !payloadObj.cid) {
      payloadObj.cid = String(body.cid).slice(0, 64)
    }
    const payloadJson = JSON.stringify(payloadObj).slice(0, 4000)

    const supa = getSupabaseConfig()
    if (supa) {
      const res = await fetch(`${supa.url}/rest/v1/b2b_funnel_events`, {
        method: 'POST',
        headers: {
          apikey: supa.key,
          Authorization: `Bearer ${supa.key}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify({
          visitor_id: visitorId,
          event_type: eventType,
          utm_source: utmSource,
          utm_medium: utmMedium,
          utm_campaign: utmCampaign,
          utm_content: utmContent,
          payload_json: payloadJson,
        }),
      })

      if (!res.ok) {
        const errText = await res.text()
        console.error('[B2B Telemetry Supabase POST Error]', errText)
        return NextResponse.json({ error: 'Supabase mentési hiba.' }, { status: 500 })
      }

      const inserted = await res.json()
      return NextResponse.json(
        { ok: true, storageMode: 'supabase', id: inserted?.[0]?.id || null },
        { status: 201 }
      )
    }

    const created = await prisma.b2bFunnelEvent.create({
      data: {
        visitorId,
        eventType,
        utmSource,
        utmMedium,
        utmCampaign,
        utmContent,
        payloadJson,
      },
    })

    return NextResponse.json({ ok: true, storageMode: 'sqlite', id: created.id }, { status: 201 })
  } catch (error) {
    console.error('[B2B Telemetry POST Error]', error)
    return NextResponse.json(
      { error: 'Nem sikerült rögzíteni a telemetriai eseményt.' },
      { status: 500 }
    )
  }
}

/**
 * GET /api/telemetry/b2b
 * Returns aggregated funnel event counts, variant breakdown, contact progression, and recent entries.
 */
export async function GET() {
  try {
    const supa = getSupabaseConfig()
    if (supa) {
      const res = await fetch(
        `${supa.url}/rest/v1/b2b_funnel_events?select=*&order=created_at.desc&limit=1000`,
        {
          headers: {
            apikey: supa.key,
            Authorization: `Bearer ${supa.key}`,
          },
          cache: 'no-store',
        }
      )

      if (!res.ok) {
        const errText = await res.text()
        console.error('[B2B Telemetry Supabase GET Error]', errText)
        return NextResponse.json({ error: 'Supabase lekérdezési hiba.' }, { status: 500 })
      }

      const rawRows = await res.json()
      const mapped: TelemetryRow[] = (rawRows || []).map((r: Record<string, unknown>) => ({
        id: String(r.id || ''),
        visitorId: String(r.visitor_id || 'anon'),
        eventType: String(r.event_type || ''),
        utmSource: r.utm_source ? String(r.utm_source) : null,
        utmMedium: r.utm_medium ? String(r.utm_medium) : null,
        utmCampaign: r.utm_campaign ? String(r.utm_campaign) : null,
        utmContent: r.utm_content ? String(r.utm_content) : null,
        payloadJson: String(r.payload_json || '{}'),
        createdAt: String(r.created_at || new Date().toISOString()),
      }))

      return NextResponse.json(aggregateEvents(mapped, 'supabase'))
    }

    const rows = await prisma.b2bFunnelEvent.findMany({
      orderBy: { createdAt: 'desc' },
      take: 1000,
    })

    return NextResponse.json(aggregateEvents(rows, 'sqlite'))
  } catch (error) {
    console.error('[B2B Telemetry GET Error]', error)
    return NextResponse.json(
      { error: 'Nem sikerült lekérni a telemetriai adatokat.' },
      { status: 500 }
    )
  }
}
