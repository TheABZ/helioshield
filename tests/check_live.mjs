// Optional network smoke test for the browser's real NOAA requests.
import assert from "node:assert/strict";
import { poll, applyWind } from "../js/data_loader.js";
import { integrate } from "../js/physics.js";
const page = new URL("https://theabz.github.io/helioshield/");
const request = globalThis.fetch;
globalThis.fetch = async (path, options) => {
  const url = new URL(path, page);
  const response = await request(url, {
    ...options,
    headers: { Origin: page.origin },
  });
  if (url.origin !== page.origin) {
    const origin = response.headers.get("access-control-allow-origin");
    assert.ok(
      origin === "*" || origin === page.origin,
      "CORS unavailable for " + url.pathname,
    );
  }
  return response;
};
const { snapshot, wind, index } = await poll();
assert.ok(snapshot?.rows.length, "Missing Pages fallback");
assert.ok(wind.length, "No matched NOAA wind from live feeds");
assert.ok(index, "Missing NOAA Kp");
const last = integrate(wind).at(-1);
assert.ok(Number.isFinite(last.r0) && Number.isFinite(last.dst));
const selected = applyWind(snapshot, wind);
assert.equal(selected.rows.at(-1).t, Math.max(last.t, snapshot.rows.at(-1).t));
console.log(
  "::notice::NOAA browser feeds: " +
    wind.length +
    " matched minutes through " +
    new Date(last.t * 1000).toISOString() +
    ", Kp " +
    index.value,
);
