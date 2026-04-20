import admin from 'firebase-admin';

let app;

function getApp() {
    if (app) return app;
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON not set.');
    let serviceAccount;
    const attempts = [
        raw,
        raw.trim(),
        '{' + raw.trim() + '}',
        '{' + raw.trim().replace(/\}$/, '') + '}',
        raw.trim().replace(/^\{?/, '{').replace(/\}?$/, '}'),
    ];
    let parsed = false;
    for (const attempt of attempts) {
        try { serviceAccount = JSON.parse(attempt); parsed = true; break; } catch {}
    }
    if (!parsed) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON.');
    app = admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        databaseURL: process.env.FIREBASE_DATABASE_URL || 'https://eccohost-default-rtdb.asia-southeast1.firebasedatabase.app',
    });
    return app;
}

export function getAdminAuth() {
    getApp();
    return admin.auth();
}

export function getAdminDb() {
    getApp();
    return admin.database();
}
