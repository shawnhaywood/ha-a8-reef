/* Dashboard card for the a8_reef integration. */
const CH = [
  ["w", "White", "#f2f6ff"],
  ["b", "Blue", "#2f7dff"],
  ["r", "Red", "#ff5a5a"],
  ["g", "Green", "#3ddc6f"],
  ["b2", "Royal Blue", "#5ac8fa"],
  ["p", "Purple", "#b56bff"],
  ["uv", "UV", "#e08bff"],
  ["wm", "Warm white", "#ffd28a"],
];
const PAGES = [
  ["overview", "Overview", "mdi:home-outline", "Your aquarium lighting right now."],
  ["channels", "Channels", "mdi:format-list-bulleted", "Try levels on the lights right now."],
  ["programs", "Light programs", "mdi:chart-bell-curve", "Shape the day, then save it to the lights."],
  ["points", "All points", "mdi:grid", "Every hourly value, by channel."],
  ["acclimation", "Acclimation", "mdi:sprout-outline", "Start dim and rise a little each day."],
  ["effects", "Effects", "mdi:creation-outline", "Temporary scenes. The schedule comes back after."],
  ["device", "Device & backups", "mdi:cog-outline", "Status, and earlier schedules to restore."],
];
const PRESETS = [
  ["preview", "Preview", "mdi:play", "Runs the whole day in 48 seconds"],
  ["moonlight", "Moonlight", "mdi:moon-waning-crescent", "Dim blue for 2 hours"],
  ["clouds", "Clouds", "mdi:weather-cloudy", "Drifting shade for 1 hour"],
  ["thunder", "Thunder", "mdi:weather-lightning", "Dark with flashes for 30 minutes"],
  ["feeding", "Feeding", "mdi:fishbowl-outline", "Soft light for 10 minutes"],
  ["night_feeding", "Night feeding", "mdi:fish", "Dim red for 10 minutes, to see the tank at night"],
  ["day", "Day mode", "mdi:white-balance-sunny", "Brightest hour of the schedule for 2 hours"],
  ["night", "Night mode", "mdi:weather-night", "Faintest blue for 2 hours"],
  ["off_today", "Off today", "mdi:power", "Dark until midnight"],
];
/* Left out of the buttons so they aren't started by accident. The Mode setting and automations still have them. */
const HIDDEN = ["night", "off_today"];
const SHOWN = PRESETS.filter((p) => !HIDDEN.includes(p[0]));
const HIDDEN_NOTE = `<p class="mu sm" style="margin:12px 0 0">Night and Off today are hidden here but still available. Use each light's Mode setting, under Settings, Devices & services, A8 Reef Light, or an automation.</p>`;
const MODE_NAMES = { schedule: "Schedule", manual: "Manual", ...Object.fromEntries(PRESETS.map((p) => [p[0], p[1]])) };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const hh = (h) => `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;
const time = (d) => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
/* Light temperatures in Celsius from which a light counts as warm, then as too hot. */
const WARM = 60;
const HOT = 70;
const clone = (x) => JSON.parse(JSON.stringify(x));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/* The levels a light stores at a percentage. A channel that is on stays on at 1% or more, as in protocol.py. */
const scaled = (rows, percent) => rows.map((row) => row.map((v) => (v ? Math.max(1, Math.min(100, Math.round((v * percent) / 100))) : 0)));
/* Night blue with the moon, as in protocol.py: hours with nothing on but dim blue. */
const NIGHT_BLUE = 5;
const isBlue = (c) => c === 1 || c === 4;
const isNight = (rows, h) => rows.some((row, c) => isBlue(c) && row[h]) && rows.every((row, c) => row[h] <= (isBlue(c) ? NIGHT_BLUE : 0));
const moonlit = (rows, moon) => {
  if (typeof moon?.light !== "number") return rows;
  const lit = (own) => {
    const low = Math.max(own, moon.min || 0);
    return low + Math.floor(Math.max(0, moon.max - low) * moon.light + 0.5);
  };
  return rows.map((row, c) => row.map((v, h) => (isBlue(c) && v && isNight(rows, h) ? lit(v) : v)));
};
/* Several history lines as one sum, unknown while any of them is. */
function total(list) {
  const last = list.map(() => null);
  const sum = (values) => (values.includes(null) ? null : values.reduce((a, b) => a + b, 0));
  const raw = list
    .flatMap((s, i) => s.raw.map(([t, v]) => [t, v, i]))
    .sort((a, b) => a[0] - b[0])
    .map(([t, v, i]) => ((last[i] = v), [t, sum(last)]));
  return { ...list[0], raw, values: list[0].values.map((_, n) => sum(list.map((s) => s.values[n]))) };
}
const DRAFTS_KEY = "a8-reef-drafts";
/* One color per light in the history charts, in the order of the lights. */
const LINES = ["#3987e5", "#d95926", "#199e70", "#c98500"];
const RANGES = [[24, "24 hours"], [72, "3 days"], [168, "7 days"]];
const HISTORY = { peak: "Percent of daily peak", online: "Online", temp: "Light temperature", watts: "Watts, all lights" };
const ROWS_KEY = "a8-reef-hidden-rows";

/* Change what is on the page into the new HTML, touching only what differs. Replacing everything at once made the
 * page shorter for a moment, and the browser then lost the place someone had scrolled to. */
function patch(place, html, force) {
  const next = document.createElement("template");
  next.innerHTML = html;
  const active = place.getRootNode().activeElement;
  const alike = (a, b) => a.nodeType === b.nodeType && a.nodeName === b.nodeName && a.dataset?.key === b.dataset?.key;
  const walk = (to, from) => {
    let a = to.firstChild;
    let b = from.firstChild;
    while (b) {
      const then = b.nextSibling;
      if (!a) to.append(b);
      else {
        const after = a.nextSibling;
        if (!alike(a, b)) a.replaceWith(b);
        else if (a.nodeType !== 1) {
          if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue;
        } else {
          const value = a.getAttribute("value");
          for (const { name } of [...a.attributes]) if (!b.hasAttribute(name) && a.localName !== "ha-icon") a.removeAttribute(name);
          for (const { name, value: v } of b.attributes) if (a.getAttribute(name) !== v) a.setAttribute(name, v);
          if (a.localName === "input" && (a !== active || force) && (a.dataset.set || a.dataset.cell || value !== b.getAttribute("value"))) a.value = b.getAttribute("value");
          if (!a.hasAttribute("data-keep")) walk(a, b);
        }
        a = after;
      }
      b = then;
    }
    while (a) {
      const after = a.nextSibling;
      a.remove();
      a = after;
    }
  };
  walk(place, next.content);
}

/* The light itself says it holds fixed levels, and nothing here asked for that. */
const ownManual = (l) => l.online && l.light_mode === "manual" && l.mode === "schedule";
/* Percent of the daily peak, averaged over the lights that answer. The header, the ring and the scene all use this,
 * because each light reports at its own moment and one can be a percent ahead of the others. */
function dailyPeak(lights) {
  const sum = (list) => list.reduce((s, v) => s + v, 0);
  const known = lights
    .filter((l) => l.online && l.levels && l.stored_schedule)
    .map((l) => [sum(Object.values(l.levels)), sum(l.stored_schedule.map((row) => Math.max(...row)))]);
  return known.length ? Math.round((sum(known.map(([now, peak]) => (peak ? Math.min(1, now / peak) : 0))) / known.length) * 100) : null;
}
function moon(now) {
  const month = 29.530588853;
  const age = (((now - Date.UTC(2000, 0, 6, 18, 14)) / 864e5) % month + month) % month;
  const lit = Math.round(((1 - Math.cos((2 * Math.PI * age) / month)) / 2) * 100);
  const until = (target) => Math.round((target - age + month) % month);
  const name = lit <= 2 ? "New moon" : lit >= 98 ? "Full moon" : age < month / 2 ? "Waxing moon" : "Waning moon";
  return { age: age / month, lit, name, full: until(month / 2), fresh: until(month) };
}

const CSS = `
:host{display:block;container-type:inline-size;--bg:#0a0e20;--surface:#141a35;--surface2:#1b2245;--glass:rgba(24,30,64,.72);--tx:#e8ecfa;--mu:#9aa3c7;--ln:#2a3262;
  --g:#4cc9f0;--ok:#3fdc86;--warn:#f5a524;--bad:#ff6d62;--edge:rgba(160,150,255,.16);--disp:"Arial Narrow",system-ui,sans-serif;
  font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--tx);color-scheme:dark}
*{box-sizing:border-box}
.wrap{min-height:calc(100vh - var(--header-height,56px));background:#0a0e20 linear-gradient(180deg,#04060e 0,#070a17 260px,#0a0e20 900px,#0c1126 100%)}
.app{max-width:1280px;margin:0 auto;padding:16px;display:flex;flex-direction:column;gap:16px;font-size:15px;line-height:1.4}
button,input,select{font:inherit;color:inherit}
button{cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px;background:var(--surface2);border:1px solid var(--ln);border-radius:10px;padding:8px 14px;min-height:42px;font-size:14px;font-weight:500}
button:hover{border-color:var(--g)}
button:focus-visible,input:focus-visible,select:focus-visible,[tabindex]:focus-visible{outline:3px solid var(--g);outline-offset:2px}
button:disabled{opacity:.45;cursor:not-allowed;border-color:var(--ln)}
button.on{background:var(--g);color:#06101c;border-color:var(--g);font-weight:700}
button.quiet{background:none}
.saved{color:var(--ok);display:inline-flex;align-items:center;gap:6px}
button.name{background:none;border-color:transparent;padding:6px 8px;margin-left:-8px;text-align:left;justify-content:flex-start;font-weight:400;min-width:0;max-width:100%;overflow-wrap:anywhere}button.name:hover{border-color:var(--g)}button.name ha-icon{--mdc-icon-size:16px;color:var(--mu);flex:none}
ha-icon{--mdc-icon-size:18px;display:inline-flex;vertical-align:middle;line-height:0}
.dot{display:inline-block;flex:none;width:9px;height:9px;border-radius:50%;background:var(--ok);box-shadow:0 0 8px var(--ok);margin-right:7px}
.dot.off,.dot[data-k="bad"]{background:var(--bad);box-shadow:0 0 8px var(--bad)}
.dot[data-k="warn"]{background:var(--warn);box-shadow:0 0 8px var(--warn)}
h1,h2{font-family:var(--disp);margin:0;text-wrap:balance}
.top{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px}
h1{font-size:30px;line-height:1.05;letter-spacing:.01em}
.banner{flex:1 1 280px;min-width:0;display:flex;gap:10px;align-items:center;padding:8px 14px;border-radius:12px;border:1px solid var(--edge);background:var(--glass);font-weight:500}
.banner .dot{width:12px;height:12px;margin:0}
.banner small{color:var(--mu);font-weight:400;display:block;font-size:13px}
.kpis{display:flex;gap:8px;flex-wrap:wrap}
.kpi{display:block;text-align:left;font-weight:400;line-height:1.4;min-height:0;background:var(--glass);border:1px solid var(--edge);border-left:6px solid var(--ok);border-radius:12px;padding:6px 12px;min-width:104px}
.kpi:hover{border-color:var(--g)}
.kpi b{display:block;font-family:var(--disp);font-size:22px;line-height:1.1;font-variant-numeric:tabular-nums}
.kpi span{font-size:12px;color:var(--mu);display:block}
.kpi[data-k="warn"]{border-left-color:var(--warn)}.kpi[data-k="bad"]{border-left-color:var(--bad)}
nav{display:flex;flex-wrap:wrap;gap:8px}
main{min-width:0}
h2{margin:0 0 10px;font-size:22px}
h2.big{font-size:34px;letter-spacing:.02em;line-height:1;margin:4px 0 6px}
.lede{margin:0 0 12px}
.mu{color:var(--mu)}
.sm{font-size:13px}
.cap{font-size:12px;letter-spacing:.14em;text-transform:uppercase;font-weight:600;color:var(--mu)}
.tabs{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px}
.tabs button{border-radius:99px;padding:6px 14px;min-height:40px}
.tabs button.on{background:rgba(76,201,240,.16);color:var(--tx)}
.grid{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:16px}
.card{border:1px solid var(--edge);border-radius:16px;padding:16px;background:var(--glass);min-width:0;margin-bottom:16px}
.grid .card{margin:0}
.col{display:flex;flex-direction:column;gap:16px;min-width:0}
.row{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.between{justify-content:space-between}
.hero{display:flex;flex-direction:column}
.now{display:flex;gap:8px 14px;align-items:center;justify-content:space-between;flex-wrap:wrap}
.now h2{margin:0;font-size:24px;display:inline}.now .mu{margin-left:8px}
.live{margin:12px 0;width:100%;flex:1}
.rings{display:flex;flex-wrap:wrap;gap:14px 26px;justify-content:space-around}
.ring{display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center}
.ring>div{position:relative;width:104px;height:104px}
.ring svg{width:100%;height:100%;overflow:visible;transform:rotate(-90deg)}
.ring b{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:22px;color:#fff;font-variant-numeric:tabular-nums}
.ring .cap{letter-spacing:.1em}
button.ring{background:none;border:0;padding:4px;min-height:0;font-weight:400}button.ring:hover .cap{color:var(--g)}
.pre{display:grid;grid-template-columns:repeat(auto-fit,minmax(118px,1fr));gap:10px;margin-top:12px}
.pre button{padding:10px 6px;min-height:52px}
.sure{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;border:1px solid var(--g);border-radius:12px;padding:10px 12px}
.sure .row{gap:8px}.sure button{min-height:44px}
.chan button{flex-direction:column;gap:0;border-radius:12px;min-width:104px;line-height:1.3}
.chan b{font-size:17px;font-variant-numeric:tabular-nums;font-family:var(--disp)}
.chan button>span{white-space:nowrap}
.over{display:flex;align-items:center;gap:6px 14px;flex-wrap:wrap;margin-bottom:10px}
.cmp{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin:4px 0 12px}.cmp label{display:flex;align-items:center;gap:10px;min-width:0;max-width:100%}.cmp label span{flex:none}
select{background:var(--surface2);border:1px solid var(--ln);border-radius:10px;padding:8px 10px;min-height:42px;min-width:0;max-width:100%;text-overflow:ellipsis}select option{background:#141a35;color:#e8ecfa}
.chan small{font-size:11px;font-weight:400;color:var(--mu);white-space:nowrap}
.peak .over{margin:14px 0 4px}.peak button{min-width:42px;padding:8px 0;justify-content:center}
.over input{flex:1 1 200px;width:auto}.over b{font-size:22px;font-family:var(--disp);min-width:58px}
td small{display:block;height:14px;font-size:11px;line-height:14px;color:var(--g);white-space:nowrap}
.tabs button.hid{opacity:.5;text-decoration:line-through}
.legend{display:inline-flex;align-items:center;gap:6px;margin-right:14px}.legend svg{width:26px;height:8px}
dialog{border:1px solid var(--edge);border-radius:16px;background:#141a35;color:var(--tx);padding:16px;width:min(760px,calc(100vw - 20px));max-height:calc(100vh - 20px);overflow:auto;font-size:15px}
dialog::backdrop{background:rgba(2,4,12,.7)}
dialog h2{margin:0}
dialog table{width:100%;font-size:14px;margin-top:10px}dialog td,dialog th{padding:6px 4px;text-align:right}
dialog tr+tr>*{border-top:1px solid var(--ln)}
dialog th:first-child{color:var(--tx);background:none;position:static}
.chs{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:12px}
.ch{border:1px solid var(--edge);border-radius:14px;padding:12px 14px;background:linear-gradient(145deg,rgba(46,38,104,.7),rgba(20,26,58,.8))}
.ch .v{font-family:var(--disp);font-size:26px;line-height:1;font-weight:600;font-variant-numeric:tabular-nums}
.chs .card{background:linear-gradient(145deg,rgba(46,38,104,.7),rgba(20,26,58,.8))}
.bar{height:10px;border-radius:99px;background:rgba(255,255,255,.08);overflow:hidden;margin-top:10px}
.bar i{display:block;height:100%;border-radius:99px}
.tabs .sw,.tabs .dot{margin-right:0}
.tabs.chan .sw{margin-right:6px}
.sw{display:inline-block;width:12px;height:12px;border-radius:50%;margin-right:8px;vertical-align:-1px}
input[type=range]{width:100%;height:28px;accent-color:var(--g);background:none}
input[type=number],input[type=text]{color:inherit;font:inherit;background:var(--surface);border:1px solid var(--ln);border-radius:8px;padding:8px;width:84px}
input[type=text]{width:220px;max-width:100%}
.note{border:1px solid rgba(245,165,36,.55);background:linear-gradient(90deg,rgba(245,165,36,.14),transparent 75%),var(--surface2);border-left:6px solid var(--warn);border-radius:12px;padding:10px 14px;margin-bottom:14px}
.err{border-color:rgba(255,109,98,.55);border-left-color:var(--bad);background:linear-gradient(90deg,rgba(255,109,98,.14),transparent 75%),var(--surface2)}
.scroll{overflow-x:auto}
table{border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}
td,th{padding:2px;text-align:center;font-weight:400}
th{color:var(--mu)}
th:first-child{text-align:left;position:sticky;left:0;background:#141a38;padding-right:10px;white-space:nowrap}
td input[type=number]{width:44px;padding:6px 2px;text-align:center;appearance:textfield;-moz-appearance:textfield}
td input::-webkit-inner-spin-button{display:none}
td input.ch2{border-color:var(--g);color:var(--g)}
svg.plot{width:100%;height:auto;display:block;touch-action:none;user-select:none}
svg text{font-family:inherit;fill:var(--mu);font-size:12px}
.list>div{display:flex;justify-content:space-between;gap:12px;align-items:center;border-top:1px solid var(--ln);padding:10px 0;flex-wrap:wrap}
@container (max-width:900px){.grid{grid-template-columns:minmax(0,1fr)}}
@container (max-width:700px){.peak .over input{order:1;flex-basis:100%}.peak .over .mu{order:2}.app{padding:10px;gap:12px}h1{font-size:24px}
 .kpis{width:100%;display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}.kpi{min-width:0;padding:6px 8px;border-left-width:4px}.kpi b{font-size:16px;white-space:nowrap}.kpi span{font-size:11px}.kpi.watts{grid-column:1/-1;display:flex;justify-content:flex-start;align-items:baseline;gap:8px}
 nav{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
 nav button{flex-direction:column;gap:3px;padding:6px 2px;font-size:11.5px;line-height:1.15;min-height:54px}
 .tabs{display:grid;grid-template-columns:repeat(auto-fit,minmax(104px,1fr));gap:6px}.tabs button{padding:6px 4px;font-size:13px;min-width:0;gap:0 6px;flex-wrap:wrap}
 .chan{grid-template-columns:repeat(4,minmax(0,1fr))}.chan button{font-size:11px;gap:2px}.tabs.chan .sw{width:9px;height:9px;margin:0 3px 0 0}
 .now .row{width:100%}.now .row button{flex:1}.card{padding:12px}.ring>div{width:88px;height:88px}.rings{gap:12px}}
@container (max-width:375px){.kpi{padding:6px 5px}.kpi b{font-size:14px}.chan button{font-size:10px;padding:6px 1px}.tabs.chan .sw{width:8px;height:8px}}
@media(prefers-reduced-motion:no-preference){.bar i{transition:width .4s}}
`;

class A8ReefCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.page = "overview";
    this.pick = "all";
    this.channel = 0;
    this.draft = null;
    this.ask = null;
    this.error = null;
    this.busy = false;
    this.held = false;
    const root = this.shadowRoot;
    root.innerHTML = `<style>${CSS}</style><div class="wrap"><div class="app"><header class="top"></header><nav></nav><main></main></div></div><dialog></dialog>`;
    this.percent = null;
    this.moonPick = null;
    this.saving = this.saved = null;
    this.compare = null;
    this.hist = null;
    this.hour = null;
    try {
      this.hiddenRows = JSON.parse(localStorage.getItem(ROWS_KEY)) || [];
    } catch {
      this.hiddenRows = [];
    }
    const sheet = this._sheet = root.querySelector("dialog");
    sheet.addEventListener("close", () => (this.hist = null));
    sheet.addEventListener("click", (e) => e.target === sheet && sheet.close());
    root.addEventListener("pointerout", (e) => {
      if (this.dragging) return;
      if (this.hour !== null && e.target.closest("svg[data-edit]") && !e.relatedTarget?.closest?.("svg[data-edit]")) {
        this.hour = null;
        this._redrawPlot();
      }
      if (this.hist?.at != null && !e.relatedTarget?.closest?.("svg[data-hist]")) {
        this.hist.at = null;
        this._drawHistory();
      }
    });
    root.addEventListener("click", (e) => this._click(e));
    root.addEventListener("input", (e) => this._input(e));
    root.addEventListener("keydown", (e) => {
      if (e.target.dataset?.field !== "name") return;
      if (e.key === "Enter") this._saveName(e.target.dataset.arg);
      if (e.key === "Escape") {
        this.ask = null;
        this._render(true);
      }
    });
    root.addEventListener("change", (e) => this._change(e));
    root.addEventListener("pointerdown", (e) => this._down(e));
    root.addEventListener("pointermove", (e) => this._move(e));
    for (const end of ["pointerup", "pointercancel"]) {
      root.addEventListener(end, () => {
        if (!this.dragging && !this.held) return;
        if (this.dragging) this._show();
        this.dragging = false;
        this.held = false;
        setTimeout(() => this._render(), 0);
      });
    }
    // Catch up on updates that were held back while a field was being edited.
    root.addEventListener("focusout", (e) => {
      if (e.target.matches("input")) setTimeout(() => this._render(), 0);
    });
  }

  setConfig(config) {
    this.config = config || {};
  }
  getCardSize() {
    return 12;
  }
  getGridOptions() {
    return { columns: "full" };
  }
  static getStubConfig() {
    return {};
  }

  set hass(hass) {
    this._hass = hass;
    const ids = Object.keys(hass.states).filter((id) => id.startsWith("sensor.") && hass.states[id].attributes.a8_reef);
    const lights = ids
      .map((id) => ({ ...hass.states[id].attributes, average: hass.states[id].state, entity: id }))
      .filter((l) => !this.config.lights || this.config.lights.map(String).includes(l.light_id))
      .sort((a, b) => a.light_name.localeCompare(b.light_name, undefined, { numeric: true }));
    if (this._opened) {
      this._opened = false;
      setTimeout(() => this._look(), 0);
    }
    const before = this._meters && JSON.stringify(this._meters);
    const changed = !same(lights, this.lights);
    this.lights = lights;
    this._meters = this._readMeters();
    if (!changed && before === JSON.stringify(this._meters)) return;
    this._render();
  }
  connectedCallback() {
    this._timer = setInterval(() => this._render(), 30000);
    // Home Assistant may hand over the states before or after the card is on the page.
    this._opened = !this.lights;
    if (this.lights) setTimeout(() => this._look(), 0);
    this._seen = () => document.visibilityState === "visible" && this._look();
    document.addEventListener("visibilitychange", this._seen);
    this._wide = new ResizeObserver(() => {
      if (this._width === this._room()) return;
      this._render();
      this._drawHistory();
    });
    this._wide.observe(this);
  }
  disconnectedCallback() {
    clearInterval(this._timer);
    this._wide.disconnect();
    document.removeEventListener("visibilitychange", this._seen);
    this._endShow();
    if (this._sheet.open) this._sheet.close();
  }
  /* Someone opened the page or came back to it: ask the lights that haven't answered in the last minute. */
  _look() {
    if (!this.isConnected || !this._hass || Date.now() - (this._looked || 0) < 15000) return;
    const old = this.lights.filter((l) => !l.online || l.missed || !(Date.now() - new Date(l.last_answer) < 60000));
    if (!old.length) return;
    this._looked = Date.now();
    this._hass.callService("a8_reef", "refresh", { light_id: old.map((l) => l.light_id) }, undefined, false).catch(() => {});
  }
  _ago(l) {
    if (!l.last_answer) return "";
    const then = new Date(l.last_answer);
    const minutes = Math.floor((Date.now() - then) / 60000);
    return minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min ago` : then.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  }

  /* The lights that are controlled together: all except the spares. */
  get group() {
    const tank = this.lights.filter((l) => !l.spare);
    return tank.length ? tank : this.lights;
  }
  get chosen() {
    const found = this.lights.filter((l) => l.light_id === this.pick);
    return found.length ? found : this.group;
  }
  get lead() {
    return this.chosen.find((l) => l.online && l.schedule) || this.chosen[0];
  }
  get names() {
    return this.chosen.map((l) => l.light_name).join(", ");
  }

  async _call(service, data = {}) {
    this.error = null;
    this.busy = true;
    this._render(true);
    let ok = true;
    try {
      await this._hass.callService("a8_reef", service, { light_id: this.chosen.map((l) => l.light_id), ...data }, undefined, false);
    } catch (e) {
      ok = false;
      this.error = e.message || String(e);
    }
    this.busy = false;
    this._render(true);
    return ok;
  }

  /* ---- events ---- */
  _click(e) {
    const el = e.target.closest("[data-do]");
    if (!el || el.disabled) return;
    const arg = el.dataset.arg;
    const acts = {
      page: () => {
        this._endShow();
        this.hour = null;
        this.page = arg;
      },
      back: () => {
        history.pushState(null, "", this.config.back_path);
        window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
      },
      pick: () => {
        this._endShow();
        this.saved = this.compare = null;
        this._keepDraft();
        this.pick = arg;
        this._findDraft();
      },
      history: () => this._openHistory(arg, el.dataset.light),
      range: () => this._loadHistory(+arg),
      close: () => this._sheet.close(),
      row: () => this._hideRows(this.hiddenRows.includes(arg) ? this.hiddenRows.filter((k) => k !== arg) : [...this.hiddenRows, arg]),
      allrows: () => this._hideRows([]),
      showing: () => {
        this.liveEdit = !this.liveEdit;
        if (this.liveEdit) this._show();
        else this._endShow();
      },
      channel: () => (this.channel = +arg),
      peak: () => {
        this._setPeak(this._peak + +arg);
        this._show();
      },
      resume: () => this._call("resume_schedule"),
      manual: () => this._call("set_levels", { levels: {} }),
      preset: () => {
        if (this.lead.mode === arg) this._call("resume_schedule");
        else this.ask = `preset-${arg}`;
      },
      start: () => this._call("run_preset", { preset: arg }),
      copy: () => {
        this.draft = clone(this.lights.find((l) => l.light_id === arg).schedule);
        this._show();
      },
      discard: () => {
        this.draft = this.percent = null;
        this._show();
      },
      ask: () => {
        this.ask = arg;
        this.moonPick = null;
      },
      cancel: () => (this.ask = null),
      dismiss: () => (this.error = null),
      refresh: () => this._call("refresh"),
      clock: () => this._call("fix_clock"),
      reapply: () => this._call("reapply_schedule"),
      save: async () => {
        const [levels, percent] = this._dirty();
        const many = this.chosen.length > 1 ? `${this.chosen.length} lights` : this.lead.light_name;
        this.saving = many;
        this._render(true);
        // The lights take a new schedule while they follow the old one, then go on showing.
        await this._release();
        // Above 100% the levels themselves go up, and that is the new 100%.
        const raise = this._raise > 100;
        const extra = percent ? { percent: Math.min(100, this._percent) } : {};
        const ok = await (levels || raise ? this._call("set_schedule", { schedule: this._lifted(this.draft || this.lead.schedule), ...extra }) : this._call("set_master", extra));
        this.saving = null;
        this._show(); // reads the edit, so before it is let go
        if (ok) {
          this.draft = this.percent = null;
          this.saved = `Saved to ${many} at ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
        }
        else this.error = `Not saved on every light. ${this.error.replace(/\.?$/, ".")} Your changes are still here. Press Save to try again.`;
        this._render(true);
      },
      acclimate: () => {
        const get = (n) => +this.shadowRoot.querySelector(`[data-field=${n}]`).value;
        this._call("start_acclimation", { start_percent: get("start"), days: get("days") });
      },
      // The low level can't pass the high one: the other moves along.
      moonmin: () => {
        const { max } = this._moonLevels();
        this.moonPick = { min: +arg, max: Math.max(+arg, max) };
        this.ask = "moon";
      },
      moonmax: () => {
        const { min } = this._moonLevels();
        this.moonPick = { min: Math.min(+arg, min), max: +arg };
        this.ask = "moon";
      },
      moonon: () => {
        const { min, max } = this._moonLevels();
        this._call("set_moon_sync", { enabled: true, min_percent: min, max_percent: max });
      },
      moonoff: () => this._call("set_moon_sync", { enabled: false }),
      stopacc: () => this._call("stop_acclimation"),
      naming: () => {
        this.ask = `name-${arg}`;
        this.nameText = arg === "new" ? "" : arg[0] === "#" ? arg.slice(1) : (this.lead.backups.find((b) => b.time === arg)?.name ?? "");
        this.focusName = true;
      },
      savename: () => this._saveName(arg),
      restore: () => {
        this.ask = null;
        this._call("restore_backup", arg[0] === "@" ? { time: arg.slice(1) } : { name: arg.slice(1) });
      },
    };
    this.ask = el.dataset.do === "ask" ? this.ask : null;
    acts[el.dataset.do]();
    this._render(true);
  }
  _input(e) {
    const t = e.target;
    if (t.dataset.field === "name") this.nameText = t.value;
    if (t.type === "range") {
      this.held = true;
      const out = this.shadowRoot.querySelector(`[data-out="${t.dataset.set}"]`);
      if (out) out.textContent = `${t.value}%`;
      if (t.dataset.set === "percent") {
        this.percent = +t.value;
        this._redrawPlot();
        this._bar();
        this._show();
      }
      if (t.dataset.set === "peak") {
        this._setPeak(+t.value);
        this._redrawPlot();
        this._bar();
        this._show();
      }
    }
  }
  _change(e) {
    const t = e.target;
    const what = t.dataset.set;
    if (what === "compare") return this._compareWith(t.value);
    if (t.type === "range") this.held = false;
    if (what === "percent" || what === "peak") this._render(true);
    else if (what?.startsWith("ch-")) this._call("set_levels", { levels: { [what.slice(3)]: +t.value } });
    else if (t.dataset.cell) {
      const [c, h] = t.dataset.cell.split("-").map(Number);
      this._set(c, h, +t.value);
      t.value = this.draft[c][h];
      t.classList.toggle("ch2", this.draft[c][h] !== this.lead.schedule[c][h]);
      const raised = this._raised(this.draft);
      for (const el of this.shadowRoot.querySelectorAll("[data-raised]")) el.textContent = raised(...el.dataset.raised.split("-"));
      this._bar();
    }
  }
  _set(c, h, v) {
    this.draft ??= clone(this.lead.schedule);
    this.draft[c][h] = Math.max(0, Math.min(100, Math.round(v) || 0));
  }
  /* Shows a backup next to the schedule. Reads only: nothing is sent to a light and the edit stays as it is. */
  async _compareWith(time) {
    const light = this.lead.light_id;
    const now = (this.compare = time ? { light, time } : null);
    if (now) {
      this.error = null;
      try {
        const got = await this._hass.callService("a8_reef", "get_backup", { light_id: light, time }, undefined, false, true);
        now.rows = got.response.schedule;
      } catch (e) {
        if (this.compare === now) {
          this.compare = null;
          this.error = e.message || String(e);
        }
      }
    }
    this._render(true);
  }
  /* The levels of the backup to compare with, while it exists. */
  get _then() {
    const c = this.compare;
    return c?.rows && c.light === this.lead.light_id && this.lead.backups?.some((b) => b.time === c.time) ? c.rows : null;
  }
  _compareBox() {
    const list = (this.lead.backups || []).map((b, i) => {
      const day = new Date(b.time).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
      return [b.time, b.name ? `${b.name}, ${day}` : i ? `${day}, ${b.reason}` : `Original, ${day}`];
    });
    if (!list.length) return "";
    const now = this._then ? this.compare.time : "";
    return `<label><span class="mu sm">Compare with</span><select data-set="compare"><option value="">Nothing</option>${list
      .reverse()
      .map(([time, text]) => `<option value="${esc(time)}" ${time === now ? "selected" : ""}>${esc(text)}</option>`)
      .join("")}</select></label>${now ? `<svg width="34" height="6" aria-hidden="true"><path d="M0 3H34" stroke="#fff" stroke-width="2" stroke-dasharray="9 5" opacity=".8"/></svg><span class="mu sm">is the backup</span>` : ""}`;
  }
  /* The highest point of the selected channel. */
  get _peak() {
    return Math.max(...(this.draft || this.lead.schedule)[this.channel]);
  }
  /* Changes all points of the selected channel in proportion, so that the highest one becomes v. Every step starts
   * from the shape before the first one, so moving back and forth doesn't pile up rounding. */
  _setPeak(v) {
    const c = this.channel;
    const row = (this.draft || this.lead.schedule)[c];
    if (!Math.max(...row)) return;
    if (this.shape?.c !== c || !same(this.shape.now, row)) this.shape = { c, from: [...row], now: row };
    const top = Math.max(...this.shape.from);
    const peak = Math.max(1, Math.min(100, Math.round(v)));
    this.draft ??= clone(this.lead.schedule);
    this.draft[c] = this.shape.from.map((x) => (x ? Math.max(1, Math.round((x * peak) / top)) : 0));
    this.shape.now = [...this.draft[c]];
  }
  _peakBox() {
    const [, n, color] = CH[this.channel];
    const peak = this._peak;
    const saved = Math.max(...this.lead.schedule[this.channel]);
    if (!peak) return `<p class="mu sm">${n} is off all day. Drag a point up to use it.</p>`;
    const off = this.busy ? "disabled" : "";
    return `<div class="over"><span><span class="sw" style="background:${color}"></span>${n} peak</span><b data-out="peak">${peak}%</b><button data-do="peak" data-arg="-1" aria-label="${n} peak down 1%" ${off || (peak <= 1 ? "disabled" : "")}>−</button><input type="range" min="1" max="100" value="${peak}" data-set="peak" aria-label="${n} peak" ${off}><button data-do="peak" data-arg="1" aria-label="${n} peak up 1%" ${off || (peak >= 100 ? "disabled" : "")}>+</button>
      <span class="mu sm" style="flex-basis:100%">Changes every ${n} point in proportion, and no other color.${peak === saved ? "" : ` The saved peak is ${saved}%.`}${this._then ? ` In the backup it is ${Math.max(...this._then[this.channel])}%.` : ""}</span></div>`;
  }
  _bar() {
    const bar = this.shadowRoot.querySelector(".savebar");
    if (bar) patch(bar, this._savebar());
    this._keepDraft();
  }
  /* Unsaved edits outlive the page, for each choice of lights, until the browser tab closes. An edit made on another
   * version of the schedule is dropped, because saving it would undo what changed since. */
  get _drafts() {
    try {
      return JSON.parse(sessionStorage.getItem(DRAFTS_KEY)) || {};
    } catch {
      return {};
    }
  }
  _keepDraft() {
    if (!this._found || !this.lead?.schedule) return;
    const all = this._drafts;
    const key = this.chosen.map((l) => l.light_id).join();
    const [levels, percent] = this._dirty();
    if ((levels || percent) && !this.saving) this.saved = null;
    if (!levels && !percent && !all[key]) return;
    if (levels || percent) all[key] = { draft: this.draft, percent: this.percent, from: this.lead.schedule };
    else delete all[key];
    try {
      sessionStorage.setItem(DRAFTS_KEY, JSON.stringify(all));
    } catch {
      // Private browsing: the edit lasts until the page closes.
    }
  }
  _findDraft() {
    this.draft = this.percent = null;
    this._found = Boolean(this.lead?.schedule);
    if (!this._found) return;
    const kept = this._drafts[this.chosen.map((l) => l.light_id).join()];
    if (kept && same(kept.from, this.lead.schedule)) ({ draft: this.draft, percent: this.percent } = kept);
  }
  /* What the lights get from these rows: dimmed by the overall percent, night blue raised by the moon. */
  _real(rows) {
    return moonlit(this._dimmed(rows), this.lead.moon);
  }
  _dimmed(rows) {
    const full = this._lifted(rows);
    return this._scale < 100 ? scaled(full, this._scale) : full;
  }
  /* How far Overall intensity can go: where the highest level of the day reaches 100%. */
  get _limit() {
    const top = Math.max(...(this.draft || this.lead.schedule).flat());
    return top ? Math.max(100, Math.min(300, Math.floor(10000 / top))) : 100;
  }
  /* The slider as it stands, null while nobody moved it. An edit can lower the limit afterwards. */
  get _percent() {
    return this.percent === null ? null : Math.min(this.percent, this._limit);
  }
  get _raise() {
    return Math.max(100, this._percent ?? 100);
  }
  /* The levels raised above 100%, in proportion. Night hours stay as they are. */
  _lifted(rows) {
    const by = this._raise;
    return by > 100 ? rows.map((row) => row.map((v, h) => (isNight(rows, h) ? v : Math.min(100, Math.round((v * by) / 100))))) : rows;
  }
  /* What is not saved yet: the levels, the overall percent. */
  _dirty() {
    return [
      Boolean(this.draft) && this.chosen.some((l) => !same(this.draft, l.schedule)),
      this.percent !== null && this.chosen.some((l) => l.master !== this._percent),
    ];
  }
  /* The share of the full values that the lights get, with the slider as it stands. */
  get _scale() {
    return (Math.min(100, this._percent ?? this.lead.master) * (this.lead.acclimation?.today ?? 100)) / 100;
  }
  _hideRows(list) {
    this.hiddenRows = list;
    try {
      localStorage.setItem(ROWS_KEY, JSON.stringify(list));
    } catch {
      // Private browsing: the choice lasts until the page closes.
    }
  }

  /* ---- showing an edit on the lights: only while someone edits, at most once a second, never stored ---- */
  _show() {
    if (!this.liveEdit || this.saving || this.page !== "programs" || !this.canLive) return;
    const now = new Date();
    const hour = this.lastHour ?? now.getHours() + now.getMinutes() / 60;
    const rows = this._real(this.draft || this.lead.schedule);
    this._next = Object.fromEntries(CH.map(([k], i) => [k, Math.round(at(rows[i], hour))]));
    this._pump();
  }
  async _pump() {
    if (this._pumping) return;
    this._pumping = true;
    try {
      while (this._next && this.liveEdit) {
        const levels = this._next;
        this._next = null;
        this._showIds = this.chosen.map((l) => l.light_id);
        this._sent = this._hass.callService("a8_reef", "set_levels", { light_id: this._showIds, levels, minutes: 10 }, undefined, false);
        await this._sent;
        this._shownAt = Date.now();
        await new Promise((done) => setTimeout(done, 1000));
      }
    } catch (e) {
      this.error = e.message || String(e);
      this._endShow();
      this._render();
    }
    this._pumping = false;
  }
  async _endShow() {
    this.liveEdit = false;
    this.lastHour = null;
    await this._release();
  }
  /* Puts the lights back on their schedule. */
  async _release() {
    this._next = null;
    const ids = this._showIds;
    if (!ids) return;
    this._showIds = null;
    await Promise.resolve(this._sent).catch(() => {});
    await this._hass.callService("a8_reef", "resume_schedule", { light_id: ids }, undefined, false).catch(() => {});
  }

  /* ---- history ---- */
  _openHistory(kind, light) {
    this.hist = { kind, light, hours: 24, at: null };
    this._drawHistory();
    this._sheet.showModal();
    this._loadHistory(24);
  }
  /* The light's own temperature or online entity, found through its device. */
  _entityOf(l, kind) {
    if (kind === "peak") return l.entity;
    const known = this._hass.entities || {};
    const device = known[l.entity]?.device_id;
    const [domain, what] = kind === "temp" ? ["sensor.", "temperature"] : ["binary_sensor.", "connectivity"];
    return Object.keys(known).find((id) => known[id].device_id === device && id.startsWith(domain) && this._hass.states[id]?.attributes.device_class === what);
  }
  async _loadHistory(hours) {
    const q = this.hist;
    Object.assign(q, { hours, data: null, failed: null, at: null });
    this._drawHistory();
    const end = Date.now();
    const start = end - hours * 36e5;
    const lights = q.kind === "watts" ? [] : q.light ? this.lights.filter((l) => l.light_id === q.light) : this.chosen;
    const list = lights
      .map((l) => ({ name: l.light_name, color: LINES[this.lights.indexOf(l) % LINES.length], id: this._entityOf(l, q.kind) }))
      .filter((s) => s.id);
    if (q.kind === "watts") list.push(...this._meters.map((m) => ({ name: "All lights", color: LINES[0], id: m.id, factor: m.factor })));
    try {
      const got = list.length
        ? await this._hass.callWS({
            type: "history/history_during_period",
            start_time: new Date(start).toISOString(),
            end_time: new Date(end).toISOString(),
            entity_ids: list.map((s) => s.id),
            minimal_response: true,
            no_attributes: true,
            significant_changes_only: false,
          })
        : {};
      if (this.hist !== q || q.hours !== hours) return;
      const count = 240;
      for (const s of list) {
        const raw = (got[s.id] || []).map((x) => [Math.max(start, (x.lu ?? x.lc) * 1000), q.kind === "online" ? { on: 1, off: 0 }[x.s] ?? null : Number.isFinite(parseFloat(x.s)) ? parseFloat(x.s) * (s.factor ?? 1) : null]);
        s.raw = raw;
        // The database only has changes, so between two of them the first still holds.
        let i = -1;
        s.values = Array.from({ length: count + 1 }, (_, n) => {
          const t = start + ((end - start) * n) / count;
          while (i + 1 < raw.length && raw[i + 1][0] <= t) i++;
          return i < 0 ? null : raw[i][1];
        });
      }
      if (q.kind === "watts" && list.length > 1) list.splice(0, list.length, total(list));
      q.data = { start, end, count, list };
    } catch (e) {
      if (this.hist !== q || q.hours !== hours) return;
      q.failed = e.message || String(e);
    }
    this._drawHistory();
  }
  _drawHistory() {
    const q = this.hist;
    if (!q) return;
    const unit = q.kind === "peak" ? "%" : q.kind === "watts" ? "W" : (this._hass.config?.unit_system?.temperature ?? "°C");
    const name = q.light ? `, ${this.lights.find((l) => l.light_id === q.light)?.light_name}` : "";
    const list = q.data?.list.filter((s) => s.raw.length) || [];
    let body;
    if (q.failed) body = `<p>Home Assistant could not read the history: ${esc(q.failed)}</p>`;
    else if (!q.data) body = `<p class="mu">Reading the history…</p>`;
    else if (!list.length) body = `<p>No history for this time yet.</p>`;
    else body = q.kind === "online" ? this._onlineChart(q, list) : this._lineChart(q, list, unit);
    patch(
      this._sheet,
      `<div class="row between"><h2>${HISTORY[q.kind]}${esc(name)}</h2><button class="quiet" data-do="close">Close</button></div>
      <div class="row" style="margin:12px 0;gap:8px">${RANGES.map(([h, n]) => `<button data-do="range" data-arg="${h}" class="${q.hours === h ? "on" : ""}">${n}</button>`).join("")}</div>${body}`,
    );
  }
  /* The time axis that both charts share. */
  _timeAxis(q, W, left, right, y, top) {
    const { start, end } = q.data;
    const X = (t) => left + ((t - start) / (end - start)) * (W - left - right);
    const step = q.hours === 24 ? (W < 500 ? 6 : 3) : 24;
    const t = new Date(start);
    t.setMinutes(0, 0, 0);
    let ticks = "";
    for (t.setHours(t.getHours() + 1); t < end; t.setHours(t.getHours() + 1)) {
      if (t.getHours() % step) continue;
      const x = X(+t);
      const label = q.hours === 24 ? hh(t.getHours()) : t.toLocaleDateString([], q.hours > 72 && W < 500 ? { day: "numeric" } : { weekday: "short", day: "numeric" });
      ticks += `<path d="M${x.toFixed(1)} ${top}V${y}" stroke="#232b55"/>` + (x > left + 14 && x < W - 18 ? `<text x="${x.toFixed(1)}" y="${y + 18}" text-anchor="middle">${label}</text>` : "");
    }
    return [X, ticks];
  }
  _when(q, t) {
    return new Date(t).toLocaleString([], q.hours === 24 ? { hour: "numeric", minute: "2-digit" } : { weekday: "short", hour: "numeric", minute: "2-digit" });
  }
  get _sheetWidth() {
    return Math.min(726, window.innerWidth - 54);
  }
  _lineChart(q, list, unit) {
    const { start, end, count } = q.data;
    const W = this._sheetWidth;
    const H = 250;
    const all = list.flatMap((s) => s.raw.map((r) => r[1])).filter((v) => v !== null);
    const low = q.kind === "peak" || q.kind === "watts" ? 0 : Math.floor((Math.min(...all) - 4) / 10) * 10;
    const high = q.kind === "peak" ? 100 : Math.ceil((Math.max(...all) + 4) / 10) * 10;
    const gap = q.kind === "peak" ? 25 : Math.max(10, Math.ceil((high - low) / 50) * 10);
    const Y = (v) => 212 - ((v - low) / (high - low)) * 200;
    const [X, ticks] = this._timeAxis(q, W, 38, 8, 212, 12);
    const T = (n) => start + ((end - start) * n) / count;
    let grid = "";
    for (let v = low; v <= high; v += gap) grid += `<path d="M38 ${Y(v)}H${W - 8}" stroke="#2a3262"/><text x="32" y="${Y(v) + 4}" text-anchor="end">${v}</text>`;
    const path = (s) => {
      let pen = "M";
      return s.values
        .map((v, n) => {
          if (v === null) return (pen = "M"), "";
          const at = `${pen}${X(T(n)).toFixed(1)} ${Y(v).toFixed(1)}`;
          pen = "L";
          return at;
        })
        .join("");
    };
    const n = q.at;
    const said = (v) => (v === null || v === undefined ? "—" : `${Math.round(v)}${unit === "%" ? "%" : ` ${unit}`}`);
    return `<svg class="plot" style="touch-action:pan-y" data-hist data-left="38" data-right="8" data-w="${W}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${HISTORY[q.kind]}, the table below has the values">${ticks}${grid}
      ${list.map((s) => `<path d="${path(s)}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round"/>`).join("")}
      ${n === null ? "" : `<path d="M${X(T(n)).toFixed(1)} 12V212" stroke="#e8ecfa"/>${list.filter((s) => s.values[n] !== null).map((s) => `<circle cx="${X(T(n)).toFixed(1)}" cy="${Y(s.values[n]).toFixed(1)}" r="4.5" fill="${s.color}" stroke="#141a35" stroke-width="2"/>`).join("")}`}</svg>
      <table><tr><th></th><th>${n === null ? "Now" : this._when(q, T(n))}</th><th>Lowest</th><th>Highest</th></tr>${list
        .map((s) => {
          const seen = s.raw.map((r) => r[1]).filter((v) => v !== null);
          return `<tr><th><span class="sw" style="background:${s.color}"></span>${esc(s.name)}</th><td>${said(s.values[n ?? count])}</td><td>${said(seen.length ? Math.min(...seen) : null)}</td><td>${said(seen.length ? Math.max(...seen) : null)}</td></tr>`;
        })
        .join("")}</table><p class="mu sm" style="margin:8px 0 0">Move over the graph, or touch it, to read a moment.</p>`;
  }
  /* One strip per light: green while it answered, red while it didn't. */
  _onlineChart(q, list) {
    const { start, end } = q.data;
    const W = this._sheetWidth;
    const y = list.length * 46;
    const [X, ticks] = this._timeAxis(q, W, 4, 4, y + 4, 0);
    const spans = (s) => s.raw.map(([t, v], i) => [t, s.raw[i + 1]?.[0] ?? end, v]);
    const length = (ms) => {
      const m = Math.round(ms / 60000);
      return m < 1 ? "under 1 min" : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
    };
    const rows = list.map((s) => {
      const off = spans(s).filter((p) => p[2] === 0);
      const known = spans(s).filter((p) => p[2] !== null).reduce((sum, p) => sum + p[1] - p[0], 0);
      const lost = off.reduce((sum, p) => sum + p[1] - p[0], 0);
      return { s, off, lost, share: known ? (100 * (known - lost)) / known : null };
    });
    return `<svg class="plot" style="touch-action:pan-y" viewBox="0 0 ${W} ${y + 28}" role="img" aria-label="When each light answered, the table below has the values">${ticks}${rows
      .map(({ s }, i) => `<text x="4" y="${i * 46 + 13}" style="fill:var(--tx)">${esc(s.name)}</text>${spans(s)
        .filter((p) => p[2] !== null)
        .sort((a, b) => b[2] - a[2])
        .map((p) => `<rect x="${X(p[0]).toFixed(1)}" y="${i * 46 + 20}" width="${Math.max(p[2] ? 0.5 : 2, X(p[1]) - X(p[0])).toFixed(1)}" height="18" fill="${p[2] ? "#1f8f5a" : "#ff6d62"}"/>`)
        .join("")}`)
      .join("")}</svg>
      <table><tr><th></th><th>Online</th><th>Times offline</th><th>Total offline</th><th>Last time</th></tr>${rows
        .map(({ s, off, lost, share }) => `<tr><th>${esc(s.name)}</th><td>${share === null ? "—" : `${share > 99.9 && lost ? "99.9" : +share.toFixed(1)}%`}</td><td>${off.length}</td><td>${off.length ? length(lost) : "none"}</td><td>${off.length ? this._when({ hours: 72 }, off.at(-1)[0]) : "none"}</td></tr>`)
        .join("")}</table><p class="mu sm" style="margin:8px 0 0">Red means the light didn't answer Home Assistant. It keeps running its own schedule then.</p>`;
  }
  async _saveName(arg) {
    const name = this.nameText.trim();
    if (this.busy || ((arg === "new" || arg[0] === "#") && !name)) return;
    this.ask = `name-${arg}`;
    const ok = await (arg === "new"
      ? this._call("save_backup", { name })
      : arg[0] === "#"
        ? this._renameAll(arg.slice(1), name)
        : this._call("name_backup", { time: arg, name }));
    if (ok && this.ask === `name-${arg}`) this.ask = null;
    this._render(true);
  }
  /* A backup of the group is one backup per light, each with its own time. All get the new name, or none does. */
  async _renameAll(old, name) {
    const named = (l, n) => l.backups.find((b) => b.name?.toLowerCase() === n.toLowerCase());
    const jobs = this.chosen.map((l) => [l, named(l, old)]);
    const taken = jobs.filter(([l, b]) => ![undefined, b].includes(named(l, name)));
    if (taken.length || jobs.some(([, b]) => !b)) {
      this.error = taken.length ? `${taken.map(([l]) => l.light_name).join(", ")} already has a backup named ${name}.` : "That backup is no longer on all of these lights.";
      return false;
    }
    for (const [l, b] of jobs) if (!(await this._call("name_backup", { light_id: [l.light_id], time: b.time, name }))) return false;
    return true;
  }
  _down(e) {
    // Leaving a field redraws the page. Wait for the click, or the button would vanish under the finger.
    if (e.target.closest("button")) {
      this.held = true;
      const done = () => {
        this.held = false;
        setTimeout(() => this._render(), 0);
      };
      window.addEventListener("pointerup", done, { once: true });
      window.addEventListener("pointercancel", done, { once: true });
      return;
    }
    const svg = e.target.closest("svg[data-edit]");
    if (!svg) return;
    this.dragging = this.held = true;
    this._move(e);
  }
  _move(e) {
    const chart = e.target.closest?.("svg[data-hist]");
    if (chart && this.hist?.data) {
      const box = chart.getBoundingClientRect();
      const { left, right, w } = chart.dataset;
      const part = (((e.clientX - box.left) / box.width) * w - left) / (w - left - right);
      this.hist.at = Math.max(0, Math.min(this.hist.data.count, Math.round(part * this.hist.data.count)));
      this._drawHistory();
      return;
    }
    const svg = this.dragging ? this.shadowRoot.querySelector("svg[data-edit]") : e.target.closest?.("svg[data-edit]");
    if (!svg) return;
    const box = svg.getBoundingClientRect();
    const g = this._geo;
    const x = ((e.clientX - box.left) / box.width) * g.W;
    const y = ((e.clientY - box.top) / box.height) * 340;
    const h = Math.max(0, Math.min(23, Math.round((x - g.left) / g.step)));
    if (!this.dragging && h === this.hour) return;
    this.hour = h;
    if (this.dragging) {
      this.lastHour = h;
      this._set(this.channel, h, ((300 - y) / 285) * 100);
      patch(this.shadowRoot.querySelector(".peak"), this._peakBox());
      this._bar();
      this._show();
    }
    this._redrawPlot();
  }
  _redrawPlot() {
    const place = this.shadowRoot.querySelector(".draw");
    if (place) patch(place, this._draw());
  }
  _room() {
    return Math.round(this.shadowRoot.querySelector(".app").clientWidth);
  }
  /* The graph is drawn at the size it is shown, so its text stays readable on a phone. */
  get _geo() {
    const W = Math.max(300, Math.min(1214, (this._room() || 960) - 60));
    return { W, left: 34, step: (W - 34 - 14) / 23 };
  }

  /* ---- rendering ---- */
  _render(force) {
    if (!this.lights) return;
    const active = this.shadowRoot.activeElement;
    const previewing = this._live?.isConnected && this._live.hover !== null;
    this._width = this._room();
    if (!force && (this.held || previewing || (active && active.matches("input")))) return;
    if (!this._found) this._findDraft();
    else this._keepDraft();
    // The 10 minutes are over: the lights are back on their schedule, so the button says so.
    if (this.liveEdit && this._showIds && !this._next && Date.now() - this._shownAt > 605000 && this.chosen.every((l) => l.mode !== "manual")) {
      this.liveEdit = false;
      this._showIds = this.lastHour = null;
    }
    const main = this.shadowRoot.querySelector("main");
    const top = this.shadowRoot.querySelector(".top");
    if (!this.lights.length) {
      patch(top, this._brand());
      patch(this.shadowRoot.querySelector("nav"), "");
      patch(main, `<div class="note">No lights yet. Add one under Settings, Devices & services, Add integration, A8 Reef Light.</div>`);
      return;
    }
    const focus = active?.dataset?.do ? `[data-do="${active.dataset.do}"]${active.dataset.arg ? `[data-arg="${window.CSS.escape(active.dataset.arg)}"]` : ""}` : null;
    const page = PAGES.find((p) => p[0] === this.page);
    patch(
      this.shadowRoot.querySelector("nav"),
      PAGES.map(([id, name, icon]) => `<button data-do="page" data-arg="${id}" class="${id === this.page ? "on" : ""}"><ha-icon icon="${icon}"></ha-icon>${name}</button>`).join(""),
    );
    const tabs =
      this.lights.length > 1
        ? `<div class="tabs"><button data-do="pick" data-arg="all" class="${this.lights.some((l) => l.light_id === this.pick) ? "" : "on"}">${this.group.length < this.lights.length ? "Tank lights" : "All lights"} (${this.group.length})</button>${this.lights
            .map((l) => `<button data-do="pick" data-arg="${esc(l.light_id)}" class="${this.pick === l.light_id ? "on" : ""}"><span class="dot ${l.online ? "" : "off"}"></span>${esc(l.light_name)}${l.spare && !/spare/i.test(l.light_name) ? ` <span class="sm">spare</span>` : ""}</button>`)
            .join("")}</div>`
        : "";
    patch(top, this._brand() + this._strip());
    const wrong = this.chosen.filter((l) => l.online && Math.abs(l.clock_error ?? 0) > 2);
    const lost = this.chosen.filter((l) => l.online && l.was_reset);
    const down = this.chosen.filter((l) => !l.online);
    const own = this.chosen.filter(ownManual);
    const late = this.chosen.filter((l) => l.online && l.missed);
    const seen = (list) => esc(list.map((l) => `${l.light_name}${l.last_answer ? ` (last answered ${this._ago(l)})` : ""}`).join(", "));
    const html =
      `<div data-key="${this.page}">${tabs}<p class="mu sm lede">${page[3]}</p><div>` +
      (this.error ? `<div class="note err row between"><span>${esc(this.error)}</span><button class="quiet" data-do="dismiss">Dismiss</button></div>` : "") +
      (!["programs", "points"].includes(this.page) && this._dirty().some(Boolean) ? `<div class="note row between"><span>You have changes that are not saved to the lights yet.</span><button data-do="page" data-arg="programs">Show them</button></div>` : "") +
      (down.length ? `<div class="note">Not answering Home Assistant: ${seen(down)}. The light keeps running its own schedule, and Home Assistant keeps looking for it. The phone app can still show it online, because it goes through the maker's cloud.</div>` : "") +
      (late.length ? `<p class="mu sm lede">Slow to answer: ${seen(late)}. Asking again.</p>` : "") +
      (lost.length ? `<div class="note row between"><span>${esc(lost.map((l) => l.light_name).join(", "))} went back to the factory schedule. Yours is saved here.</span><button data-do="reapply" ${this.busy ? "disabled" : ""}>Put my schedule back</button></div>` : "") +
      (own.length ? `<div class="note">${esc(own.map((l) => l.light_name).join(", "))} reports its own manual mode, so it holds fixed levels and doesn't follow the schedule. If you didn't choose that in the phone app, unplug the light and plug it back in.</div>` : "") +
      (wrong.length ? `<div class="note row between"><span>Clock wrong on ${esc(wrong.map((l) => `${l.light_name} (shows ${l.clock})`).join(", "))}, so the schedule runs at the wrong hours.</span><button data-do="clock" ${this.busy ? "disabled" : ""}>Fix clock</button></div>` : "") +
      `</div>${this.lead?.schedule ? this[`_${this.page}`]() : `<div class="note">Waiting for the first reply from ${esc(this.names)}.</div>`}</div>`;
    patch(main, html, force);
    this._liveScene(main.querySelector(".live"));
    if (focus && !this.shadowRoot.activeElement) this.shadowRoot.querySelector(focus)?.focus({ preventScroll: true });
    const pick = main.querySelector("[data-set=compare]");
    if (pick) pick.value = this._then ? this.compare.time : "";
    if (this.focusName) {
      this.focusName = false;
      const field = main.querySelector("[data-field=name]");
      field?.focus();
      field?.select();
    }
  }

  /* ---- top strip ---- */
  _brand() {
    const back = this.config.show_back && this.config.back_path;
    return `${back ? `<button data-do="back"><ha-icon icon="mdi:arrow-left"></ha-icon> ${esc(this.config.back_label || "Back")}</button>` : ""}<h1>${esc(this.config.title || "Reef Lights")}</h1>`;
  }
  _tempKind(celsius) {
    return celsius >= HOT ? "bad" : celsius >= WARM ? "warn" : "ok";
  }
  /* The most serious thing to know about the chosen lights. */
  _health() {
    const of = (test) => this.chosen.filter(test);
    const who = (list) => list.map((l) => l.light_name).join(", ");
    const lost = of((l) => l.online && l.was_reset);
    const hot = of((l) => l.online && l.temperature >= WARM);
    const down = of((l) => !l.online);
    const wrong = of((l) => l.online && Math.abs(l.clock_error ?? 0) > 2);
    const own = of(ownManual);
    if (lost.length) return ["bad", `Factory schedule on ${who(lost)}`];
    if (own.length) return ["bad", `Not following its schedule: ${who(own)}`];
    if (hot.length) return [hot.some((l) => l.temperature >= HOT) ? "bad" : "warn", `Running hot: ${who(hot)}`];
    if (down.length) return ["warn", `Not answering: ${who(down)}`];
    if (wrong.length) return ["warn", `Clock wrong on ${who(wrong)}`];
    const l = this.lead;
    const name = MODE_NAMES[l.mode] || l.mode;
    return ["ok", l.mode === "schedule" ? "On schedule" : `${name}${l.until ? ` until ${time(new Date(l.until))}` : ""}`];
  }
  /* The outlets that measure the lights, each once, with the watts now (null while unknown). */
  _readMeters() {
    return [...new Set(this.lights.map((l) => l.power_sensor).filter(Boolean))].map((id) => {
      const s = this._hass.states[id];
      const factor = { kW: 1000, mW: 0.001 }[s?.attributes.unit_of_measurement] ?? 1;
      const watts = parseFloat(s?.state) * factor;
      return { id, factor, watts: Number.isFinite(watts) ? watts : null };
    });
  }
  /* One total for all lights, whichever are chosen: lights that share an outlet can't be told apart. */
  _watts(past) {
    const all = this._meters;
    if (!all?.length) return "";
    const known = all.every((m) => m.watts !== null);
    const without = this.group.filter((l) => !l.power_sensor).length;
    const label = !known ? "No outlet reading" : without ? `${this.group.length - without} of ${this.group.length} lights` : "All lights now";
    return `<button class="kpi watts" data-key="watts" data-k="${known ? "ok" : "warn"}" ${past} title="Show history"><b>${known ? `${Math.round(all.reduce((s, m) => s + m.watts, 0))} W` : "—"}</b><span>${label}</span></button>`;
  }
  get average() {
    return dailyPeak(this.chosen);
  }
  _strip() {
    const [kind, text] = this._health();
    const up = this.chosen.filter((l) => l.online).length;
    const temps = this.chosen.filter((l) => l.online && l.temperature).map((l) => l.temperature);
    const max = temps.length ? Math.max(...temps) : null;
    const clock = this.chosen.some((l) => l.online && Math.abs(l.clock_error ?? 0) > 2);
    const kpi = (k, value, label, act, title) => `<button class="kpi" data-k="${k}" ${act} title="${title}"><b>${value}</b><span>${label}</span></button>`;
    const past = (kind) => `data-do="history" data-arg="${kind}"`;
    return `<div class="banner" role="status"><span class="dot" data-k="${kind}"></span><div>${esc(text)}<small>${esc(this.names)}</small></div></div>
      <div class="kpis">${this._watts(past("watts"))}${kpi(this.average === null ? "warn" : "ok", this.average === null ? "—" : `${this.average}%`, "Of daily peak", past("peak"), "Show history")}
      ${kpi(up === this.chosen.length ? "ok" : "warn", `${up} of ${this.chosen.length}`, "Online", past("online"), "Show history")}
      ${kpi(max === null ? "warn" : this._tempKind(max), max === null ? "—" : this._temp(max), this.chosen.length > 1 ? "Warmest" : "Light temp", past("temp"), "Show history")}
      ${kpi(clock ? "warn" : "ok", time(new Date()), clock ? "Light clock off" : "Clocks right", `data-do="page" data-arg="device"`, "Show the status page")}</div>`;
  }
  _ring(percent, value, label, color, act) {
    const c = 2 * Math.PI * 30;
    return `<button class="ring" ${act} title="Show history"><div><svg viewBox="0 0 76 76" aria-hidden="true"><circle cx="38" cy="38" r="30" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="6"/>
      ${percent > 0 ? `<circle cx="38" cy="38" r="30" fill="none" stroke="${color}" stroke-width="6" stroke-linecap="round" stroke-dasharray="${(Math.min(100, percent) / 100) * c} ${c}" style="filter:drop-shadow(0 0 4px ${color})"/>` : ""}</svg><b>${value}</b></div><span class="cap">${esc(label)}</span></button>`;
  }
  _rings() {
    const avg = this.average;
    return `<div class="rings">${this._ring(avg ?? 0, avg === null ? "—" : `${avg}%`, "Of daily peak", "#4cc9f0", `data-do="history" data-arg="peak"`)}${this.chosen
      .map((l) => {
        const t = l.online && l.temperature ? l.temperature : null;
        const color = { ok: "#3fdc86", warn: "#f5a524", bad: "#ff6d62" }[this._tempKind(t)];
        return this._ring(t === null ? 0 : ((t - 15) / 65) * 100, t === null ? "—" : this._temp(t).replace(" ", ""), `${l.light_name}`, color, `data-do="history" data-arg="temp" data-light="${esc(l.light_id)}"`);
      })
      .join("")}</div>`;
  }

  get canLive() {
    return !this.busy && this.chosen.every((l) => l.live_enabled);
  }
  _liveNote() {
    const off = this.chosen.filter((l) => !l.live_enabled);
    return off.length
      ? `<div class="note">Manual levels and effects are off for ${esc(off.map((l) => l.light_name).join(", "))} until they have been tested on the spare light. Turn them on in the integration's options.</div>`
      : "";
  }
  _presetButtons() {
    return `<div class="pre">${SHOWN.map(([id, name, icon, about]) => {
      const on = this.lead.mode === id;
      return this.ask === `preset-${id}`
        ? `<div class="sure" data-key="sure-${id}">${this._sure(id, name, about)}</div>`
        : `<button data-do="preset" data-arg="${id}" title="${on ? "Running. Press to go back to the schedule." : about}" class="${on ? "on" : ""}" ${(on ? !this.busy : this.canLive) ? "" : "disabled"}><ha-icon icon="${icon}"></ha-icon> ${name}</button>`;
    }).join("")}</div>${SHOWN.some((p) => p[0] === this.lead.mode) ? `<p class="sm" style="margin:12px 0 0">Press ${esc(MODE_NAMES[this.lead.mode])} again to go back to the schedule.</p>` : ""}${HIDDEN_NOTE}`;
  }
  _sure(id, name, about) {
    return `<span><b>Start ${name}${this.chosen.length > 1 ? ` on ${this.chosen.length} lights` : ""}?</b><br><span class="mu sm">${about}</span></span>
      <span class="row"><button class="on" data-do="start" data-arg="${id}" ${this.canLive ? "" : "disabled"}>Start</button><button class="quiet" data-do="cancel">Cancel</button></span>`;
  }
  /* The reef page's scene, for the chosen lights. One element is kept, so redrawing the page doesn't reset it. */
  _liveScene(place) {
    if (!place) return;
    const lights = this.chosen.map((l) => l.light_id);
    this._live ??= document.createElement("a8-reef-scene-card");
    this._live.setConfig({ embedded: true, lights });
    if (this._live.parentNode !== place) place.append(this._live);
    this._live.hass = this._hass;
  }

  _overview() {
    const l = this.lead;
    const m = moon(Date.now());
    const until = l.until ? ` until ${time(new Date(l.until))}` : "";
    const x = 34 * Math.cos(2 * Math.PI * m.age);
    const waxing = m.age < 0.5;
    const scale = Math.round((l.master * (l.acclimation?.today ?? 100)) / 100);
    const mixed = this.chosen.some((c) => c.stored_schedule && l.stored_schedule && !same(c.stored_schedule, l.stored_schedule));
    const off = this.busy ? "disabled" : "";
    return `<div class="grid"><section class="card hero">
      <div class="now"><div><div class="cap">Lighting now</div><h2>${MODE_NAMES[l.mode] || esc(l.mode)}</h2><span class="mu">${esc(until.trim() || (scale < 100 ? `at ${scale}% intensity` : "at full intensity"))}${mixed ? `, showing ${esc(l.light_name)} because the lights differ` : ""}</span></div>
        <div class="row" style="gap:8px">${
          l.mode === "schedule"
            ? `<button data-do="manual" title="Holds the present levels for up to 4 hours" ${this.canLive ? "" : "disabled"}><ha-icon icon="mdi:pause"></ha-icon> Hold levels</button>`
            : `<button data-do="resume" class="on" ${off}><ha-icon icon="mdi:calendar-blank"></ha-icon> Back to schedule</button>`
        }<button data-do="page" data-arg="programs"><ha-icon icon="mdi:tune-variant"></ha-icon> Set intensity</button></div></div>
      <div class="live" data-keep></div>
      ${this._rings()}</section>
      <div class="col"><section class="card"><div class="cap">The moon</div><div class="row" style="margin-top:10px;flex-wrap:nowrap">
        <svg width="76" height="76" viewBox="0 0 76 76" style="flex:none" aria-hidden="true"><circle cx="38" cy="38" r="34" fill="#0a141c"/>
          <path fill="#e9e6d6" d="M38 4A34 34 0 0 ${waxing ? 1 : 0} 38 72A${Math.abs(x)} 34 0 0 ${waxing === x > 0 ? 0 : 1} 38 4Z"/></svg>
        <div><b>${m.name}</b><br><span class="mu sm">${m.lit}% illuminated · full moon in ${m.full} d · new moon in ${m.fresh} d</span></div></div><div>${this._moonSync()}</div></section>
      <section class="card"><div class="cap">Quick presets</div>${this._presetButtons()}</section></div></div>${this._liveNote()}`;
  }

  /* The levels picked in the moon box, else the ones in use. `own` is the night blue of the schedule: the moon only
   * raises it, so lower levels are not offered. */
  _moonLevels() {
    const rows = this._dimmed(this.lead.schedule);
    const night = rows.flatMap((row, c) => (isBlue(c) ? row.filter((v, h) => v && isNight(rows, h)) : []));
    const own = night.length ? Math.min(...night) : 1;
    const on = this.lead.moon;
    const min = Math.max(own, this.moonPick?.min ?? on?.min ?? own);
    return { own, min, max: Math.max(min, this.moonPick?.max ?? on?.max ?? 3) };
  }
  /* Night blue that follows the moon. The saved schedule itself stays as it is. */
  _moonSync() {
    const on = this.lead.moon;
    const off = this.busy ? "disabled" : "";
    const many = this.chosen.length > 1;
    if (this.ask !== "moon") {
      const differs = this.chosen.some((l) => l.moon?.max !== on?.max || l.moon?.min !== on?.min);
      const text = differs
        ? "Moon sync differs between these lights."
        : !on
          ? "Moon sync is off. The night blue stays the same every night."
          : on.level === null
            ? "Moon sync is on, but no hour of this schedule has only dim blue."
            : `Moon sync is on. Night blue is now ${on.level}%. It goes from ${this._moonLevels().min}% at new moon to ${this._moonLevels().max}% at full moon.`;
      return `<div class="row between" style="margin-top:12px;flex-wrap:nowrap"><span class="sm">${text}</span><button data-do="ask" data-arg="moon" ${off}>${on ? "Change" : "Turn on"}</button></div>`;
    }
    const { own, min, max } = this._moonLevels();
    const choose = (text, act, levels, now) =>
      `<span style="display:grid;width:100%;max-width:400px;grid-template-columns:84px repeat(5,minmax(0,1fr));gap:6px;align-items:center"><span class="sm">${text}</span>${levels.filter((n) => n >= own).map((n) => `<button data-do="${act}" data-arg="${n}" class="${n === now ? "on" : ""}" aria-pressed="${n === now}" aria-label="${n}% ${text.toLowerCase()}" style="padding:8px 0;justify-content:center;grid-column:${n + 1}">${n}%</button>`).join("")}</span>`;
    return `<div class="sure" style="margin-top:12px"><span class="sm">The blue in your night hours follows the real moon. Pick the lowest and the highest level. Your saved schedule stays as it is.</span>
      ${choose("At new moon", "moonmin", [1, 2, 3, 4, 5], min)}
      ${choose("At full moon", "moonmax", [2, 3, 4, 5], max)}
      <span class="row"><button class="on" data-do="moonon" ${off}>${on ? "Save" : "Turn on"}${many ? ` for ${this.chosen.length} lights` : ""}</button>${on ? `<button data-do="moonoff" ${off}>Turn off</button>` : ""}<button class="quiet" data-do="cancel">Cancel</button></span></div>`;
  }

  _channels() {
    const l = this.lead;
    return `${this._liveNote()}<div class="note row between"><span><b>These changes are temporary.</b> They last up to 4 hours, then the schedule comes back. To change the schedule itself, use Light programs or All points.</span><button data-do="page" data-arg="programs">Edit the schedule</button></div>
    <section class="card"><div class="chs" style="grid-template-columns:repeat(auto-fill,minmax(280px,1fr))">${CH.map(
      ([k, n, c]) => `<div class="ch"><div class="row between"><span><span class="sw" style="background:${c}"></span>${n}</span><span class="v" data-out="ch-${k}">${l.levels?.[k] ?? 0}%</span></div>
      <input type="range" min="0" max="100" value="${l.levels?.[k] ?? 0}" data-set="ch-${k}" aria-label="${n}" style="accent-color:${c}" ${this.canLive ? "" : "disabled"}></div>`,
    ).join("")}</div><p></p>
    <button data-do="resume" ${this.busy || l.mode === "schedule" ? "disabled" : ""}>Back to schedule</button></section>`;
  }

  _plot(s) {
    const { W, left, step } = this._geo;
    const X = (h) => left + h * step;
    const Y = (v) => 300 - v * 2.85;
    const dimmed = this._scale < 100 || this._raise > 100;
    const real = this._real(s);
    const line = (c, from = real) => from[c].map((v, h) => `${h ? "L" : "M"}${X(h).toFixed(1)} ${Y(v).toFixed(1)}`).join("");
    const now = new Date();
    const nx = X(Math.min(23, now.getHours() + now.getMinutes() / 60));
    const order = CH.map((_, i) => i).filter((i) => i !== this.channel);
    return `<svg class="plot" viewBox="0 0 ${W} 340" data-edit role="img" aria-label="Hourly levels. The All points page has the same values as text fields.">
      ${[0, 25, 50, 75, 100].map((v) => `<path d="M${left} ${Y(v)}H${W - 14}" stroke="#2a3262"/><text x="${left - 6}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`).join("")}
      ${(W < 560 ? [0, 6, 12, 18, 23] : [0, 3, 6, 9, 12, 15, 18, 21, 23]).map((h) => `<text x="${h === 23 ? W : X(h)}" y="325" text-anchor="${h === 23 ? "end" : "middle"}">${hh(h)}</text>`).join("")}
      <path d="M${nx} 15V300" stroke="#e8ecfa" stroke-dasharray="4 5" opacity=".5"/>
      ${order.map((i) => `<path d="${line(i)}" fill="none" stroke="${CH[i][2]}" stroke-width="2" opacity=".35"/>`).join("")}
      ${!dimmed ? "" : `<path d="${line(this.channel, s)}" fill="none" stroke="${CH[this.channel][2]}" stroke-width="2" stroke-dasharray="3 5"/>`}
      ${this._then ? `<path data-then d="${line(this.channel, this._then)}" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="9 5" opacity=".8"/>` : ""}
      <path d="${line(this.channel)}" fill="none" stroke="${CH[this.channel][2]}" stroke-width="3"/>
      ${s[this.channel].map((v, h) => `<circle cx="${X(h)}" cy="${Y(v)}" r="${h === this.hour ? 8 : W < 560 ? 4.5 : 6}" fill="${h === this.hour ? CH[this.channel][2] : "#0a0e20"}" stroke="${CH[this.channel][2]}" stroke-width="3"/>`).join("")}
      ${this._bubble(s, real, X, Y, W)}</svg>`;
  }
  /* The hour under the pointer: a line, a dot on every channel, and the selected channel's number. */
  _bubble(s, real, X, Y, W) {
    const h = this.hour;
    if (h === null) return "";
    const v = s[this.channel][h];
    const text = real[this.channel][h] === v ? `${v}%` : `${v}% → ${real[this.channel][h]}%`;
    const wide = text.length * 9 + 18;
    const x = Math.max(36, Math.min(W - wide - 4, X(h) - wide / 2));
    const y = Y(v) > 60 ? Y(v) - 46 : Y(v) + 16;
    return `<path d="M${X(h)} 15V300" stroke="#e8ecfa" opacity=".6"/>${CH.map(([, , c], i) => (i === this.channel ? "" : `<circle cx="${X(h)}" cy="${Y(real[i][h])}" r="4" fill="${c}" stroke="#141a35" stroke-width="2"/>`)).join("")}
      <rect x="${x}" y="${y}" width="${wide}" height="30" rx="8" fill="#0a0e20" stroke="${CH[this.channel][2]}"/><text x="${x + wide / 2}" y="${y + 20}" text-anchor="middle" style="fill:#fff;font-size:15px;font-weight:700">${text}</text>`;
  }
  /* Channel buttons with their numbers, and the graph. Redrawn together while the pointer moves. */
  _draw() {
    const s = this.draft || this.lead.schedule;
    const now = new Date();
    const t = this.hour ?? now.getHours() + now.getMinutes() / 60;
    const own = this._dimmed(s);
    const real = this._real(s);
    const say = (i) => {
      const [a, b] = [own, real].map((rows) => Math.round(at(rows[i], t)));
      return a === b ? `${a}%` : `${a} → ${b}%`;
    };
    const was = (i) => {
      if (!this._then) return "";
      const [a, b] = [own, this._then].map((rows) => Math.round(at(rows[i], t)));
      return `<small>${a === b ? "same" : `was ${b}%`}</small>`;
    };
    return `<p class="sm lede" style="margin-bottom:8px"><b>${this.hour === null ? "Now" : hh(this.hour)}</b> <span class="mu">${this.hour === null ? "in this schedule. Move over the graph, or touch it, to read another hour." : "in this schedule"}</span></p>
      <div class="tabs chan">${CH.map(([, n, c], i) => `<button data-do="channel" data-arg="${i}" class="${i === this.channel ? "on" : ""}" aria-pressed="${i === this.channel}"><span><span class="sw" style="background:${c}"></span>${n}</span><b>${say(i)}</b>${was(i)}</button>`).join("")}</div>
      ${this._plot(s)}`;
  }
  _savebar() {
    if (this.saving) return `<b role="status">Saving to ${esc(this.saving)}…</b>`;
    const [levels, percent] = this._dirty();
    if (!levels && !percent)
      return this.saved
        ? `<span role="status"><b class="saved"><ha-icon icon="mdi:check-circle"></ha-icon> ${esc(this.saved)}</b><br><span class="mu sm">The lights read back the new schedule. The one before it is in the backups.</span></span>`
        : `<span class="mu">No unsaved changes.</span>`;
    const off = this.busy ? "disabled" : "";
    return `<span>Not saved yet${percent ? `: ${this._percent}% intensity` : ""}</span><span class="row"><button class="on" data-do="save" ${off}>Save to ${this.chosen.length > 1 ? `${this.chosen.length} lights` : "light"}</button><button class="quiet" data-do="discard" ${off}>Discard</button></span>`;
  }
  _editNotes() {
    const l = this.lead;
    const scale = Math.round((l.master * (l.acclimation?.today ?? 100)) / 100);
    return (
      (this.chosen.some((c) => c.schedule && !same(c.schedule, l.schedule)) ? `<div class="note">These lights have different schedules. This shows ${esc(l.light_name)}, and saving gives all of them the same one.</div>` : "") +
      (scale < 100 ? `<div class="note">These are the full values. The lights run at ${scale}% of them.</div>` : "") +
      (l.moon && !same(this._real(this.draft || l.schedule), this._dimmed(this.draft || l.schedule)) ? `<div class="note" style="border-left-color:var(--g)">Moon sync is raising the night blue. "1 → 2%" means your own level is 1% and the light gives 2%. Your own level stays saved.</div>` : "")
    );
  }
  /* Start from another light's schedule. Nothing is sent until it is saved. */
  _copyFrom() {
    if (this.draft) return "";
    const others = this.lights.filter((l) => l.schedule && !same(l.schedule, this.lead.schedule));
    const first = others.filter((l, i) => others.findIndex((o) => same(o.schedule, l.schedule)) === i);
    return first.length
      ? `<div class="row" style="margin-top:14px"><span class="mu">Start from the schedule of</span>${first
          .map((l) => `<button data-do="copy" data-arg="${esc(l.light_id)}">${esc(l.light_name)}</button>`)
          .join("")}</div>`
      : "";
  }
  _programs() {
    const l = this.lead;
    const percent = this._percent ?? l.master;
    const limit = this._limit;
    const rows = this.draft || l.schedule;
    const top = CH[rows.findIndex((row) => Math.max(...row) === Math.max(...rows.flat()))][1];
    const reach = limit > 100 ? ` Above 100% every color goes up in proportion, until ${top} reaches 100%. Night blue stays, and after you save that is the new 100%.` : ` ${top} is at 100%, so the whole schedule can only go down.`;
    const differs = this.percent === null && this.chosen.some((c) => c.master !== l.master);
    return `<div>${this._editNotes()}</div><section class="card">
      <div class="over"><span>Overall intensity</span><b data-out="percent">${percent}%</b><input type="range" min="5" max="${limit}" value="${percent}" data-set="percent" aria-label="Overall intensity" ${this.busy ? "disabled" : ""}>
        <span class="mu sm" style="flex-basis:100%">${differs ? `The lights differ. This shows ${esc(l.light_name)}.` : `Changes the whole schedule evenly. The graph shows the result, and nothing changes until you save.${reach}`}${l.acclimation ? ` Acclimation takes it down to ${l.acclimation.today}% of that today.` : ""}</span></div>
      <div class="cmp">${this._compareBox()}</div>
      <div class="draw">${this._draw()}</div>
      <div class="peak">${this._peakBox()}</div>
      <p class="mu sm">Or drag single points of the selected channel in the graph.${this._scale < 100 || this._raise > 100 ? " Dotted line: your values now. Solid lines: what the lights will do." : ""}</p>
      <div class="row between savebar">${this._savebar()}</div>
      <div class="row" style="margin-top:14px"><button data-do="showing" class="${this.liveEdit ? "on" : ""}" aria-pressed="${Boolean(this.liveEdit)}" ${this.canLive ? "" : "disabled"}><ha-icon icon="mdi:eye-outline"></ha-icon> ${this.liveEdit ? "Showing on the lights" : "Show on the lights while I edit"}</button>
        <span class="mu sm" style="flex:1 1 220px">${this.liveEdit ? "The lights show the hour you touch. It stays on when you save or discard. Press again or leave this page to go back to the schedule. After 10 minutes without a change they go back by themselves." : "Off: the lights stay on their schedule while you edit."}</span></div>${this._copyFrom()}</section>`;
  }
  /* Text for a cell that the moon raises, else nothing. */
  _raised(rows) {
    const own = this._dimmed(rows);
    const real = this._real(rows);
    return (c, h) => (real[c][h] === own[c][h] ? "" : `→ ${real[c][h]}%`);
  }
  _points() {
    const raised = this._raised(this.draft || this.lead.schedule);
    const s = this.draft || this.lead.schedule;
    const hidden = CH.filter(([k]) => this.hiddenRows.includes(k)).length;
    const rows = CH.map((row, i) => [...row, i]).filter(([k]) => !this.hiddenRows.includes(k));
    return `<div>${this._editNotes()}</div><section class="card"><p class="mu sm" style="margin:0 0 8px">Press a channel to hide or show its row.</p>
      <div class="tabs">${CH.map(([k, n, c]) => `<button data-do="row" data-arg="${k}" class="${this.hiddenRows.includes(k) ? "hid" : "on"}" aria-pressed="${!this.hiddenRows.includes(k)}"><span class="sw" style="background:${c}"></span>${n}</button>`).join("")}${hidden ? `<button data-do="allrows">Show all</button>` : ""}</div>
      <div class="scroll"><table><tr><th>Hour</th>${s[0].map((_, h) => `<th>${h}</th>`).join("")}</tr>${rows.map(
      ([k, n, c, i]) =>
        `<tr data-key="${k}"><th><span class="sw" style="background:${c}"></span>${n}</th>${s[i].map((v, h) => `<td><input type="number" min="0" max="100" value="${v}" data-cell="${i}-${h}" aria-label="${n} at ${hh(h)}" class="${v !== this.lead.schedule[i][h] ? "ch2" : ""}">${this.lead.moon && (i === 1 || i === 4) ? `<small data-raised="${i}-${h}">${raised(i, h)}</small>` : ""}</td>`).join("")}</tr>`,
    ).join("")}</table></div><div class="row between savebar" style="margin-top:14px">${this._savebar()}</div>${this._copyFrom()}</section>`;
  }
  _acclimation() {
    const a = this.lead.acclimation;
    const off = this.busy ? "disabled" : "";
    return a
      ? `<section class="card"><h2 class="big">${a.today}% today</h2><p>Started ${esc(a.started)} at ${a.start_percent}%, reaching 100% after ${a.days} days.</p>
        <p class="mu">Home Assistant writes one small step to the light each day. If it is off, the light stays at the last step.</p><button data-do="stopacc" ${off}>Stop and return to full schedule</button></section>`
      : `<section class="card"><p style="margin-top:0">Lowers the whole schedule, then raises it a little each day. Useful for new corals.</p>
        <div class="row"><label>Start at <input type="number" data-field="start" min="10" max="99" value="50"> %</label><label>for <input type="number" data-field="days" min="1" max="90" value="14"> days</label>
        <button class="on" data-do="acclimate" ${off}>Start acclimation</button></div></section>`;
  }
  _effects() {
    return `${this._liveNote()}<div class="chs" style="grid-template-columns:repeat(auto-fill,minmax(240px,1fr))">${SHOWN.map(
      ([id, n, icon, about]) => `<div class="card" style="margin:0"><h2><ha-icon icon="${icon}"></ha-icon> ${n}</h2>${
        this.ask === `preset-${id}`
          ? `<div class="sure">${this._sure(id, n, about)}</div>`
          : `<p class="mu">${about}</p><button data-do="preset" data-arg="${id}" class="${this.lead.mode === id ? "on" : ""}" ${(this.lead.mode === id ? !this.busy : this.canLive) ? "" : "disabled"}>${this.lead.mode === id ? "Running. Press to stop" : "Start"}</button>`
      }</div>`,
    ).join("")}</div>${HIDDEN_NOTE}<p class="mu">Effects never go brighter than each channel's highest point in the saved schedule.</p><button data-do="resume" ${this.busy || this.lead.mode === "schedule" ? "disabled" : ""}>Stop and resume schedule</button>`;
  }
  _temp(celsius) {
    if (celsius == null) return "temperature unknown";
    const f = this._hass.config?.unit_system?.temperature === "°F";
    return `${Math.round(f ? celsius * 1.8 + 32 : celsius)} ${f ? "°F" : "°C"}`;
  }
  _device() {
    const l = this.lead;
    return `<section class="card"><div class="row between"><h2>Status</h2><button data-do="refresh" ${this.busy ? "disabled" : ""}>Read again</button></div><div class="list">${this.chosen
      .map((c) => `<div><span><span class="dot ${c.online ? "" : "off"}"></span>${esc(c.light_name)} <span class="mu">ID ${esc(c.light_id)}, ${esc(c.model || "model unknown")}</span></span>
        <span class="mu">${c.last_answer ? `answered ${this._ago(c)}, ` : ""}clock ${Math.abs(c.clock_error ?? 0) > 2 ? `off by ${Math.abs(c.clock_error)} min` : "correct"}, ${c.keep_correct ? "auto repair on" : "auto repair off"}, ${this._temp(c.temperature)}</span></div>`)
      .join("")}</div></section>
      ${this._backups()}`;
  }

  _nameField(arg, label) {
    return `<span class="row"><input type="text" maxlength="40" data-field="name" data-arg="${esc(arg)}" value="${esc(this.nameText)}" placeholder="For example: Winter 2026" aria-label="${label}">
      <button class="on" data-do="savename" data-arg="${esc(arg)}" ${this.busy ? "disabled" : ""}>Save</button><button class="quiet" data-do="cancel">Cancel</button></span>`;
  }
  _backups() {
    const l = this.lead;
    const many = this.chosen.length > 1;
    const off = this.busy ? "disabled" : "";
    const restore = (arg) =>
      this.ask === `restore-${arg}`
        ? `<span class="row"><button class="on" data-do="restore" data-arg="${esc(arg)}">${many ? `Restore on all ${this.chosen.length}` : "Restore this schedule"}</button><button class="quiet" data-do="cancel">Cancel</button></span>`
        : `<button data-do="ask" data-arg="restore-${esc(arg)}" ${off}>Restore</button>`;
    const when = (b) => esc(new Date(b.time).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }));
    const edit = (arg, title, label) =>
      `<button class="name" data-do="naming" data-arg="${esc(arg)}" aria-label="${esc(label)}" title="Edit the name" ${off}><ha-icon icon="mdi:pencil-outline"></ha-icon><span>${title}</span></button>`;
    const add =
      this.ask === "name-new"
        ? this._nameField("new", "Name for the current schedule")
        : `<button data-do="naming" data-arg="new" ${off}>Save current schedule</button>`;
    let rows;
    if (many) {
      const has = (c, name) => (c.backups || []).some((b) => b.name?.toLowerCase() === name.toLowerCase());
      rows = (l.backups || [])
        .filter((b) => b.name && this.chosen.every((c) => has(c, b.name)))
        .reverse()
        .map((b) =>
          this.ask === `name-#${b.name}`
            ? `<div><span class="mu">${when(b)}</span>${this._nameField(`#${b.name}`, "Backup name")}</div>`
            : `<div>${edit(`#${b.name}`, `<b>${esc(b.name)}</b> <span class="mu">${when(b)}</span>`, `Edit the name ${b.name}`)}${restore(`#${b.name}`)}</div>`,
        );
    } else {
      rows = (l.backups || [])
        .map((b, i) => [b, i ? b.reason : "Original"])
        .reverse()
        .map(([b, reason]) => {
          if (this.ask === `name-${b.time}`) return `<div><span>${when(b)} <span class="mu">${esc(reason)}</span></span>${this._nameField(b.time, "Backup name")}</div>`;
          const title = b.name ? `<b>${esc(b.name)}</b> <span class="mu">${when(b)}, ${esc(reason)}</span>` : `${when(b)} <span class="mu">${esc(reason)}</span>`;
          return `<div>${edit(b.time, title, b.name ? `Edit the name ${b.name}` : `Name the backup of ${when(b)}`)}${restore(`@${b.time}`)}</div>`;
        });
    }
    return `<section class="card"><div class="row between"><h2>Backups</h2>${add}</div>
      <p class="mu sm" style="margin:6px 0 0">${
        many
          ? `One name is saved on all ${this.chosen.length} lights. Shown here: named backups that every one of them has. Press one to edit its name. Pick one light above to see and name the rest.`
          : "Press a backup to edit its name. Named backups are always kept. Of the others, the original and the newest 9 are kept. Clear a name to let a backup go with the rest."
      }</p><div class="list">${rows.join("")}</div></section>`;
  }
}
/* ---- The lighting scene for the reef page: sky, tank, channel bars and a timeline to scrub ----
 * Drawing taken from the page it replaces (www/reef_light_scene.html); the numbers now come from the lights. */
const SCENE = [["White", "#f0e6c8"], ["Blue", "#2979ff"], ["Red", "#ff3b30"], ["Green", "#34c759"], ["Royal Blue", "#5ac8fa"], ["Purple", "#af52de"], ["UV", "#7c4dff"], ["Warm", "#ff9500"]];
const SCENE_CSS = `
:host{display:block}*{box-sizing:border-box;margin:0;padding:0}
.box{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:linear-gradient(145deg,rgba(24,28,54,.95),rgba(13,17,33,.95));color:#e6e9f5;padding:16px;border-radius:20px;border:1px solid rgba(255,255,255,.07);box-shadow:0 8px 24px rgba(0,0,0,.35)}
:host([embedded]) .box{background:none;border:0;box-shadow:none;padding:0;border-radius:0}:host([embedded]) .title{font-size:0}:host([embedded]) .header{display:none}
.header{display:flex;justify-content:space-between;align-items:baseline;gap:10px;margin-bottom:14px}
.title{font-size:15px;font-weight:600}.title small{display:block;font-size:11px;font-weight:500;color:#8b93a7}
.title small.warn{color:#ffb020}
.clock{font-size:13px;color:#8b93a7;font-variant-numeric:tabular-nums;white-space:nowrap}.clock.preview{color:#ffd479;font-weight:600}
.scene{border-radius:14px;overflow:hidden;border:1px solid #21262d;margin-bottom:18px;position:relative;aspect-ratio:16/7;max-height:300px;width:100%}
canvas{display:block;width:100%}.scene canvas{height:100%}
.phase,.pct{position:absolute;top:10px;color:#fff;text-shadow:0 1px 4px rgba(0,0,0,.7)}
.phase{left:14px;font-size:11px;font-weight:500}.pct{right:14px;font-size:20px;font-weight:700;line-height:1.1;text-align:right;font-variant-numeric:tabular-nums}.pct small{display:block;font-size:10px;font-weight:500}
.bars{margin-bottom:18px}.r{display:flex;align-items:center;gap:8px;margin-bottom:7px;font-size:11px}
.r span{width:60px;flex:none;color:#8b93a7}.r div{flex:1;height:14px;background:rgba(255,255,255,.05);border-radius:7px;overflow:hidden}
.r i{display:block;height:100%;border-radius:7px;transition:width 1s ease}.r b{width:28px;flex:none;text-align:right;font-weight:400;font-variant-numeric:tabular-nums}
.cap{font-size:11px;color:#8b93a7;margin-bottom:8px}.line{height:60px;cursor:crosshair;touch-action:pan-y}`;
const seeded = (s) => () => ((s = Math.sin(s) * 10000), s - Math.floor(s));
const at = (data, t) => {
  const h = Math.floor(t) % 24;
  return data[h] + (data[(h + 1) % 24] - data[h]) * (t - Math.floor(t));
};
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

class A8ReefSceneCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" }).innerHTML = `<style>${SCENE_CSS}</style><div class="box"><div class="header"><div class="title">Reef lights<small></small></div><div class="clock"></div></div>
      <div class="scene"><canvas></canvas><div class="phase"></div><div class="pct"></div></div><div class="bars"></div>
      <div class="cap"></div><canvas class="line"></canvas></div>`;
    this.hover = null;
    const line = this._q(".line");
    const set = (e) => {
      const box = line.getBoundingClientRect();
      this.hover = Math.min((Math.max(0, Math.min(box.width, e.clientX - box.left)) / box.width) * 24, 23.99);
      this._render();
    };
    const clear = () => {
      if (this.hover === null) return;
      this.hover = null;
      this._render();
    };
    line.addEventListener("pointermove", set);
    line.addEventListener("pointerdown", set);
    line.addEventListener("pointerleave", clear);
    line.addEventListener("pointercancel", clear);
    line.addEventListener("pointerup", (e) => e.pointerType === "touch" && clear());
    this._size = new ResizeObserver(() => this._render());
  }
  setConfig(config) {
    this.config = config || {};
    this.toggleAttribute("embedded", Boolean(this.config.embedded));
  }
  getCardSize() {
    return 8;
  }
  connectedCallback() {
    this._size.observe(this);
    this._timer = setInterval(() => this._render(), 15000);
  }
  disconnectedCallback() {
    this._size.disconnect();
    clearInterval(this._timer);
  }
  _q(selector) {
    return this.shadowRoot.querySelector(selector);
  }
  set hass(hass) {
    const all = Object.values(hass.states)
      .map((s) => s.attributes)
      .filter((a) => a.a8_reef && a.stored_schedule)
      .sort((a, b) => a.light_name.localeCompare(b.light_name, undefined, { numeric: true }));
    const tank = all.filter((l) => !l.spare);
    const only = this.config?.lights?.map(String);
    const lights = only ? all.filter((l) => only.includes(l.light_id)) : tank.length ? tank : all;
    if (same(lights, this.lights)) return;
    this.lights = lights;
    this._render();
  }

  _render() {
    if (!this.lights) return;
    const lead = this.lights.find((l) => l.online) || this.lights[0];
    const note = this._q(".title small");
    if (!lead) {
      note.textContent = "Waiting for the lights";
      return;
    }
    const plan = lead.stored_schedule;
    const now = new Date();
    const nowT = now.getHours() + now.getMinutes() / 60;
    const t = this.hover ?? nowT;
    // Between the hourly points a light fades in a straight line. Now, show what it does, also during an effect.
    const live = this.hover === null && lead.online && lead.levels;
    const values = plan.map((row, i) => (live ? (lead.levels[CH[i][0]] ?? 0) : at(row, t)));
    const down = this.lights.filter((l) => !l.online);
    const mixed = this.lights.some((l) => !same(l.stored_schedule, plan));
    const said = down.length
      ? `Not answering: ${down.map((l) => l.light_name).join(", ")}`
      : mixed
        ? `The lights differ. Showing ${lead.light_name}`
        : lead.mode === "schedule"
          ? `Schedule read from ${this.lights.length === 1 ? lead.light_name : `all ${this.lights.length} lights`}`
          : `${MODE_NAMES[lead.mode] || lead.mode} is running`;
    note.textContent = said;
    note.classList.toggle("warn", Boolean(down.length || mixed));
    const stamp = `${Math.floor(t) % 12 || 12}:${String(Math.floor((t % 1) * 60)).padStart(2, "0")} ${t >= 12 ? "PM" : "AM"}`;
    this._stamp = stamp;
    const clock = this._q(".clock");
    clock.textContent = this.hover === null ? time(now) : `Preview · ${stamp}`;
    clock.classList.toggle("preview", this.hover !== null);
    this._q(".cap").textContent = `24-hour schedule · ${this.hover === null ? "hover or touch to preview a time" : `previewing ${stamp}`}`;
    this._q(".bars").innerHTML = SCENE.map(([name, color], i) => `<div class="r"><span>${name}</span><div><i style="width:${values[i]}%;background:${color}"></i></div><b>${Math.round(values[i])}</b></div>`).join("");
    this._scene(plan, values, t);
    this._line(plan, t, nowT);
  }
  _canvas(selector) {
    const canvas = this._q(selector);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return [ctx, w, h];
  }
  _phase(level, before) {
    const up = level >= before;
    if (level < 0.04) return "Night";
    if (level < 0.25) return up ? "Sunrise" : "Sunset";
    if (level < 0.55) return up ? "Morning · Ramp Up" : "Evening · Ramp Down";
    if (level < 0.85) return up ? "Late Morning" : "Afternoon";
    return "Midday Peak";
  }

  _scene(plan, values, t) {
    const [ctx, w, h] = this._canvas(".scene canvas");
    if (!w || !h) return;
    const sum = (list) => list.reduce((s, v) => s + v, 0);
    const total = sum(values);
    const most = sum(plan.map((row) => Math.max(...row)));
    const level = most ? Math.min(1, total / most) : 0;
    const mix = total ? [0, 1, 2].map((k) => sum(values.map((v, i) => rgb(SCENE[i][1])[k] * v)) / total) : [12, 16, 26];
    const shown = (this.hover === null ? dailyPeak(this.lights) : null) ?? Math.round(level * 100);
    this._q(".pct").innerHTML = `${shown}%<small>of daily peak</small>`;
    this._q(".phase").textContent = (this.hover === null ? "" : `${this._stamp} · `) + this._phase(level, most ? sum(plan.map((row) => at(row, (t + 23.5) % 24))) / most : 0);
    const horizon = h * 0.42;
    const floor = h * 0.92;
    const css = (c, a = 1) => `rgba(${c.map((x) => Math.round(x)).join()},${a})`;
    const fade = (x0, y0, x1, y1, from, to) => {
      const g = ctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, from);
      g.addColorStop(1, to);
      return g;
    };
    const disc = (x, y, r) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 2 * Math.PI);
      ctx.fill();
    };
    // Sky, warmer around the morning ramp and the evening
    const sky = [8, 12, 28].map((n, i) => n + ([120, 170, 225][i] - n) * level);
    const dawn = Math.max(0, Math.min(1, t >= 9 && t < 12 ? 1 - (t - 9) / 3 : t >= 18 && t < 22 ? (t - 18) / 4 : 0)) * Math.min(1, level * 1.5);
    ctx.fillStyle = fade(0, 0, 0, horizon, css(sky), css(sky.map((s, i) => s + ([255, 150, 90][i] - s) * dawn * 0.6)));
    ctx.fillRect(0, 0, w, horizon);
    if (level < 0.25) {
      ctx.fillStyle = `rgba(255,255,255,${((0.25 - level) / 0.25) * 0.8})`;
      const next = seeded(7);
      for (let i = 0; i < 30; i++) disc(next() * w, next() * horizon * 0.85, next() * 1.3 + 0.3);
    }
    if (t >= 8 && t <= 22) {
      const part = (t - 8) / 14;
      const x = part * w;
      const y = horizon - Math.sin(part * Math.PI) * horizon * 0.82;
      const r = 16 + level * 8;
      const sun = dawn > 0.3 ? [255, 180, 120] : [255, 240, 200];
      const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 3.5);
      glow.addColorStop(0, css(sun, 0.5 + level * 0.4));
      glow.addColorStop(1, css(sun, 0));
      ctx.fillStyle = glow;
      disc(x, y, r * 3.5);
      ctx.fillStyle = css(sun, 0.85 + level * 0.15);
      disc(x, y, r);
    }
    // Water
    const [r, g, b] = mix;
    ctx.fillStyle = fade(0, horizon, 0, h, css([r * 0.55 + 15, g * 0.6 + 25, b * 0.65 + 45]), css([r * 0.18 + 4, g * 0.22 + 10, b * 0.3 + 22]));
    ctx.fillRect(0, horizon, w, h - horizon);
    ctx.strokeStyle = `rgba(255,255,255,${0.1 + level * 0.25})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 4) ctx.lineTo(x, horizon + Math.sin(x * 0.08 + t * 2) * 1.5);
    ctx.stroke();
    if (level > 0.1) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < 5; i++) {
        const x = ((i + 0.5) / 5) * w + Math.sin(t * 0.5 + i) * 12;
        ctx.fillStyle = fade(x, horizon, x - 30, floor, css(mix, level * 0.18), "rgba(0,0,0,0)");
        ctx.beginPath();
        ctx.moveTo(x - 8, horizon);
        ctx.lineTo(x + 8, horizon);
        ctx.lineTo(x + 22, floor);
        ctx.lineTo(x - 38, floor);
        ctx.fill();
      }
      ctx.restore();
    }
    // Sand
    const lit = 0.3 + level * 0.7;
    ctx.fillStyle = fade(0, floor - 10, 0, h, css([220 * lit, 205 * lit, 165 * lit]), css([180 * lit, 160 * lit, 120 * lit]));
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w + 8; x += 8) ctx.lineTo(x, floor + Math.sin(x * 0.05) * 3);
    ctx.lineTo(w, h);
    ctx.fill();
    // Corals, glowing with the blue channels
    const glow = ((values[1] + values[4] + values[5] + values[6]) / 400) * 0.5;
    const next = seeded(42);
    for (let x = 8; x < w - 8; ) {
      const type = next() < 0.35 ? "branch" : next() < 0.6 ? "mound" : "frond";
      const cw = 18 + next() * 34;
      const ch = 14 + next() * 42;
      const hue = next();
      const base = [[255, 120, 140], [120, 230, 180], [255, 180, 90], [180, 140, 255], [120, 200, 255], [255, 220, 120]][Math.floor(hue * 6) % 6];
      const color = base.map((v) => v * (0.25 + level * 0.75));
      ctx.save();
      if (glow > 0.05) {
        ctx.shadowColor = css(color, glow);
        ctx.shadowBlur = 12;
      }
      ctx.fillStyle = ctx.strokeStyle = css(color);
      if (type === "mound") {
        ctx.beginPath();
        ctx.ellipse(x + cw / 2, floor, cw / 2, ch * 0.7, 0, Math.PI, 2 * Math.PI);
        ctx.fill();
      } else if (type === "branch") {
        const n = 3 + Math.floor(hue * 3);
        for (let i = 0; i < n; i++) {
          const bx = x + (i / (n - 1)) * cw;
          const bh = ch * (0.6 + 0.4 * Math.sin(i * 1.7 + hue * 5));
          ctx.beginPath();
          ctx.moveTo(bx - 3, floor);
          ctx.quadraticCurveTo(bx - 6, floor - bh / 2, bx, floor - bh);
          ctx.quadraticCurveTo(bx + 6, floor - bh / 2, bx + 3, floor);
          ctx.fill();
          disc(bx, floor - bh, 3);
        }
      } else {
        const n = 4 + Math.floor(hue * 4);
        ctx.lineWidth = 2.5;
        ctx.lineCap = "round";
        for (let i = 0; i < n; i++) {
          const angle = -Math.PI / 2 + (i - (n - 1) / 2) * 0.32;
          const len = ch * (0.7 + 0.3 * Math.sin(i + hue * 4));
          const mid = x + cw / 2;
          ctx.beginPath();
          ctx.moveTo(mid, floor);
          ctx.quadraticCurveTo(mid + (Math.cos(angle) * len) / 2, floor + (Math.sin(angle) * len) / 2 - 4, mid + Math.cos(angle) * len, floor + Math.sin(angle) * len);
          ctx.stroke();
        }
      }
      ctx.restore();
      x += cw * 0.75 + next() * 10;
    }
  }

  _line(plan, t, nowT) {
    const [ctx, w, h] = this._canvas(".line");
    if (!w) return;
    const bottom = h - 14;
    const X = (hour) => (hour / 24) * w;
    const rule = (x, top, color, width = 1.5) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
      ctx.stroke();
    };
    const knob = (x, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, 4, 3, 0, 2 * Math.PI);
      ctx.fill();
    };
    ctx.font = "9px system-ui,sans-serif";
    for (let hour = 0; hour < 24; hour += 3) {
      rule(X(hour), 4, "rgba(255,255,255,.08)", 1);
      ctx.fillStyle = "#8b93a7";
      ctx.textAlign = hour ? "center" : "left";
      ctx.fillText(hh(hour).replace(" ", ""), X(hour), h - 3);
    }
    ctx.lineWidth = 1.3;
    ctx.globalAlpha = 0.7;
    plan.forEach((row, i) => {
      ctx.strokeStyle = SCENE[i][1];
      ctx.beginPath();
      for (let hour = 0; hour <= 24; hour++) ctx.lineTo(X(hour), bottom - (row[hour % 24] / 100) * (bottom - 4));
      ctx.stroke();
    });
    ctx.globalAlpha = 1;
    const preview = this.hover !== null;
    const color = preview ? "rgba(255,196,80,.85)" : "#fff";
    if (preview) ctx.setLineDash([3, 3]);
    rule(X(nowT), 2, color);
    ctx.setLineDash([]);
    knob(X(nowT), color);
    if (preview) {
      rule(X(t), 0, "#fff");
      knob(X(t), "#fff");
    }
  }
}
customElements.define("a8-reef-scene-card", A8ReefSceneCard);
customElements.define("a8-reef-card", A8ReefCard);
window.customCards = window.customCards || [];
window.customCards.push({ type: "a8-reef-card", name: "A8 reef lights", description: "Control and schedule A8 reef lights" });
window.customCards.push({ type: "a8-reef-scene-card", name: "A8 reef light scene", description: "The lights now and through the day, read from the lights" });
