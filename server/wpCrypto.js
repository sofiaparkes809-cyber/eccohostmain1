import crypto from 'crypto';

const ALGO = 'aes-256-gcm';
const KEY_HEX = process.env.WP_CRED_ENCRYPTION_KEY || '';

function getKey() {
    if (KEY_HEX && KEY_HEX.length === 64) {
        return Buffer.from(KEY_HEX, 'hex');
    }
    const fallback = crypto.createHash('sha256').update('eccohost-wp-fallback-key').digest();
    return fallback;
}

export function encryptCredentials(obj) {
    const key = getKey();
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv(ALGO, key, iv);
    const plain = JSON.stringify(obj);
    const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [
        iv.toString('hex'),
        tag.toString('hex'),
        encrypted.toString('hex'),
    ].join(':');
}

export function decryptCredentials(ciphertext) {
    try {
        const [ivHex, tagHex, encHex] = ciphertext.split(':');
        const key = getKey();
        const iv = Buffer.from(ivHex, 'hex');
        const tag = Buffer.from(tagHex, 'hex');
        const enc = Buffer.from(encHex, 'hex');
        const decipher = crypto.createDecipheriv(ALGO, key, iv);
        decipher.setAuthTag(tag);
        const plain = Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
        return JSON.parse(plain);
    } catch {
        return null;
    }
}
