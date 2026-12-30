import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import * as m from "../js/physics.js";
import { replay, poll } from "../js/data_loader.js";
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
      url.includes("mag-")
        ? [
            ["time_tag", "bz_gsm", "by_gsm"],
            ["2024-05-10 17:00:00", "0", "2"],
            ["2024-05-10 17:01:00", null, "2"],
          ]
        : [null, { time_tag: "2024-05-10T17:01:00Z", estimated_kp: "0" }],
  }));
  const { field, index } = await poll();
  assert.equal(field.bz, 0);
  assert.equal(index.value, 0);
});
