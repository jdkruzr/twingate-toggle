// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 jdkruzr
//
// Twingate Quick Settings toggle.
//
// State comes from `twingate status` (no privileges needed). Toggling runs
// `systemctl start|stop twingate.service`, which authenticates through polkit:
// GNOME shows its normal auth dialog unless a polkit rule allows it silently
// (see README: optional polkit rule).

import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {QuickMenuToggle, SystemIndicator} from 'resource:///org/gnome/shell/ui/quickSettings.js';

const UNIT = 'twingate.service';
const ICON = 'network-vpn-symbolic';
const POLL_SECONDS = 60;          // fallback only; network-changed + menu-open do the real work
const SETTLE_TRIES = 20;          // seconds to wait for a start/stop to take effect
const ANSI = /\x1b\[[0-9;]*m/g;

const SUBTITLES = {
    'online': 'Connected',
    'offline': 'Offline',
    'authenticating': 'Needs sign-in',
    'not-running': 'Off',
};

function run(argv, cancellable) {
    return new Promise((resolve, reject) => {
        let proc;
        try {
            proc = Gio.Subprocess.new(argv,
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
        } catch (e) {
            reject(e);
            return;
        }
        proc.communicate_utf8_async(null, cancellable, (p, res) => {
            try {
                const [, stdout, stderr] = p.communicate_utf8_finish(res);
                resolve({
                    ok: p.get_successful(),
                    stdout: (stdout ?? '').replace(ANSI, ''),
                    stderr: (stderr ?? '').replace(ANSI, ''),
                });
            } catch (e) {
                reject(e);
            }
        });
    });
}

const TwingateToggle = GObject.registerClass(
class TwingateToggle extends QuickMenuToggle {
    _init() {
        super._init({title: 'Twingate', iconName: ICON, toggleMode: false});

        this._cancellable = new Gio.Cancellable();
        this._timeouts = new Set();
        this._busy = false;
        this._refreshing = false;
        this._cli = GLib.find_program_in_path('twingate');

        this.menu.setHeader(ICON, 'Twingate');
        this._statusItem = new PopupMenu.PopupMenuItem('', {reactive: false});
        this.menu.addMenuItem(this._statusItem);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem('Resources'));
        this._resources = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this._resources);

        this.connect('clicked', () => this._toggle());
        this.menu.connect('open-state-changed', (_m, open) => {
            if (open)
                this._refreshResources();
        });
        this.connect('destroy', () => this._teardown());

        this._setState(null);
        this.refresh();
    }

    _teardown() {
        this._cancellable.cancel();
        for (const id of this._timeouts)
            GLib.source_remove(id);
        this._timeouts.clear();
    }

    _sleep(ms) {
        return new Promise(resolve => {
            const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
                this._timeouts.delete(id);
                resolve();
                return GLib.SOURCE_REMOVE;
            });
            this._timeouts.add(id);
        });
    }

    get _dead() {
        return this._cancellable.is_cancelled();
    }

    // Returns a lowercase status word, or null if it could not be determined.
    async _queryStatus() {
        if (!this._cli)
            return null;
        const r = await run([this._cli, 'status', '-d'], this._cancellable);
        const word = (r.stdout.trim() || r.stderr.trim()).split('\n')[0].trim().toLowerCase();
        return word || null;
    }

    _setState(status) {
        this._status = status;
        this.checked = status === 'online';
        let text;
        if (!this._cli)
            text = 'CLI not found';
        else if (status === null)
            text = 'Unknown';
        else
            text = SUBTITLES[status] ?? status;
        this.subtitle = text;
        this._statusItem.label.text = `Status: ${text}`;
    }

    async refresh() {
        if (this._refreshing || this._busy || this._dead)
            return;
        this._refreshing = true;
        try {
            const status = await this._queryStatus();
            if (!this._dead)
                this._setState(status);
        } catch (e) {
            if (!this._dead) {
                console.error(`twingate-toggle: status failed: ${e.message}`);
                this._setState(null);
            }
        } finally {
            this._refreshing = false;
        }
    }

    async _refreshResources() {
        await this.refresh();
        if (this._dead)
            return;
        let rows = [];
        try {
            if (this._cli && this.checked) {
                const r = await run([this._cli, 'resources', '-d'], this._cancellable);
                rows = r.stdout.split('\n').slice(1)
                    .map(l => l.split('\t').map(c => c.trim()))
                    .filter(c => c.length >= 2 && c[0]);
            }
        } catch (e) {
            if (this._dead)
                return;
            console.error(`twingate-toggle: resources failed: ${e.message}`);
        }
        if (this._dead)
            return;
        this._resources.removeAll();
        if (rows.length === 0) {
            this._resources.addMenuItem(new PopupMenu.PopupMenuItem(
                this.checked ? 'None' : 'Not connected', {reactive: false}));
            return;
        }
        for (const [name, address] of rows) {
            this._resources.addMenuItem(new PopupMenu.PopupMenuItem(
                `${name}  —  ${address}`, {reactive: false}));
        }
    }

    async _toggle() {
        if (this._busy || this._dead)
            return;
        const target = !this.checked;
        this._busy = true;
        this.subtitle = target ? 'Connecting…' : 'Disconnecting…';
        try {
            const r = await run(['systemctl', target ? 'start' : 'stop', UNIT], this._cancellable);
            if (!r.ok) {
                Main.notifyError('Twingate',
                    r.stderr.trim() || `Could not ${target ? 'start' : 'stop'} ${UNIT}`);
            } else {
                for (let i = 0; i < SETTLE_TRIES && !this._dead; i++) {
                    await this._sleep(1000);
                    const status = await this._queryStatus();
                    if (this._dead)
                        return;
                    this._setState(status);
                    this.subtitle = target ? 'Connecting…' : 'Disconnecting…';
                    if ((status === 'online') === target)
                        break;
                }
            }
        } catch (e) {
            if (!this._dead) {
                console.error(`twingate-toggle: toggle failed: ${e.message}`);
                Main.notifyError('Twingate', e.message);
            }
        } finally {
            this._busy = false;
            if (!this._dead)
                this.refresh();
        }
    }
});

const TwingateIndicator = GObject.registerClass(
class TwingateIndicator extends SystemIndicator {
    _init() {
        super._init();
        this._indicator = this._addIndicator();
        this._indicator.iconName = ICON;

        this.toggle = new TwingateToggle();
        this.toggle.bind_property('checked', this._indicator, 'visible',
            GObject.BindingFlags.SYNC_CREATE);
        this.quickSettingsItems.push(this.toggle);
    }
});

export default class TwingateToggleExtension extends Extension {
    enable() {
        this._indicator = new TwingateIndicator();
        const qs = Main.panel.statusArea.quickSettings;
        qs.addExternalIndicator(this._indicator);
        const toggle = this._indicator.toggle;

        // Refresh when the dropdown opens, when the network changes (tunnel
        // interface appearing/disappearing), and on a slow fallback timer.
        this._menuId = qs.menu.connect('open-state-changed', (_m, open) => {
            if (open)
                toggle.refresh();
        });
        this._netmon = Gio.NetworkMonitor.get_default();
        this._netId = this._netmon.connect('network-changed', () => toggle.refresh());
        this._pollId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, POLL_SECONDS, () => {
            toggle.refresh();
            return GLib.SOURCE_CONTINUE;
        });
    }

    disable() {
        if (this._pollId) {
            GLib.source_remove(this._pollId);
            this._pollId = null;
        }
        if (this._netId) {
            this._netmon.disconnect(this._netId);
            this._netId = null;
        }
        this._netmon = null;
        if (this._menuId) {
            Main.panel.statusArea.quickSettings?.menu.disconnect(this._menuId);
            this._menuId = null;
        }
        if (this._indicator) {
            this._indicator.quickSettingsItems.forEach(item => item.destroy());
            this._indicator.destroy();
            this._indicator = null;
        }
    }
}
