import { pressure } from "./physics.js";
const valid = (x, limit) => Number.isFinite(x) && Math.abs(x) <= limit;
const utc = (s) => Date.parse(s.replace(" ", "T").replace(/Z?$/, "Z")) / 1000;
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
  const live = snapshot.value;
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
  return { live: Array.isArray(live?.rows) && live.rows.length ? live : null, storm: storm.value };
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
export async function poll() {
  const root = "https://services.swpc.noaa.gov/";
  const [mag, kp] = await Promise.allSettled(
    [
      "products/solar-wind/mag-1-day.json",
      "json/planetary_k_index_1m.json",
    ].map((path) => get(root + path)),
  );
  let field, index;
  if (Array.isArray(mag.value?.[0])) {
    const [keys, ...rows] = mag.value;
    for (const row of rows) {
      if (!Array.isArray(row)) continue;
      const getKey = (k) => row[keys.indexOf(k)];
      const t = utc(String(getKey("time_tag"))),
        by = numeric(getKey("by_gsm")),
        bz = numeric(getKey("bz_gsm"));
      if (t > (field?.t ?? 0) && valid(by, 500) && valid(bz, 500))
        field = { t, by, bz };
    }
  }
  if (Array.isArray(kp.value))
    for (const r of kp.value) {
      const value = numeric(r?.estimated_kp ?? r?.kp_index ?? r?.kp),
        t = utc(String(r?.time_tag));
      if (t > (index?.t ?? 0) && valid(value, 9) && value >= 0)
        index = { value, t };
    }
  return { field, index };
}
