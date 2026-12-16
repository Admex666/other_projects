/**
 * Checks whether the given email is listed in `process.env.SUPABASE_EMAIL`
 * (comma-separated list of admin email addresses).
 */
export function isAdminEmail(email?: string | null): boolean {
    if (!email) return false
    const raw = process.env.SUPABASE_EMAIL || ''
    if (!raw.trim()) return false

    const normalizedEmail = email.trim().toLowerCase()
    if (!normalizedEmail) return false

    const allowed = raw
        .split(',')
        .map((entry) => entry.trim().toLowerCase())
        .filter(Boolean)

    return allowed.includes(normalizedEmail)
}
