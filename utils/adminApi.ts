const SECRET = import.meta.env.VITE_ADMIN_SECRET || '';

export function adminHeaders(extra: Record<string, string> = {}): Record<string, string> {
    return {
        'Content-Type': 'application/json',
        'x-admin-secret': SECRET,
        ...extra,
    };
}
