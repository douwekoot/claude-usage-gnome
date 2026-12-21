import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';
import Soup from 'gi://Soup?version=3.0';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {level, timeUntil, parse} from './usage.js';

Gio._promisify(Soup.Session.prototype, 'send_and_read_async');

const API = 'https://api.anthropic.com/api/oauth/usage';
const USAGE_PAGE = 'https://claude.ai/settings/usage';
const CREDS = GLib.build_filenamev([GLib.get_home_dir(), '.claude', '.credentials.json']);
const POLL_SECONDS = 300;
const MIN_REFRESH_MS = 60_000; // don't hit the API more than once a minute when the menu is reopened
const BAR_WIDTH = 248;
const COLORS = {ok: [0.55, 0.85, 1.0], warn: [1.0, 0.75, 0.35], crit: [1.0, 0.42, 0.42]};

// Reads the token Claude Code keeps fresh; we never refresh it ourselves so we can't race its token rotation.
function readToken() {
    const [, bytes] = GLib.file_get_contents(CREDS);
    return JSON.parse(new TextDecoder().decode(bytes)).claudeAiOauth.accessToken;
}

const Ring = GObject.registerClass(
class Ring extends St.DrawingArea {
    _init() {
        super._init({style_class: 'claude-usage-ring', y_align: Clutter.ActorAlign.CENTER});
        this._pct = null;
        this._lvl = 'ok';
    }

    set(pct) {
        this._pct = pct;
        this._lvl = pct === null ? 'ok' : level(pct);
        this.queue_repaint();
    }

    vfunc_repaint() {
        const cr = this.get_context();
        const [w, h] = this.get_surface_size();
        const r = Math.min(w, h) / 2 - 1.5, cx = w / 2, cy = h / 2;
        cr.setLineWidth(2.5);
        cr.setSourceRGBA(1, 1, 1, 0.22);
        cr.arc(cx, cy, r, 0, 2 * Math.PI);
        cr.stroke();
        if (this._pct) {
            const [red, g, b] = COLORS[this._lvl];
            cr.setSourceRGBA(red, g, b, 1);
            cr.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * Math.min(this._pct, 100) / 100);
            cr.stroke();
        }
        cr.$dispose();
    }
});

function meter(title) {
    const box = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, style_class: 'claude-usage-meter'});
    const head = new St.BoxLayout();
    head.add_child(new St.Label({text: title, style_class: 'claude-usage-title', x_expand: true}));
    const pct = new St.Label({text: '–', style_class: 'claude-usage-pct'});
    head.add_child(pct);
    const track = new St.Widget({style_class: 'claude-usage-track', width: BAR_WIDTH});
    const fill = new St.Widget({style_class: 'claude-usage-fill', width: 0});
    track.add_child(fill);
    const reset = new St.Label({text: ' ', style_class: 'claude-usage-sub'});
    box.add_child(head);
    box.add_child(track);
    box.add_child(reset);

    box.update = w => {
        if (!w) {
            pct.text = '–';
            fill.width = 0;
            reset.text = 'Not on this plan';
            return;
        }
        pct.text = `${w.pct}%`;
        fill.width = Math.round(BAR_WIDTH * Math.min(w.pct, 100) / 100);
        fill.style_class = `claude-usage-fill ${level(w.pct)}`;
        reset.text = w.resetsAt ? `Resets in ${timeUntil(w.resetsAt)}` : ' ';
    };
    return box;
}

const Indicator = GObject.registerClass(
class Indicator extends PanelMenu.Button {
    _init() {
        super._init(0.5, 'Claude Usage');
        this._session = new Soup.Session({timeout: 15});
        this._lastFetch = 0;
        this._data = null;

        const top = new St.BoxLayout({style_class: 'panel-status-menu-box claude-usage-panel'});
        this._ring = new Ring();
        this._label = new St.Label({text: '…', y_align: Clutter.ActorAlign.CENTER, style_class: 'claude-usage-panel-label'});
        top.add_child(this._ring);
        top.add_child(this._label);
        this.add_child(top);

        this.menu.box.add_style_class_name('claude-usage-glass');
        this._blur = new Shell.BlurEffect({mode: Shell.BlurMode.BACKGROUND, radius: 40, brightness: 0.85});
        this.menu.box.add_effect(this._blur);
        // BoxPointer paints offscreen by default, which leaves the background blur nothing to sample.
        this.menu.actor.offscreen_redirect = Clutter.OffscreenRedirect.AUTOMATIC_FOR_OPACITY;

        const card = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, style_class: 'claude-usage-card'});
        card.add_child(new St.Label({text: 'Claude usage', style_class: 'claude-usage-heading'}));
        this._sessionMeter = meter('Current session');
        this._weeklyMeter = meter('This week');
        card.add_child(this._sessionMeter);
        card.add_child(this._weeklyMeter);
        this._breakdown = new St.Label({style_class: 'claude-usage-sub claude-usage-breakdown', visible: false});
        this._breakdown.clutter_text.line_wrap = true;
        card.add_child(this._breakdown);

        const footer = new St.BoxLayout({style_class: 'claude-usage-footer'});
        this._status = new St.Label({text: 'Loading…', style_class: 'claude-usage-sub', x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        this._refreshBtn = new St.Button({style_class: 'claude-usage-btn', label: 'Refresh', can_focus: true});
        this._refreshBtn.connect('clicked', () => this._refresh(true));
        const openBtn = new St.Button({style_class: 'claude-usage-btn', label: 'Details', can_focus: true});
        openBtn.connect('clicked', () => {
            Gio.AppInfo.launch_default_for_uri(USAGE_PAGE, null);
            this.menu.close();
        });
        footer.add_child(this._status);
        footer.add_child(this._refreshBtn);
        footer.add_child(openBtn);
        card.add_child(footer);

        const item = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false, style_class: 'claude-usage-item'});
        item.add_child(card);
        this.menu.addMenuItem(item);

        this.menu.connect('open-state-changed', (_m, open) => {
            if (!open) return;
            this._render();
            this._refresh(false);
        });

        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, POLL_SECONDS, () => {
            this._refresh(true);
            return GLib.SOURCE_CONTINUE;
        });
        this._refresh(true);
    }

    async _refresh(force) {
        if (this._busy || (!force && Date.now() - this._lastFetch < MIN_REFRESH_MS)) return;
        this._busy = true;
        this._refreshBtn.label = 'Refreshing…';
        this._refreshBtn.reactive = false;
        try {
            let token;
            try {
                token = readToken();
            } catch {
                throw new Error('No Claude login found. Run claude to sign in.');
            }
            const msg = Soup.Message.new('GET', API);
            msg.request_headers.append('Authorization', `Bearer ${token}`);
            msg.request_headers.append('anthropic-beta', 'oauth-2025-04-20');
            const bytes = await this._session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, null);
            const code = msg.get_status();
            if (code === 401) throw new Error('Login expired. Open claude to refresh it.');
            if (code !== 200) throw new Error(`Usage service returned ${code}`);
            this._data = parse(JSON.parse(new TextDecoder().decode(bytes.get_data())));
            this._lastFetch = Date.now();
            this._error = null;
        } catch (e) {
            this._error = e instanceof GLib.Error ? 'Offline. Showing last known usage.' : e.message;
        } finally {
            this._busy = false;
            if (this._refreshBtn) {
                this._refreshBtn.label = 'Refresh';
                this._refreshBtn.reactive = true;
                this._render();
            }
        }
    }

    _render() {
        const d = this._data;
        const pct = d?.session?.pct ?? null;
        this._ring.set(pct);
        this._label.text = pct === null ? (this._error ? '!' : '…') : `${pct}%`;
        this._sessionMeter.update(d?.session);
        this._weeklyMeter.update(d?.weekly);
        this._breakdown.visible = !!d?.breakdown.length;
        if (d) this._breakdown.text = 'Weekly split: ' + d.breakdown.map(r => `${r.display_name} ${r.percent}%`).join(' · ');
        const ago = Math.round((Date.now() - this._lastFetch) / 60000);
        this._status.text = this._error ?? (ago < 1 ? 'Updated just now' : `Updated ${ago}m ago`);
    }

    destroy() {
        GLib.source_remove(this._timer);
        this._session.abort();
        this._refreshBtn = null;
        super.destroy();
    }
});

export default class ClaudeUsageExtension extends Extension {
    enable() {
        this._indicator = new Indicator();
        Main.panel.addToStatusArea(this.uuid, this._indicator);
    }

    disable() {
        this._indicator.destroy();
        this._indicator = null;
    }
}
