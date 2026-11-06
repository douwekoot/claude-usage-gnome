// Pure helpers, kept free of Shell imports so test.js can run them under plain gjs.

export function level(pct) {
    if (pct >= 90) return 'crit';
    if (pct >= 75) return 'warn';
    return 'ok';
}

export function timeUntil(iso, now = Date.now()) {
    const s = Math.max(0, Math.round((Date.parse(iso) - now) / 1000));
    const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
    if (d > 0) return `${d}d ${h}h`;
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m`;
}

export function parse(json) {
    const win = w => w && {pct: Math.round(w.utilization ?? 0), resetsAt: w.resets_at};
    return {
        session: win(json.five_hour),
        weekly: win(json.seven_day),
        breakdown: (json.seven_day_breakdown?.rows ?? []).filter(r => r.percent > 0),
    };
}
