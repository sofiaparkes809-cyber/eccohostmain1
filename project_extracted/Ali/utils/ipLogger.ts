import { db } from '../firebaseConfig';
import { ref, get, update } from 'firebase/database';
import { IpLogEntry } from '../types';

export const getClientIp = async (): Promise<string> => {
    const tryFetch = async (url: string, extract: (d: any) => string): Promise<string | null> => {
        try {
            const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
            if (!res.ok) return null;
            const data = await res.json();
            return extract(data) || null;
        } catch {
            return null;
        }
    };

    const ip =
        (await tryFetch('https://api.ipify.org?format=json', d => d.ip)) ||
        (await tryFetch('https://api4.my-ip.io/v2/ip.json', d => d.ip)) ||
        (await tryFetch('/api/client-ip', d => d.ip));

    return ip || 'unknown';
};

export const logUserIp = async (uid: string): Promise<string> => {
    const ip = await getClientIp();
    const clientId = `client_${uid}`;
    const now = Date.now();
    try {
        const clientRef = ref(db, `adminData/clients/${clientId}`);
        const snap = await get(clientRef);
        if (snap.exists()) {
            const client = snap.val();
            const existing: IpLogEntry[] = Array.isArray(client.ipLogs) ? client.ipLogs : [];
            const updated = [{ ip, timestamp: now }, ...existing].slice(0, 20);
            await update(clientRef, {
                lastLoginIp: ip,
                lastLoginAt: now,
                ipLogs: updated,
            });
        }
    } catch {
        // Silent fail — IP logging should never break the auth flow
    }
    return ip;
};
