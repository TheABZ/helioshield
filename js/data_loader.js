import { pressure } from "./physics.js";
const valid = (x, limit) => Number.isFinite(x) && Math.abs(x) <= limit;
const utc = (s) => {
  const iso = s.trim().replace(" ", "T");
  return Date.parse(/(?:Z|[+-]\d\d:\d\d)$/i.test(iso) ? iso : iso + "Z") / 1000;
};
async function get(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (!response.ok) throw Error("Feed unavailable");
  return response.json();
}
export async function load() {
  const [snapshot, storm] = await Promise.allSettled(
    ["live_snapshot", "gannon_2024_benchmark"].map((name) =>
      get("./data/" + name + ".json"),
    ),
  );
  return { live: validate(snapshot.value), storm: storm.value };
}
function validate(live) {
  if (live && typeof live === "object")
    live.placeholder = Boolean(live.is_placeholder || live.placeholder);
  let last = -1;
  if (Array.isArray(live?.rows))
    live.rows = live.rows.filter((r) => {
      if (
        !r ||
        !Number.isSafeInteger(r.t) ||
        r.t <= last ||
        r.t > 1e11 ||
        !valid(r.by, 500) ||
        !valid(r.bz, 500) ||
        !valid(r.n, 1000) ||
        !valid(r.v, 5000) ||
        r.n < 1e-6 ||
        r.v < 1
      )
        return false;
      last = r.t;
      if (!valid(r.obs, 3000)) r.obs = null;
      return true;
    });
  return Array.isArray(live?.rows) && live.rows.length ? live : null;
}
export function replay(knots) {
  const rows = [];
  for (let i = 1; i < knots.length; i++) {
    const [a, n, v, z, y, k] = knots[i - 1],
      [b, N, V, Z, Y, K] = knots[i];
    for (let t = utc(a) + (i === 1 ? 0 : 300); t <= utc(b); t += 300) {
      const mix = (x, end) =>
        x + ((end - x) * (t - utc(a))) / (utc(b) - utc(a));
      const speed = mix(v, V);
      rows.push({
        t,
        v: speed,
        n: mix(pressure(n, v), pressure(N, V)) / pressure(1, speed),
        bz: mix(z, Z),
        by: mix(y, Y),
        kp: Math.round(mix(k, K)),
      });
    }
  }
  return rows;
}
function numeric(x) {
  return typeof x === "number" || (typeof x === "string" && x.trim())
    ? Number(x)
    : NaN;
}
const feeds = {
  mag: "json/rtsw/rtsw_mag_1m",
  plasma: "json/rtsw/rtsw_wind_1m",
  kp: "json/planetary_k_index_1m",
};

function samples(data, keys, now) {
  const result = new Map();
  if (!Array.isArray(data)) return result;
  for (const row of data) {
    if (
      !row ||
      [false, "false", "False", 0, "0"].includes(row.active) ||
      typeof row.time_tag !== "string"
    )
      continue;
    const t = Math.floor(utc(row.time_tag) / 60) * 60;
    if (!(t > now - 86400 && t <= now + 300)) continue;
    const values = keys.map((names) =>
      numeric(names.map((key) => row[key]).find((value) => value != null)),
    );
    if (values.every(Number.isFinite)) result.set(t, values);
  }
  return result;
}

export function pairedWind(mag, plasma, now = Date.now() / 1000) {
  const field = samples(mag, [["by_gsm"], ["bz_gsm"]], now);
  const wind = samples(
    plasma,
    [
      ["proton_density", "density"],
      ["proton_speed", "speed"],
    ],
    now,
  );
  const rows = [];
  for (const [t, [n, v]] of wind) {
    if (!field.has(t)) continue;
    const [by, bz] = field.get(t);
    rows.push({ t, n, v, by, bz });
  }
  return validate({ rows: rows.sort((a, b) => a.t - b.t) })?.rows ?? [];
}

// Preserve the pipeline sync time and Dst observations separately from live wind.
export function applyWind(base, wind) {
  const t = wind.at(-1)?.t;
  if (!t || t < base.rows.at(-1).t) return base;
  const combined = new Map(
    base.rows.filter((r) => r.t > t - 86400).map((r) => [r.t, r]),
  );
  for (const r of wind)
    combined.set(r.t, { ...r, obs: combined.get(r.t)?.obs ?? null });
  const observed = new Date(t * 1000).toISOString();
  return {
    ...base,
    placeholder: false,
    is_placeholder: false,
    directWind: true,
    observed_at_utc: observed,
    mag_observed_at_utc: observed,
    plasma_observed_at_utc: observed,
    feeds: { ...base.feeds, mag: feeds.mag, plasma: feeds.plasma },
    rows: [...combined.values()].sort((a, b) => a.t - b.t),
  };
}

export async function poll() {
  const root = "https://services.swpc.noaa.gov/";
  const [snapshot, kp, mag, plasma] = await Promise.allSettled([
    get("./data/live_snapshot.json"),
    ...["kp", "mag", "plasma"].map((k) => get(root + feeds[k] + ".json")),
  ]);
  let index;
  if (Array.isArray(kp.value))
    for (const r of kp.value) {
      const value = numeric(r?.estimated_kp ?? r?.kp_index ?? r?.kp),
        t = utc(String(r?.time_tag));
      if (t > (index?.t ?? 0) && valid(value, 9) && value >= 0)
        index = { value, t };
    }
  return {
    snapshot: validate(snapshot.value),
    index,
    wind: pairedWind(mag.value, plasma.value),
  };
}

export const modes = ["live", "sandbox", "gannon"];
export const bounds = {
  n: [0.01, 100, 7.47, 0.01],
  v: [200, 2000, 400, 1],
  bz: [-80, 60, 0, 0.5],
  by: [-80, 80, 0, 0.5],
};
export function parseView(search) {
  const q = new URLSearchParams(search);
  const view = {
    mode: modes.includes(q.get("mode")) ? q.get("mode") : "live",
    he: q.get("he") !== "0",
    ghost: q.get("ghost") === "1",
    model: q.get("model") === "obrien" ? "obrien" : "burton",
  };
  for (const [key, [min, max, defaultValue]] of Object.entries(bounds)) {
    const raw = q.get(key)?.trim();
    const value = Number(raw);
    view[key] =
      raw && Number.isFinite(value)
        ? Math.max(min, Math.min(value, max))
        : defaultValue;
  }
  return view;
}

// Calculate from the last start so network latency does not accumulate.
export function refreshDelay(lastStarted, now, visible, monitoring, busy) {
  if (!visible || !monitoring || busy) return null;
  const period = 30 * 60 * 1000;
  if (lastStarted === null || now < lastStarted) return 0;
  return Math.max(0, period - (now - lastStarted));
}
