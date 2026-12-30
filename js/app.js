import { integrate, needed, GEO } from "./physics.js";
import { load, poll, replay } from "./data_loader.js";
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
for (const [i, [name, min, max, step]] of [
  ["Density · cm⁻³", 0.01, 100, 0.01],
  ["Speed · km/s", 200, 2000, 1],
  ["IMF Bz · nT", -80, 60, 0.5],
  ["IMF By · nT", -80, 80, 0.5],
].entries()) {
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
$("presets").firstChild.click();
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
  diagram($("map"), state, zoom);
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
  const stale = !mode && !placeholder && Date.now() / 1000 - t > 5400;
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
  $("source").textContent = sandboxMode
    ? "Sandbox · 6 h constant forcing\n" + stamp(Date.now() / 1000)
    : replaying
      ? storm.source + "\n" + stamp(t)
      : placeholder
        ? "Placeholder · no observation time"
        : (polled ? "Live Poll + NOAA SWPC Snapshot" : "NOAA SWPC Snapshot") +
          "\nWind · " +
          stamp(t) +
          (stale ? " · STALE" : "");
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
$("refresh").onclick = async () => {
  $("refresh").disabled = true;
  try {
    const { field, index } = await poll();
    const latest = live.rows.at(-1);
    const useField =
      field &&
      !live.placeholder &&
      field.t >= latest.t &&
      field.t - latest.t <= 300;
    if (useField) {
      const row = {
        ...latest,
        ...field,
        plasmaTime: latest.plasmaTime ?? latest.t,
        obs: field.t === latest.t ? latest.obs : null,
      };
      if (field.t - row.plasmaTime <= 300) {
        if (field.t === latest.t) live.rows.pop();
        live.rows.push(row);
        polled = true;
      }
    }
    if (index && index.t >= (live.kp?.t ?? 0)) {
      live.kp = index;
      polled = true;
    }
    message =
      (index ? "Kp received. " : "Kp unavailable. ") +
      (field && live.rows.at(-1).plasmaTime && field.t === live.rows.at(-1).t
        ? "IMF received · plasma from " + stamp(live.rows.at(-1).plasmaTime)
        : "Retained wind inputs. Poll requires plasma within 5 minutes.");
  } catch {
    message = "Poll failed. Retaining previous inputs.";
  } finally {
    $("refresh").disabled = false;
    render();
  }
};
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
  $("scrub").max = profile.length - 1;
  $("warning").textContent = storm.notice;
}
for (const b of document.querySelectorAll("button")) b.disabled = false;
tabs.forEach((tab, i) => (tab.onclick = () => select(i)));
tabs[2].disabled = !profile;
tabs[0].disabled = !live;
select(live ? 0 : profile ? 2 : 1);
if (!live)
  $("notice").textContent = "Snapshot unavailable · showing simulation.";
