// Run: gjs -m test.js
import {level, timeUntil, parse} from './usage.js';

const assert = (c, m) => { if (!c) throw new Error(m); };
const now = Date.parse('2026-10-30T00:00:00Z');

assert(level(10) === 'ok' && level(75) === 'warn' && level(90) === 'crit', 'level');
assert(timeUntil('2026-10-30T00:05:00Z', now) === '5m', 'minutes');
assert(timeUntil('2026-10-30T03:10:00Z', now) === '3h 10m', 'hours');
assert(timeUntil('2026-11-03T17:00:00Z', now) === '4d 17h', 'days');
assert(timeUntil('2026-10-29T00:00:00Z', now) === '0m', 'past');

const u = parse({
    five_hour: {utilization: 31.4, resets_at: 'x'}, seven_day: null,
    seven_day_breakdown: {rows: [{display_name: 'Code', percent: 57}, {display_name: 'Other', percent: 0}]},
});
assert(u.session.pct === 31 && u.weekly === null && u.breakdown.length === 1, 'parse');
assert(parse({}).breakdown.length === 0, 'parse empty');
print('ok');
