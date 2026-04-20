import { getAdminDb } from './firebaseAdmin.js';

let cache = {
    articles: [],
    snapshot: null,
    lastUpdated: 0,
};

let listenersAttached = false;

function attachListeners() {
    if (listenersAttached) return;
    listenersAttached = true;
    try {
        const db = getAdminDb();
        db.ref('adminData/knowledgeBase/articles').on('value', (snap) => {
            const val = snap.val();
            if (val && typeof val === 'object') {
                cache.articles = Object.values(val).filter(Boolean);
            } else {
                cache.articles = [];
            }
            cache.lastUpdated = Date.now();
        }, (err) => {
            console.error('[KB] articles listener error:', err.message);
        });

        db.ref('adminData/knowledgeBase/websiteSnapshot').on('value', (snap) => {
            cache.snapshot = snap.val() || null;
            cache.lastUpdated = Date.now();
        }, (err) => {
            console.error('[KB] snapshot listener error:', err.message);
        });
    } catch (err) {
        console.error('[KB] Failed to attach Firebase listeners:', err.message);
    }
}

export function initKnowledgeBase() {
    attachListeners();
    console.log('[KB] Knowledge base listener started.');
}

function formatCycle(label, billing) {
    if (!billing) return null;
    const parts = [];
    if (billing.totalUSD) parts.push(`$${billing.totalUSD}/total`);
    if (billing.totalPKR) parts.push(`PKR ${Number(billing.totalPKR).toLocaleString()}/total`);
    if (billing.perMonthUSD) parts.push(`$${billing.perMonthUSD}/mo`);
    if (billing.perMonthPKR) parts.push(`PKR ${Number(billing.perMonthPKR).toLocaleString()}/mo`);
    if (parts.length === 0) return null;
    return `  ${label}: ${parts.join(', ')}`;
}

function formatPlan(p) {
    const lines = [`Plan: ${p.name}`];
    const b = p.billing || {};
    const monthly = formatCycle('Monthly', b.monthly);
    const quarterly = formatCycle('Quarterly (3 mo)', b.quarterly);
    const semi = formatCycle('Semi-Annual (6 mo)', b.semiAnnually);
    const annual = formatCycle('Annual (12 mo)', b.annually);
    if (monthly) lines.push(monthly);
    if (quarterly) lines.push(quarterly);
    if (semi) lines.push(semi);
    if (annual) lines.push(annual);
    if (p.features) lines.push(`  Features: ${p.features}`);
    return lines.join('\n');
}

function formatSection(plans, label) {
    if (!plans || plans.length === 0) return null;
    const header = `\n--- ${label} ---`;
    return header + '\n' + plans.map(formatPlan).join('\n\n');
}

export function getKnowledgeBlock() {
    attachListeners();

    const parts = [];

    if (cache.snapshot) {
        const s = cache.snapshot;
        parts.push('=== ECCOHOST CURRENT PRICING & PLANS (use these exact values) ===');

        const sharedSection = formatSection(s.shared, 'Shared Hosting Plans');
        if (sharedSection) parts.push(sharedSection);

        const wpSection = formatSection(s.wordpress, 'WordPress Hosting Plans');
        if (wpSection) parts.push(wpSection);

        const vpsSection = formatSection(s.vps, 'VPS Hosting Plans');
        if (vpsSection) parts.push(vpsSection);

        const cloudSection = formatSection(s.cloud, 'Cloud Hosting Plans');
        if (cloudSection) parts.push(cloudSection);

        const resellerSection = formatSection(s.reseller, 'Reseller Hosting Plans');
        if (resellerSection) parts.push(resellerSection);

        if (s.domains && s.domains.length > 0) {
            parts.push('\n--- Domain TLD Pricing ---');
            s.domains.forEach(d => {
                const regUSD = d.priceUSD ? `$${d.priceUSD}` : '';
                const regPKR = d.pricePKR ? `PKR ${Number(d.pricePKR).toLocaleString()}` : '';
                const renUSD = d.renewalUSD ? `$${d.renewalUSD}` : '';
                const renPKR = d.renewalPKR ? `PKR ${Number(d.renewalPKR).toLocaleString()}` : '';
                const reg = [regUSD, regPKR].filter(Boolean).join(' / ');
                const ren = [renUSD, renPKR].filter(Boolean).join(' / ');
                let line = `${d.extension}: Register ${reg}/yr`;
                if (ren) line += `, Renewal ${ren}/yr`;
                parts.push(line);
            });
        }

        if (s.syncedAt) {
            parts.push(`\n[Pricing synced: ${new Date(s.syncedAt).toLocaleDateString()}]`);
        }
    }

    if (cache.articles && cache.articles.length > 0) {
        parts.push('\n=== SUPPORT KNOWLEDGE BASE ===');
        const byCategory = {};
        cache.articles.forEach(a => {
            if (!a || !a.title || !a.content) return;
            const cat = a.category || 'General';
            if (!byCategory[cat]) byCategory[cat] = [];
            byCategory[cat].push(a);
        });
        Object.entries(byCategory).forEach(([cat, arts]) => {
            parts.push(`\n[${cat}]`);
            arts.forEach(a => {
                parts.push(`Q: ${a.title}\nA: ${a.content}`);
            });
        });
    }

    if (parts.length === 0) return '';

    const block = parts.join('\n');
    // Guard against prompt bloat: cap at ~12 000 chars (~3 000 tokens).
    // If over limit, truncate articles section first (pricing data takes priority).
    const MAX_CHARS = 12000;
    if (block.length <= MAX_CHARS) return block;

    const pricingEnd = block.indexOf('\n=== SUPPORT KNOWLEDGE BASE ===');
    const pricingBlock = pricingEnd >= 0 ? block.slice(0, pricingEnd) : block;
    if (pricingBlock.length >= MAX_CHARS) return pricingBlock.slice(0, MAX_CHARS);
    const remaining = MAX_CHARS - pricingBlock.length;
    const kbBlock = pricingEnd >= 0 ? block.slice(pricingEnd) : '';
    return pricingBlock + kbBlock.slice(0, remaining);
}

export function getCacheInfo() {
    return {
        articleCount: cache.articles.length,
        hasSnapshot: !!cache.snapshot,
        lastUpdated: cache.lastUpdated,
        snapshotSyncedAt: cache.snapshot?.syncedAt || null,
    };
}
