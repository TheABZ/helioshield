import {
  integrate,
  needed,
  GEO,
  shue_helium_band,
  compute_compression_attribution,
} from "./physics.js";
import {
  load,
  poll,
  replay,
  modes,
  bounds,
  parseView,
  refreshDelay,
  applyWind,
} from "./data_loader.js";
import { diagram, chart } from "./renderer.js";
const $ = (id) => document.getElementById(id);
const stamp = (t) =>
  new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC";
const tabs = [...document.querySelectorAll("nav button")];
const presets = {
  "Quiet Sun": [7.47, 400, 0, 0, 2],
  "Moderate Coronal Hole": [5, 620, -5, 4, 4],
  "Severe CME": [25, 800, -20, 12, 8],
  "Extreme G5": [37, 925, -35, 30, 9],
};
let mode = 0,
  zoom = 1,
  timer,
  rows,
  state,
  profile,
  scenario,
  live,
  storm,
  message = "",
  polled = false;
const keys = ["n", "v", "bz", "by"];
const initial = parseView(location.search);
let peak, pollTime, urlTimer, copyTimer;
function writeURL() {
  const q = new URLSearchParams({ mode: modes[mode] });
  for (const k of keys) q.set(k, $(k).value);
  q.set("he", +$("he").checked);
  q.set("ghost", +$("ghost").checked);
  q.set("model", $("alternate").checked ? "obrien" : "burton");
  const url = "?" + q + location.hash;
  if (location.search !== "?" + q) history.replaceState(null, "", url);
}
function syncURL() {
  clearTimeout(urlTimer);
  urlTimer = setTimeout(writeURL, 160);
}
$("copy").onclick = async () => {
  writeURL();
  try {
    await navigator.clipboard.writeText(location.href);
    $("copy").textContent = "Copied!";
    clearTimeout(copyTimer);
    copyTimer = setTimeout(
      () => ($("copy").textContent = "Copy Scenario Link"),
      1700,
    );
  } catch {
    window.prompt("Copy Scenario Link", location.href);
  }
};
function freshness() {
  const el = $("source");
  el.classList.remove("alert");
  if (mode === 1) {
    el.textContent = "Sandbox · 6 h constant forcing";
    return;
  }
  if (mode === 2) {
    el.textContent = storm.source + "\n" + stamp(state.t);
    return;
  }
  const observed = Date.parse(live.observed_at_utc) / 1000;
  const windTime =
    Number.isFinite(observed) && Math.abs(observed - state.t) < 60
      ? observed
      : state.t;
  const age = Date.now() / 1000 - windTime;
  const stale = age > 7200;
  const format = (iso) =>
    Number.isFinite(Date.parse(iso))
      ? stamp(Date.parse(iso) / 1000)
      : "unavailable";
  const lines = [
    live.placeholder
      ? "PLACEHOLDER"
      : (live.directWind
          ? "NOAA SWPC · live wind"
          : polled
            ? "NOAA snapshot · Kp polled"
            : "NOAA SWPC Snapshot") + (stale ? " · STALE" : ""),
  ];
  el.classList.toggle("alert", stale || live.placeholder);
  lines.push(
    "Data observed · " +
      (live.placeholder
        ? "unavailable"
        : stamp(windTime) +
          " · " +
          Math.max(0, Math.floor(age / 60)) +
          " min ago"),
  );
  const { mag_observed_at_utc: mag, plasma_observed_at_utc: plasma } = live;
  if (Math.abs(Date.parse(mag) - Date.parse(plasma)) > 300000)
    lines.push("IMF · " + format(mag), "Plasma · " + format(plasma));
  lines.push("Pipeline sync · " + format(live.synced_at_utc));
  if (pollTime) lines.push("Browser poll · " + stamp(pollTime));
  lines.push("Auto-refresh · every 30 min while visible");
  el.textContent = lines.join("\n");
}
const signed = (x) => (x > 0 ? "+" : "") + x.toFixed(2);
function science() {
  const band = shue_helium_band(state.p, state.bz);
  $("bandNote").hidden = !$("he").checked;
  $("shift").value =
    "r₀: " +
    state.r0.toFixed(2) +
    " → " +
    band.r_0_high.toFixed(2) +
    " Rᴇ (" +
    signed(band.delta_r0) +
    " Rᴇ)";
  $("ghostControl").hidden = mode === 2 || !peak;
  $("peakNote").hidden = $("ghostControl").hidden || !$("ghost").checked;
  if (peak)
    $("peak").value =
      "Gannon 2024 param. peak: r₀ = " + peak.r0.toFixed(2) + " Rᴇ";
  const {
    delta_pressure: a,
    delta_bz: b,
    delta_total: total,
  } = compute_compression_attribution(state.p, state.bz);
  const extent = Math.max(Math.abs(a), Math.abs(b), Math.abs(total), 1e-12);
  // Each side of the central tick stacks contributions of the same sign.
  for (const [id, value, start] of [
    ["ram", a, 0],
    ["erosion", b, a * b > 0 ? a : 0],
  ]) {
    const bar = $(id);
    bar.style.left = 50 + (50 * (start + Math.min(0, value))) / extent + "%";
    bar.style.width = (50 * Math.abs(value)) / extent + "%";
  }
  $("dp").textContent = "P_dyn " + signed(a);
  $("db").textContent = "Bz " + signed(b);
  $("net").textContent = "Net " + signed(total) + " Rᴇ";
}
for (const [i, name] of [
  "Density · cm⁻³",
  "Speed · km/s",
  "IMF Bz · nT",
  "IMF By · nT",
].entries()) {
  const [min, max, , step] = bounds[keys[i]];
  const key = keys[i];
  $("sliders").insertAdjacentHTML(
    "beforeend",
    `<label>${name}<output id="${key}Value"></output><input type="range" id="${key}" min="${min}" max="${max}" step="${step}"></label>`,
  );
  $(key).oninput = () => sandbox();
}
function sandbox(kp) {
  const wind = Object.fromEntries(
    keys.map((k) => {
      $(k + "Value").value = $(k).value;
      return [k, +$(k).value];
    }),
  );
  scenario = Array.from({ length: 73 }, (_, i) => ({
    ...wind,
    kp,
    t: i * 300,
  }));
  if (mode === 1) render();
}
for (const [name, values] of Object.entries(presets)) {
  const button = document.createElement("button");
  button.textContent = name;
  button.onclick = () => {
    keys.forEach((k, i) => ($(k).value = values[i]));
    sandbox(values[4]);
  };
  $("presets").append(button);
}
for (const k of keys) $(k).value = initial[k];
const preset = Object.values(presets).find((values) =>
  keys.every((k, i) => +$(k).value === values[i]),
);
sandbox(preset?.[4]);
$("he").checked = initial.he;
$("ghost").checked = initial.ghost;
$("alternate").checked = initial.model === "obrien";
$("he").onchange = $("ghost").onchange = render;

function stop() {
  clearInterval(timer);
  timer = null;
  $("play").textContent = "▶ Play";
}
function select(i) {
  stop();
  mode = i;
  tabs.forEach((tab, j) => tab.setAttribute("aria-pressed", i === j));
  $("refresh").hidden = i !== 0;
  $("controls").hidden = i !== 1;
  $("timeline").hidden = i !== 2;
  render();
  checkLive();
}
function impact(kp) {
  const active = kp >= 5,
    severe = kp >= 8,
    risk = state.inside;
  const topics = [
    [
      "GPS / GNSS",
      active
        ? "Ionospheric disturbances may reduce positioning accuracy."
        : "Local accuracy depends on ionospheric conditions.",
    ],
    [
      "HF radio",
      active
        ? "Polar routes may experience fading or interruptions."
        : "Kp alone cannot diagnose flare-driven blackouts.",
    ],
    [
      "Geostationary satellites",
      risk
        ? "The model places the dayside nose inside GEO. Near-noon satellites could encounter magnetosheath plasma."
        : "Modeled nose outside GEO. Local crossings remain possible.",
    ],
    [
      "Power grids",
      severe
        ? "Induced currents could affect long lines. Local geology and rapid field changes matter."
        : "Local rates of magnetic change determine induced currents.",
    ],
    [
      "Aurora",
      Number.isFinite(kp)
        ? "Rough oval edge near " +
          Math.round(67 - 2.5 * kp) +
          "° magnetic latitude, either hemisphere. Darkness and clear skies needed."
        : "No Kp available for a latitude estimate.",
    ],
  ];
  $("impacts").innerHTML = topics
    .map(([a, b]) => `<div><b>${a}</b>${b}</div>`)
    .join("");
}
function solve() {
  const x = +$("target").value;
  $("inverse").value =
    x >= 1 && x <= 40
      ? needed(x, state.bz).toFixed(2) + " nPa at current Bz"
      : "Choose 1–40 Rᴇ";
}
function draw() {
  if (!state) return;
  diagram(
    $("map"),
    state,
    zoom,
    $("he").checked && shue_helium_band(state.p, state.bz),
    mode !== 2 && $("ghost").checked && peak,
  );
  for (const k of ["bz", "p", "dst"]) chart($(k + "Chart"), rows, k);
  if (document.querySelector("details").open)
    chart($("history"), rows, "dst", true);
}
function render() {
  const sandboxMode = mode === 1,
    replaying = mode === 2,
    placeholder = !mode && live.placeholder;
  const input = sandboxMode
    ? scenario
    : replaying
      ? profile.slice(0, +$("scrub").value + 1)
      : live.rows;
  rows = integrate(input, $("alternate").checked);
  state = rows.at(-1);
  const { r0, minutes, dst, t, inside, n, v, bz, by, p, ey, coupling } = state;
  const kp = mode ? state.kp : live.kp?.value;
  const hasKp = Number.isFinite(kp) && kp >= 0 && kp <= 9;
  const g = hasKp ? Math.max(0, Math.floor(kp) - 4) : null;

  const severe = kp >= 8 || dst <= -200;
  $("headline").textContent = severe
    ? "Severe Storm"
    : inside || r0 < 8
      ? "Compressed"
      : kp >= 4 || dst < -30
        ? "Unsettled"
        : "Quiet";
  $("headline").style.setProperty(
    "--signal",
    severe || inside
      ? "#cc4013"
      : r0 < 8 || kp >= 4 || dst < -30
        ? "#ce8517"
        : "#25836d",
  );
  freshness();
  science();
  syncURL();
  $("notice").textContent = mode
    ? ""
    : [
        placeholder
          ? "Example only · no live wind data. Values below use illustrative quiet inputs."
          : "",
        message,
      ]
        .filter(Boolean)
        .join(" ");
  $("time").value = replaying ? stamp(t) : "";
  const margin = (r0 / GEO - 1) * 100;
  const cards = [
    [
      "Standoff distance",
      r0.toFixed(2),
      "Rᴇ",
      Math.round(r0 * 6371).toLocaleString("en-US") +
        " km · " +
        (inside ? "Inside GEO " : "GEO +") +
        margin.toFixed(1) +
        "%",
    ],
    ["L1 transit", minutes.toFixed(1), "min", "Ballistic · 1.5 million km"],
    [
      "Estimated Kp",
      hasKp ? kp.toFixed(1) : "—",
      hasKp ? "G" + g : "",
      mode
        ? hasKp
          ? "Illustrative scenario"
          : "No Kp model"
        : hasKp
          ? stamp(live.kp.t)
          : "Unavailable",
    ],
    [
      "Modeled Dst",
      dst.toFixed(1),
      "nT",
      "Burton RK4 · " + ($("alternate").checked ? "O&M pressure" : "original"),
    ],
  ];
  $("cards").innerHTML = cards
    .map(
      ([title, value, unit, desc]) =>
        `<div><label>${title}</label><b>${value} <em>${unit}</em></b><p>${desc}</p></div>`,
    )
    .join("");
  impact(kp);
  solve();
  $("wind").innerHTML =
    [
      ["bz", "Bz", bz, "nT"],
      ["p", "Pressure", p, "nPa"],
      ["dst", "Dst model", dst, "nT"],
    ]
      .map(
        ([key, label, value, unit]) =>
          `<div>${label} <b>${value.toFixed(1)}</b> ${unit}<canvas id="${key}Chart"></canvas></div>`,
      )
      .join("") +
    `<div>n ${n.toFixed(2)} cm⁻³ · v ${v.toFixed(0)} km/s<br>By ${by.toFixed(1)} nT · Ey ${ey.toFixed(2)} mV/m<br>Newell ${coupling.toFixed(0)} a.u.<p>Empirical proxy · uncalibrated</p></div>`;
  const errors = rows
    .filter((r) => Number.isFinite(r.obs))
    .map((r) => (r.dst - r.obs) ** 2);
  const reference = live?.feeds?.dst?.includes("geospace")
    ? "Geospace estimate"
    : "Kyoto observation";
  $("comparison").textContent =
    "Modeled Dst (nT)" +
    (errors.length ? " · orange points = " + reference : "");
  $("rmse").textContent =
    (sandboxMode
      ? "0–6 h"
      : placeholder
        ? "Single example"
        : stamp(rows[0].t) + " – " + stamp(t)) +
    " · " +
    (errors.length
      ? "RMSE " +
        Math.sqrt(errors.reduce((a, b) => a + b, 0) / errors.length).toFixed(
          2,
        ) +
        " nT · " +
        errors.length +
        " matching UTC minutes, no transit shift"
      : "No overlapping reference values");
  draw();
}
let lastStarted = null,
  checkTimer;

function checkLive() {
  clearTimeout(checkTimer);
  const remaining = refreshDelay(
    lastStarted,
    Date.now(),
    !document.hidden,
    mode === 0,
    $("refresh").disabled,
  );
  if (remaining === null) return;
  if (remaining <= 0) refreshLive();
  else checkTimer = setTimeout(checkLive, remaining);
}

async function refreshLive() {
  if ($("refresh").disabled) return;
  lastStarted = Date.now();
  $("refresh").disabled = true;
  try {
    const { snapshot, index, wind } = await poll();
    const updated =
      snapshot &&
      !snapshot.placeholder &&
      (snapshot.rows.at(-1).t > live.rows.at(-1).t ||
        (snapshot.rows.at(-1).t === live.rows.at(-1).t &&
          Date.parse(snapshot.synced_at_utc) >
            (Date.parse(live.synced_at_utc) || 0)));
    if (updated) {
      if (live.kp && live.kp.t > (snapshot.kp?.t ?? 0)) snapshot.kp = live.kp;
      live = snapshot;
      polled = false;
    }
    const merged = applyWind(live, wind);
    const direct = merged !== live;
    live = merged;
    const received = index && index.t >= (live.kp?.t ?? 0);
    if (received) {
      live.kp = index;
      polled = true;
    }
    message =
      (received ? "Kp received. " : "No newer Kp. ") +
      (direct
        ? "Matched NOAA wind received."
        : updated
          ? "Wind snapshot updated."
          : "No newer wind snapshot. Retained current inputs.");
  } catch {
    message = "Poll failed. Retaining previous inputs.";
  } finally {
    pollTime = Date.now() / 1000;
    $("refresh").disabled = false;
    if (mode === 0) render();
    checkLive();
  }
}
$("refresh").onclick = refreshLive;
$("play").onclick = () => {
  if (timer) return stop();
  if ($("scrub").value === $("scrub").max) $("scrub").value = 0;
  $("play").textContent = "Ⅱ Pause";
  timer = setInterval(() => {
    $("scrub").stepUp();
    render();
    if ($("scrub").value === $("scrub").max) stop();
  }, 100);
};
$("scrub").oninput = () => {
  stop();
  render();
};
$("alternate").onchange = render;
$("target").oninput = solve;
$("map").onwheel = (e) => {
  e.preventDefault();
  zoom = Math.min(3, Math.max(0.5, zoom * Math.exp(-e.deltaY * 0.001)));
  draw();
};
$("map").onclick = () => {
  zoom = 1;
  draw();
};
window.onresize = draw;
document.querySelector("details").ontoggle = draw;
function download(ext, text) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([text], { type: ext === "csv" ? "text/csv" : "application/json" }),
  );
  a.download =
    "helioshield-" + ["monitor", "sandbox", "parametric"][mode] + "." + ext;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$("json").onclick = () =>
  download(
    "json",
    JSON.stringify(
      {
        source: $("source").textContent,
        notice: mode === 2 ? storm.notice : $("notice").textContent,
        alternatePressure: $("alternate").checked,
        state,
        kp: mode ? state.kp : live.kp,
        feeds: mode ? undefined : live.feeds,
      },
      null,
      2,
    ),
  );
$("csv").onclick = () => {
  const cols = [
    "t",
    "n",
    "v",
    "bz",
    "by",
    "p",
    "r0",
    "alpha",
    "inside",
    "ey",
    "coupling",
    "minutes",
    "star",
    "dst",
    "obs",
    "kp",
    "plasmaTime",
  ];
  const kind =
    mode === 2
      ? "parametric"
      : mode === 1
        ? "sandbox"
        : live.placeholder
          ? "placeholder"
          : "NOAA";
  download(
    "csv",
    [
      "source,correction," + cols.join(","),
      ...rows.map((r) =>
        [
          kind,
          $("alternate").checked ? "OM" : "Burton",
          ...cols.map((k) => r[k]),
        ].join(","),
      ),
    ].join("\n"),
  );
};
for (const b of document.querySelectorAll("button")) b.disabled = true;
({ live, storm } = await load());
if (storm?.knots) {
  profile = replay(storm.knots);
  peak = integrate(profile).reduce((a, b) => (a.r0 < b.r0 ? a : b));
  $("scrub").max = profile.length - 1;
  $("warning").textContent = storm.notice;
}
for (const b of document.querySelectorAll("button")) b.disabled = false;
tabs.forEach((tab, i) => (tab.onclick = () => select(i)));
tabs[2].disabled = !profile;
tabs[0].disabled = !live;
const requested = modes.indexOf(initial.mode);
select(!tabs[requested].disabled ? requested : live ? 0 : profile ? 2 : 1);
setInterval(freshness, 60000);
document.addEventListener("visibilitychange", checkLive);
window.addEventListener("pageshow", checkLive);
window.addEventListener("online", () => {
  lastStarted = null;
  checkLive();
});
const observer = new ResizeObserver(draw);
for (const id of ["map", "wind", "history"]) observer.observe($(id));

if (!live)
  $("notice").textContent = "Snapshot unavailable · showing simulation.";
