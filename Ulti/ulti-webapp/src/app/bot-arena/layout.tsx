import React from 'react'
import { redirect } from 'next/navigation'
import { createClient } from '@/utils/supabase/server'
import { isAdminEmail } from '@/lib/auth/admin'

export default async function BotArenaLayout({
    children,
}: {
    children: React.ReactNode
}) {
    const supabase = await createClient()
    const {
        data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
        redirect('/auth')
    }

    if (!isAdminEmail(user.email)) {
        redirect('/dashboard')
    }

    return <>{children}</>
}
