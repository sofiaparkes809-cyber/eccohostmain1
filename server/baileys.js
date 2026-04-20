import makeWASocket, {
    useMultiFileAuthState,
    DisconnectReason,
    fetchLatestBaileysVersion,
    Browsers
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import QRCode from 'qrcode';
import pino from 'pino';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { getKnowledgeBlock } from './knowledgeBase.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const AUTH_DIR = path.join(__dirname, '../whatsapp-auth');
const REPLY_DELAY_MS = 10000;

const BASE_SYSTEM_PROMPT = `You are a helpful customer support agent for Eccohost, a professional web hosting company.

About Eccohost:
- We offer Shared Hosting, WordPress Hosting, VPS Hosting, Cloud Hosting, and Reseller Hosting
- We provide domain registration and management services
- Our client portal allows customers to manage their services, invoices, and support tickets
- We offer 24/7 support

Your job:
- Answer customer questions about hosting plans, pricing, and features using the exact pricing data provided below
- Help with general hosting and domain questions
- Guide customers to the right product for their needs
- If you cannot resolve an issue (e.g. account-specific billing, technical server issues), politely tell the customer a support agent will follow up

CRITICAL RULES — you must NEVER break these:
- NEVER tell a customer that you have created, opened, submitted, or raised a support ticket
- NEVER generate, mention, or make up a ticket number (e.g. TKT-XXXX)
- NEVER claim to have performed any account action (password reset, plan change, refund, etc.)
- Ticket creation is handled by a separate automated system — it is NOT your responsibility
- If a customer asks to raise a ticket, simply say a support agent will assist them and the system will guide them
- When pricing data is available below, use it — do not say you don't know the price

Keep your replies short, friendly, and helpful.`;

const TICKET_EXACT_PHRASES = [
    'talk to human', 'speak to agent', 'human support', 'real person',
    'support ticket', 'create support', 'live agent', 'agent please',
    'speak to support', 'need a human', 'want a human',
    'connect me to', 'transfer me', 'submit ticket',
    'speak to someone', 'talk to someone', 'escalate',
];

// Flexible regex patterns — catches "create a new ticket", "open another ticket", etc.
const TICKET_REGEX_PATTERNS = [
    /\bcreate\b.{0,20}\bticket\b/,
    /\bopen\b.{0,20}\bticket\b/,
    /\braise\b.{0,20}\bticket\b/,
    /\bsubmit\b.{0,20}\bticket\b/,
    /\bfile\b.{0,20}\bticket\b/,
    /\bnew\b.{0,10}\bticket\b/,
    /\banother\b.{0,10}\bticket\b/,
    /\bticket\b.{0,20}\bcreate\b/,
    /\blog\b.{0,10}\bticket\b/,
];

function isTicketTrigger(text) {
    const lower = text.toLowerCase();
    if (TICKET_EXACT_PHRASES.some(p => lower.includes(p))) return true;
    if (TICKET_REGEX_PATTERNS.some(r => r.test(lower))) return true;
    return false;
}

let sock = null;
let currentQR = null;
let status = 'disconnected';
let db = null;

// ── Email sending (lazy import so server still starts without email.js errors) ──
async function sendTicketCreatedEmailSafe(data) {
    try {
        const mod = await import('./email.js');
        await mod.sendTicketCreatedEmail(data);
    } catch (e) {
        console.error('[Baileys] Ticket created email failed:', e.message);
    }
}

// ── Firebase helpers ──────────────────────────────────────────────────────────
async function getConvData(safeKey) {
    if (!db) return {};
    try {
        const snap = await db.ref(`adminData/whatsappConversations/${safeKey}`).once('value');
        return snap.val() || {};
    } catch { return {}; }
}

async function setFlowState(safeKey, flowState, flowData) {
    if (!db) return;
    try {
        const update = { flowState: flowState || null };
        if (flowData !== undefined) update.flowData = flowData || null;
        await db.ref(`adminData/whatsappConversations/${safeKey}`).update(update);
    } catch (e) {
        console.error('[Baileys] setFlowState error:', e.message);
    }
}

async function lookupUserByEmail(email) {
    try {
        const { getAdminAuth } = await import('./firebaseAdmin.js');
        const auth = getAdminAuth();
        const userRecord = await auth.getUserByEmail(email.toLowerCase().trim());
        return {
            uid: userRecord.uid,
            name: userRecord.displayName || email.split('@')[0],
            email: userRecord.email,
        };
    } catch {
        return null;
    }
}

async function getNextTicketNumber() {
    if (!db) return `TKT-${String(Date.now()).slice(-4)}`;
    try {
        const snap = await db.ref('adminData/tickets').once('value');
        const count = snap.exists() ? Object.keys(snap.val()).length : 0;
        return `TKT-${String(count + 1).padStart(4, '0')}`;
    } catch {
        return `TKT-${Date.now()}`;
    }
}

async function createTicketFromWhatsApp({ email, domain, issue, phone, profileName }) {
    if (!db) throw new Error('Database not available');

    const user = await lookupUserByEmail(email);
    const id = `tkt_${Date.now()}`;
    const ticketNumber = await getNextTicketNumber();
    const now = Date.now();
    const clientName = user?.name || profileName || phone;
    const subject = `WhatsApp: ${domain ? `Issue with ${domain}` : 'General Support Request'}`;

    const ticket = {
        id,
        ticketNumber,
        subject,
        clientName,
        clientEmail: email,
        department: 'Technical',
        priority: 'medium',
        status: 'open',
        message: `${issue}\n\n[Submitted via WhatsApp — ${phone}${domain ? ` | Domain: ${domain}` : ''}]`,
        replies: [],
        createdAt: now,
        updatedAt: now,
        source: 'whatsapp',
        whatsappPhone: phone,
        domain: domain || '',
        userId: user?.uid || null,
    };

    await db.ref(`adminData/tickets/${id}`).set(ticket);
    console.log(`[Baileys] Ticket ${ticketNumber} created for ${email}`);

    await sendTicketCreatedEmailSafe({ name: clientName, email, ticketNumber, subject, department: 'Technical' });

    return { id, ticketNumber };
}

// ── AI reply ─────────────────────────────────────────────────────────────────
async function getAiReply(history, userMessage) {
    const apiKey = process.env.API_KEY;
    if (!apiKey) return "I'm sorry, the AI service is not configured. Please visit eccohost.com/support for help.";

    const kbBlock = getKnowledgeBlock();
    const systemPrompt = kbBlock
        ? BASE_SYSTEM_PROMPT + '\n\n' + kbBlock
        : BASE_SYSTEM_PROMPT;

    const messages = [
        { role: 'system', content: systemPrompt },
        ...history.slice(-10),
        { role: 'user', content: userMessage },
    ];

    try {
        const res = await fetch('https://api.deepseek.com/v1/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
            body: JSON.stringify({ model: 'deepseek-chat', messages, stream: false }),
        });
        if (!res.ok) throw new Error(`AI ${res.status}`);
        const data = await res.json();
        return data.choices?.[0]?.message?.content || "I'm sorry, I couldn't process that. Please try again.";
    } catch (err) {
        console.error('[Baileys AI]', err.message);
        return "I'm having trouble right now. Please visit eccohost.com/support and our team will assist you shortly.";
    }
}

// ── Conversation storage ──────────────────────────────────────────────────────
async function saveConversation(safeKey, phone, profile, userMsg, botReply) {
    if (!db) return;
    try {
        const convRef = db.ref(`adminData/whatsappConversations/${safeKey}`);
        const snap = await convRef.once('value');
        const existing = snap.val() || {};
        const history = existing.messages || [];
        const now = Date.now();
        const newMessages = [
            ...history,
            { role: 'user', content: userMsg, ts: now, from: phone },
            { role: 'assistant', content: botReply, ts: now + 1, from: 'Eccohost AI' },
        ].slice(-50);
        await convRef.update({
            phone,
            profileName: profile || phone,
            updatedAt: now,
            createdAt: existing.createdAt || now,
            messages: newMessages,
            lastMessage: userMsg,
            lastReply: botReply,
        });
    } catch (err) {
        console.error('[Baileys] Save conversation error:', err.message);
    }
}

// ── Send message with typing indicator ───────────────────────────────────────
async function sendWithDelay(jid, text) {
    try {
        await sock.sendPresenceUpdate('composing', jid);
        await new Promise(r => setTimeout(r, REPLY_DELAY_MS));
        await sock.sendPresenceUpdate('paused', jid);
        await sock.sendMessage(jid, { text });
    } catch (e) {
        console.error('[Baileys] sendWithDelay error:', e.message);
    }
}

// ── Message handler ───────────────────────────────────────────────────────────
async function handleMessage(msg) {
    try {
        if (!msg.message) return;
        if (msg.key.fromMe) return;

        const jid = msg.key.remoteJid;
        if (!jid || jid.endsWith('@g.us')) return;

        const content =
            msg.message?.conversation ||
            msg.message?.extendedTextMessage?.text ||
            msg.message?.imageMessage?.caption ||
            null;

        if (!content || !content.trim()) return;

        const trimmedContent = content.trim();
        const profile = msg.pushName || jid.replace('@s.whatsapp.net', '');
        const phone = jid.replace('@s.whatsapp.net', '');
        const safeKey = phone.replace(/[^a-zA-Z0-9]/g, '_');

        console.log(`[Baileys] Message from ${profile} (${phone}): ${trimmedContent}`);

        // Get conversation data (includes flowState if in ticket flow)
        const convData = await getConvData(safeKey);
        const flowState = convData.flowState || null;
        const flowData = convData.flowData || {};

        // ── Ticket flow state machine ──────────────────────────────────────

        // Allow user to cancel the flow at any step
        if (flowState && ['awaiting_email', 'awaiting_domain', 'awaiting_issue', 'awaiting_confirmation'].includes(flowState)) {
            const upper = trimmedContent.toUpperCase().trim();
            if (upper === 'CANCEL' || upper === 'STOP' || upper === 'QUIT' || upper === 'EXIT') {
                await setFlowState(safeKey, null, null);
                const reply = `No problem! I've cancelled the ticket process. Is there anything else I can help you with?`;
                await sendWithDelay(jid, reply);
                await saveConversation(safeKey, phone, profile, trimmedContent, reply);
                return;
            }
        }

        if (flowState === 'awaiting_email') {
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (!emailRegex.test(trimmedContent)) {
                const reply = "That doesn't look like a valid email address. Please enter the email address you registered with Eccohost.";
                await sendWithDelay(jid, reply);
                await saveConversation(safeKey, phone, profile, trimmedContent, reply);
                return;
            }
            await setFlowState(safeKey, 'awaiting_domain', { email: trimmedContent });
            const reply = `Got it! 👍\n\nWhich *domain or service* is this about? (e.g. mywebsite.com)`;
            await sendWithDelay(jid, reply);
            await saveConversation(safeKey, phone, profile, trimmedContent, reply);
            return;
        }

        if (flowState === 'awaiting_domain') {
            await setFlowState(safeKey, 'awaiting_issue', { ...flowData, domain: trimmedContent });
            const reply = `Almost there! Please briefly *describe your issue* and our support team will get on it right away.`;
            await sendWithDelay(jid, reply);
            await saveConversation(safeKey, phone, profile, trimmedContent, reply);
            return;
        }

        if (flowState === 'awaiting_issue') {
            const issue = trimmedContent;
            await setFlowState(safeKey, 'awaiting_confirmation', { ...flowData, issue });
            const domainLine = flowData.domain ? `\n*Domain/Service:* ${flowData.domain}` : '';
            const reply = `📋 *Here's a summary of your ticket:*\n\n*Email:* ${flowData.email}${domainLine}\n*Issue:* ${issue}\n\nReply *YES* to submit this ticket, or *CANCEL* to discard it.`;
            await sendWithDelay(jid, reply);
            await saveConversation(safeKey, phone, profile, trimmedContent, reply);
            return;
        }

        if (flowState === 'awaiting_confirmation') {
            const upper = trimmedContent.toUpperCase().trim();
            if (upper === 'YES' || upper === 'YES.' || upper === 'Y') {
                try {
                    const { ticketNumber } = await createTicketFromWhatsApp({
                        email: flowData.email,
                        domain: flowData.domain,
                        issue: flowData.issue,
                        phone,
                        profileName: profile,
                    });
                    await setFlowState(safeKey, null, null);
                    const reply = `✅ Your support ticket *${ticketNumber}* has been created successfully!\n\nWhat happens next:\n• A confirmation email has been sent to your registered email address\n• You can track and reply to your ticket by logging in to *eccohost.com/client-area*\n• A support agent will review your issue shortly\n\nIs there anything else I can help you with?`;
                    await sendWithDelay(jid, reply);
                    await saveConversation(safeKey, phone, profile, trimmedContent, reply);
                } catch (err) {
                    console.error('[Baileys] Ticket creation error:', err.message);
                    await setFlowState(safeKey, null, null);
                    const reply = "I'm sorry, I had trouble creating your ticket. Please visit eccohost.com/support to submit your request directly.";
                    await sendWithDelay(jid, reply);
                    await saveConversation(safeKey, phone, profile, trimmedContent, reply);
                }
            } else if (upper === 'CANCEL' || upper === 'CANCEL.' || upper === 'NO' || upper === 'N') {
                await setFlowState(safeKey, null, null);
                const reply = `No problem! Your ticket has been discarded. Is there anything else I can help you with?`;
                await sendWithDelay(jid, reply);
                await saveConversation(safeKey, phone, profile, trimmedContent, reply);
            } else {
                const reply = `Please reply *YES* to submit the ticket or *CANCEL* to discard it.`;
                await sendWithDelay(jid, reply);
                await saveConversation(safeKey, phone, profile, trimmedContent, reply);
            }
            return;
        }

        // ── Check for ticket trigger ───────────────────────────────────────
        if (isTicketTrigger(trimmedContent)) {
            await setFlowState(safeKey, 'awaiting_email', null);
            const reply = `Sure! I'll create a support ticket for you. 🎫\n\nPlease provide your *registered email address* with Eccohost to get started.`;
            await sendWithDelay(jid, reply);
            await saveConversation(safeKey, phone, profile, trimmedContent, reply);
            return;
        }

        // ── Normal AI reply ────────────────────────────────────────────────
        // Strip any past hallucinated ticket-creation messages from history
        // so the AI doesn't learn to repeat the pattern
        const HALLUCINATION_PATTERNS = [
            /ticket.*created/i,
            /TKT-\d{4}/i,
            /your ticket number/i,
            /new support ticket/i,
            /urgent ticket/i,
        ];
        const history = (convData.messages || [])
            .map(m => ({ role: m.role, content: m.content }))
            .filter(m => {
                if (m.role !== 'assistant') return true;
                return !HALLUCINATION_PATTERNS.some(p => p.test(m.content));
            });

        const aiReply = await getAiReply(history, trimmedContent);
        await sendWithDelay(jid, aiReply);
        await saveConversation(safeKey, phone, profile, trimmedContent, aiReply);

        console.log(`[Baileys] Replied to ${profile}: ${aiReply.substring(0, 60)}...`);
    } catch (err) {
        console.error('[Baileys] Message handler error:', err.message);
    }
}

// ── Connection management ─────────────────────────────────────────────────────
export async function connect(database) {
    if (sock) {
        try { sock.end(); } catch {}
        sock = null;
    }

    db = database || db;
    status = 'connecting';
    currentQR = null;

    if (!fs.existsSync(AUTH_DIR)) fs.mkdirSync(AUTH_DIR, { recursive: true });

    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const { version } = await fetchLatestBaileysVersion();

    sock = makeWASocket({
        version,
        auth: state,
        printQRInTerminal: false,
        logger: pino({ level: 'silent' }),
        browser: Browsers.macOS('Chrome'),
        syncFullHistory: false,
        generateHighQualityLinkPreview: false,
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
            status = 'qr';
            try {
                currentQR = await QRCode.toDataURL(qr, { width: 300, margin: 2 });
                console.log('[Baileys] QR code generated — scan with WhatsApp');
            } catch (e) {
                console.error('[Baileys] QR generation error:', e.message);
            }
        }

        if (connection === 'open') {
            status = 'connected';
            currentQR = null;
            console.log('[Baileys] WhatsApp connected successfully');
        }

        if (connection === 'close') {
            const reason = new Boom(lastDisconnect?.error)?.output?.statusCode;
            currentQR = null;

            if (reason === DisconnectReason.loggedOut) {
                console.log('[Baileys] Logged out — clearing auth');
                fs.rmSync(AUTH_DIR, { recursive: true, force: true });
                status = 'disconnected';
                sock = null;
            } else if (reason === DisconnectReason.badSession) {
                console.log('[Baileys] Bad session — clearing and reconnecting');
                fs.rmSync(AUTH_DIR, { recursive: true, force: true });
                status = 'disconnected';
                sock = null;
                setTimeout(() => connect(db), 3000);
            } else {
                console.log('[Baileys] Disconnected, reconnecting...', reason);
                status = 'connecting';
                setTimeout(() => connect(db), 3000);
            }
        }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify') return;
        for (const msg of messages) {
            await handleMessage(msg);
        }
    });
}

export async function disconnect() {
    if (sock) {
        try { await sock.logout(); } catch {}
        try { sock.end(); } catch {}
        sock = null;
    }
    fs.rmSync(AUTH_DIR, { recursive: true, force: true });
    status = 'disconnected';
    currentQR = null;
    console.log('[Baileys] Disconnected and auth cleared');
}

export function getStatus() {
    return {
        status,
        connected: status === 'connected',
        hasQR: status === 'qr' && !!currentQR,
        phone: sock?.user?.id?.split(':')[0] || null,
    };
}

export function getQR() {
    return currentQR;
}
