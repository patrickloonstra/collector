'use strict';
/**
 * Anonieme telling: hoeveel installaties er zijn, op welke versie, en hoe lang de app open en in gebruik is.
 *
 * Wat er verstuurd wordt, en niets anders:
 *  - een willekeurige installatiecode (eenmalig gemaakt, niet te herleiden tot een persoon of apparaat),
 *  - een willekeurige code per keer dat de app opstart (sessie),
 *  - de versie van Collector, macOS-versie en chip (arm64),
 *  - wat er gebeurt: eerste start, start, bijgewerkt (met de vorige versie), nog open, afgesloten,
 *  - hoe lang de app open is en hoe lang het venster daarvan voorop stond (in seconden).
 * Nooit: beelden, namen, mappen, zoektermen, wat je in de app doet, of je IP-adres (de server bewaart dat niet).
 * Uit te zetten in Instellingen; dan wordt er niets meer verstuurd.
 */
const crypto = require('crypto'), os = require('os');

const PING_URL = process.env.COLLECTOR_PING_URL || 'https://dev.patrickloonstra.nl/collector/api/ping.php';
const ELKE = 15 * 60 * 1000; // elk kwartier een teken van leven, zodat we weten hoe lang de app open is

class Telling {
  constructor({ readConfig, writeConfig, version, log, enabled = true }) {
    Object.assign(this, { readConfig, writeConfig, version, log: log || (() => {}) });
    this.enabled = enabled;
    this.sessie = crypto.randomUUID();
    this.t0 = Date.now(); this.voorSinds = null; this.voor = 0; this.timer = null;
  }
  get aan() { return this.enabled && this.readConfig().telling !== false; }
  installId() {
    const c = this.readConfig();
    if (c.installId && /^[0-9a-f-]{36}$/.test(c.installId)) return c.installId;
    const id = crypto.randomUUID(); this.writeConfig({ ...c, installId: id }); return id;
  }
  /** Het venster staat voorop (true) of niet (false): telt mee als 'in gebruik'. */
  focus(on) {
    if (on && this.voorSinds == null) this.voorSinds = Date.now();
    if (!on && this.voorSinds != null) { this.voor += Date.now() - this.voorSinds; this.voorSinds = null; }
  }
  duur() {
    const voor = this.voor + (this.voorSinds != null ? Date.now() - this.voorSinds : 0);
    return { open: Math.round((Date.now() - this.t0) / 1000), voor: Math.round(voor / 1000) };
  }
  async stuur(gebeurtenis, extra = {}) {
    if (!this.aan) return false;
    const body = { id: this.installId(), sessie: this.sessie, versie: this.version, gebeurtenis, os: process.platform, osVersie: os.release(), arch: process.arch, ...this.duur(), ...extra };
    try {
      const r = await fetch(PING_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'Collector-app' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
      return r.ok;
    } catch (e) { return false; } // geen verbinding: dan niet, en zonder te mopperen
  }
  /** Bij het opstarten: eerste start, gewone start, of de eerste start na een update. */
  async start() {
    const c = this.readConfig(), vorige = c.lastVersion;
    if (vorige !== this.version) this.writeConfig({ ...this.readConfig(), lastVersion: this.version });
    const ok = await this.stuur(!vorige ? 'eerste-start' : vorige !== this.version ? 'bijgewerkt' : 'start', vorige && vorige !== this.version ? { van: vorige } : {});
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => { this.stuur('open'); }, ELKE);
    if (this.timer.unref) this.timer.unref();
    return ok;
  }
  /** Bij afsluiten: kort, want de app wacht niet lang. */
  async stop() {
    if (this.timer) clearInterval(this.timer);
    this.focus(false);
    return Promise.race([this.stuur('stop'), new Promise(r => setTimeout(() => r(false), 1500))]);
  }
  /** Voor Instellingen: staat het aan, en wat is de code (zodat iemand die kan opvragen of laten wissen). */
  status() { return { aan: this.readConfig().telling !== false, id: this.readConfig().installId || null }; }
  zet(on) { this.writeConfig({ ...this.readConfig(), telling: !!on }); if (on && this.enabled) this.stuur('start'); return this.status(); }
}
module.exports = { Telling, PING_URL };
