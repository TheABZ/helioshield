import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import * as m from "../js/physics.js";
import {
  replay,
  poll,
  refreshDelay,
  pairedWind,
  applyWind,
} from "../js/data_loader.js";
const near = (x, y, tol = 1e-6) =>
  assert.ok(Math.abs(x - y) < tol, x + " vs " + y);
test("quiet", () => near(m.shue(2, 0)[0], 10.25, 0.02));
test("compression", () => near(m.shue(8, 0)[0], 8.31, 0.02));
test("inverse", () => {
  for (const [p, z] of [
    [0.1, 20],
    [2, 0],
    [53, -30],
  ])
    near(m.needed(m.shue(p, z)[0], z) / p, 1);
});
test("inside GEO", () => assert.ok(m.shue(53, -30)[0] < 6.6));
test("decay", () => {
  near(1 / m.A, 27778, 1);
  near(m.rk4(-100, 0, 1 / m.A) / -100, Math.exp(-1), 1e-10);
});
test("equilibrium", () => {
  const eq = (-0.0015 * 4.5) / m.A;
  near(m.rk4(eq, 5, 3600), eq);
  assert.equal(m.injection(0.5), 0);
});
test("northward IMF", () => assert.equal(m.model(5, 400, 10, 0).coupling, 0));
test("scaling", () => {
  const p = m.pressure(5, 400);
  near(m.pressure(5, 800), 4 * p);
  near(m.pressure(10, 400), 2 * p);
});
test("invalid pressure", () => {
  for (const x of [0, -1, Infinity, NaN, null]) {
    assert.throws(() => m.shue(x, 0));
    assert.throws(() => m.pressure(5, x));
  }
});
const storm = JSON.parse(
  readFileSync(new URL("../data/gannon_2024_benchmark.json", import.meta.url)),
);
const rows = replay(storm.knots);
test("parametric anchors", () => {
  const states = m.integrate(rows);
  const peak = (fn) => Math.max(...states.map(fn));
  near(
    peak((r) => r.n),
    53,
  );
  near(
    peak((r) => r.p),
    53,
  );
  near(
    peak((r) => r.v),
    1006,
  );
  near(
    peak((r) => Math.hypot(r.by, r.bz)),
    69,
  );
  assert.ok(!states[0].inside && states.some((r) => r.inside));
});
test("Python parity across replay, pressure options and gap reset", () => {
  const input = [...rows, { ...rows[0], t: rows.at(-1).t + 1000 }];
  const expected = JSON.parse(
    execFileSync(
      "python",
      [
        "-B",
        "-c",
        `import json,sys,physics as m
rows=json.load(sys.stdin)
print(json.dumps([m.integrate([r.copy() for r in rows],alt) for alt in [False,True]]))`,
      ],
      {
        cwd: new URL("../python/", import.meta.url),
        input: JSON.stringify(input),
        maxBuffer: 4e6,
      },
    ),
  );
  expected.forEach((series, j) =>
    m.integrate(input, !!j).forEach((r, i) => {
      for (const k of [
        "r0",
        "alpha",
        "p",
        "minutes",
        "ey",
        "coupling",
        "star",
        "dst",
      ])
        near(r[k], series[i][k]);
      assert.equal(r.inside, series[i].inside);
    }),
  );
});
test("poll rejects nulls and accepts zero", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => ({
    ok: true,
    json: async () =>
      url.includes("live_snapshot")
        ? {
            rows: [
              null,
              { t: 1, n: 5, v: 400, bz: 0, by: 2 },
              { t: 2, n: 5, v: 400, bz: null, by: 2 },
            ],
          }
        : [null, { time_tag: "2024-05-10T17:01:00Z", estimated_kp: "0" }],
  }));
  const { snapshot, index } = await poll();
  assert.equal(snapshot.rows.length, 1);
  assert.equal(snapshot.rows[0].bz, 0);
  assert.equal(index.value, 0);
});

import { parseView } from "../js/data_loader.js";
test("helium shift and exponent", () => {
  const b = m.shue_helium_band(2, 0);
  assert.ok(b.r_0_high < b.r_0_base);
  near(b.r_0_high, 9.97, 0.02);
  assert.equal(b.alpha_high, m.shue(2.4, 0)[1]);
  assert.notEqual(b.alpha_high, b.alpha_base);
});
test("zero boost", () => {
  const b = m.shue_helium_band(2, 0, 0);
  assert.equal(b.r_0_high, b.r_0_base);
  assert.equal(b.alpha_high, b.alpha_base);
});
test("signed compression", () => {
  for (const [p, z] of [
    [2, 0],
    [25, -15],
    [15, 10],
  ]) {
    const d = m.compute_compression_attribution(p, z);
    near(d.delta_pressure + d.delta_bz, d.delta_total, 1e-9);
    if (z > 0) assert.ok(d.delta_pressure < 0 && d.delta_bz > 0);
  }
});
test("quiet identity", () => {
  const d = m.compute_compression_attribution(2, 0);
  for (const k of ["delta_pressure", "delta_bz", "delta_total"])
    near(d[k], 0, 1e-9);
});
test("v1.1 Python parity", () => {
  const expected = JSON.parse(
    execFileSync(
      "python",
      [
        "-B",
        "-c",
        `import physics as p,json
print(json.dumps([{**p.shue_helium_band(x,z),**p.compute_compression_attribution(x,z)} for x,z in [(2,0),(25,-15),(15,10)]]))`,
      ],
      { cwd: new URL("../python/", import.meta.url) },
    ),
  );
  [
    [2, 0],
    [25, -15],
    [15, 10],
  ].forEach(([p, z], i) => {
    const actual = {
      ...m.shue_helium_band(p, z),
      ...m.compute_compression_attribution(p, z),
    };
    for (const [k, x] of Object.entries(expected[i])) near(actual[k], x);
  });
});
test("URL bounds and invalid parameters", () => {
  assert.deepEqual(
    parseView(
      "?mode=bad&n=NaN&v=Infinity&bz=-999&by=10000&ghost=true&he=abc&model=bad",
    ),
    {
      mode: "live",
      n: 7.47,
      v: 400,
      bz: -80,
      by: 80,
      ghost: false,
      he: true,
      model: "burton",
    },
  );
  assert.deepEqual(
    parseView(
      "?mode=sandbox&n=-2&v=3100&bz=90&by=-200&ghost=1&he=0&model=obrien",
    ),
    {
      mode: "sandbox",
      n: 0.01,
      v: 2000,
      bz: 60,
      by: -80,
      ghost: true,
      he: false,
      model: "obrien",
    },
  );
});
test("finite inputs and sign", () => {
  for (const x of [Infinity, -Infinity, NaN]) {
    assert.throws(() => m.model(5, 400, x, 0));
    assert.throws(() => m.model(5, 400, 0, x));
    assert.throws(() => m.rk4(1, 2, x));
  }
  assert.throws(() => m.radius(10, 0.5, Math.PI));
  assert.equal(m.model(5, 400, 5, 0).ey, 0);
  assert.equal(m.model(5, 400, -5, 0).ey, 2);
});

test("Live Monitor refresh interval and catch-up", () => {
  const delay = (start, now) => refreshDelay(start, now, true, true, false);
  assert.equal(delay(null, 0), 0);
  assert.equal(delay(0, 8000), 1792000);
  assert.equal(delay(0, 1799999), 1);
  assert.equal(delay(0, 1800000), 0);
  assert.equal(delay(0, 7200000), 0);
  assert.equal(delay(60000, 0), 0);
});
test("avoid concurrent and inactive refreshes", () => {
  assert.equal(refreshDelay(null, 0, false, true, false), null);
  assert.equal(refreshDelay(null, 0, true, false, false), null);
  assert.equal(refreshDelay(null, 0, true, true, true), null);
});

test("active NOAA wind matches by UTC minute and retains observed Dst", () => {
  const time_tag = "2027-01-01T01:03:00Z";
  const t = Date.parse(time_tag) / 1000;
  const magnetic = { time_tag, by_gsm: "1", bz_gsm: 0 };
  const plasma = {
    time_tag: "2027-01-01T01:03:40+00:00",
    proton_density: "5",
    proton_speed: 450,
  };
  const wind = pairedWind(
    [magnetic, null, { ...magnetic, active: false, bz_gsm: -9 }],
    [plasma],
    t,
  );
  assert.deepEqual(wind, [{ t, n: 5, v: 450, by: 1, bz: 0, obs: null }]);
  const snapshot = { rows: [{ t, obs: -12 }], synced_at_utc: time_tag };
  const next = applyWind(snapshot, wind);
  assert.equal(next.rows[0].obs, -12);
  assert.equal(next.synced_at_utc, time_tag);
  assert.equal(next.directWind, true);
  for (const invalid of [
    { proton_density: null },
    { proton_speed: "null" },
    { active: false },
    { time_tag: "2027-01-01T01:02:00Z" },
  ]) {
    assert.deepEqual(
      pairedWind([magnetic], [{ ...plasma, ...invalid }], t),
      [],
    );
  }
  assert.equal(applyWind(snapshot, []), snapshot);
  assert.equal(applyWind(snapshot, [{ t: t - 60 }]), snapshot);
});
test("retain snapshot on NOAA outage", async (t) => {
  const saved = { rows: [{ t: 1, n: 5, v: 450, by: 1, bz: 0 }] };
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.startsWith("https:")) throw Error("offline");
    return { ok: true, json: async () => saved };
  });
  const result = await poll();
  assert.equal(result.snapshot, saved);
  assert.deepEqual(result.wind, []);
});
