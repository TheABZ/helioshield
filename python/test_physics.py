import json
import math
import unittest
from unittest.mock import patch

import physics as m
import fetch_noaa as f


class Physics(unittest.TestCase):
    def test_quiet(self):
        self.assertAlmostEqual(m.shue(2, 0)[0], 10.25, delta=0.02)

    def test_compression(self):
        self.assertAlmostEqual(m.shue(8, 0)[0], 8.31, delta=0.02)

    def test_inverse(self):
        for p, bz in ((0.1, 20), (2, 0), (53, -30)):
            r, a = m.shue(p, bz)
            self.assertEqual(m.radius(r, a, 0), r)
            self.assertLess(abs(m.needed(r, bz) / p - 1), 1e-6)

    def test_geo(self):
        self.assertLess(m.shue(53, -30)[0], 6.6)

    def test_decay(self):
        self.assertAlmostEqual(1 / m.A, 27778, delta=1)
        self.assertAlmostEqual(m.rk4(-100, 0, 1 / m.A) / -100, math.exp(-1), places=10)

    def test_equilibrium(self):
        self.assertEqual(m.injection(0.5), 0)
        eq = -0.0015 * 4.5 / m.A
        self.assertAlmostEqual(m.rk4(eq, 5, 3600), eq)

    def test_newell(self):
        self.assertEqual(m.model(5, 400, 10, 0)["coupling"], 0)
        self.assertAlmostEqual(
            m.model(5, 400, -10, 0)["coupling"], 400 ** (4 / 3) * 10 ** (2 / 3)
        )

    def test_scaling(self):
        p = m.pressure(5, 400)
        self.assertEqual(m.pressure(5, 800), 4 * p)
        self.assertEqual(m.pressure(10, 400), 2 * p)

    def test_invalid(self):
        for value in (0, -1, math.inf, math.nan):
            self.assertRaises(ValueError, m.pressure, 5, value)
            self.assertRaises(ValueError, m.shue, value, 0)
            self.assertRaises(ValueError, m.needed, value, 0)

    def test_coefficients(self):
        self.assertAlmostEqual(m.correction(4), 11.6)
        self.assertAlmostEqual(m.correction(4, True), 3.52)

    def test_schema(self):
        data = json.loads((f.ROOT / "data/live_snapshot.json").read_text())
        self.assertTrue(data["source"])
        self.assertTrue(data["rows"])
        last = -1
        for r in data["rows"]:
            self.assertGreater(r["t"], last)
            last = r["t"]
            self.assertGreater(r["n"], 0)
            self.assertGreater(r["v"], 0)
            for k in ["n", "v", "by", "bz"]:
                self.assertTrue(math.isfinite(r[k]))
            if not data.get("placeholder"):
                self.assertAlmostEqual(
                    r["r0"], m.shue(m.pressure(r["n"], r["v"]), r["bz"])[0]
                )
                self.assertTrue(math.isfinite(r["dst"]))

    def test_ingestion(self):
        t = "2024-05-10 17:00:00"
        data = [
            ["time_tag", "by_gsm", "bz_gsm"],
            [t, "2", "-3"],
            [t, None, 0],
            [t, 1, "nan"],
            [],
            None,
        ]
        mag = f.parse(data, ["by_gsm", "bz_gsm"], [(-500, 500)] * 2)
        self.assertEqual(list(mag.values()), [[2, -3]])
        stamp = next(iter(mag))
        feeds = [
            (f.MAG, mag),
            (f.PLASMA[1], {stamp: [5, 400]}),
            (None, {}),
            (f.DST[0], {stamp: [-12]}),
            (None, {}),
        ]
        with patch.object(f, "read", side_effect=feeds):
            result = f.snapshot()
            self.assertEqual(result["rows"][0]["obs"], -12)
            self.assertEqual(result["observed_at_utc"], "2024-05-10T17:00:00+00:00")
            self.assertFalse(result["is_placeholder"])
            self.assertTrue(result["synced_at_utc"].endswith("+00:00"))
            self.assertAlmostEqual(result["rows"][0]["ey"], 1.2)
            json.dumps(result, allow_nan=False)

    def test_active_wind(self):
        row = dict(
            time_tag="2026-12-30T12:07:00Z", proton_density=1.89, proton_speed=612.2
        )
        rows = [dict(row, active=True), dict(row, active=False, proton_speed=400)]
        values = f.parse(
            rows,
            ["density|proton_density", "speed|proton_speed"],
            [(0, 1000), (1, 5000)],
        )
        self.assertEqual(list(values.values()), [[1.89, 612.2]])

    def test_no_valid_wind(self):
        with patch.object(f, "read", return_value=(None, {})):
            self.assertRaises(ValueError, f.snapshot)

    def test_helium(self):
        band = m.shue_helium_band(2, 0)
        self.assertLess(band["r_0_high"], band["r_0_base"])
        self.assertAlmostEqual(band["r_0_high"], 9.97, delta=0.02)
        self.assertEqual(band["alpha_high"], m.shue(2.4, 0)[1])
        self.assertNotEqual(band["alpha_high"], band["alpha_base"])

    def test_no_helium(self):
        b = m.shue_helium_band(2, 0, 0)
        self.assertEqual(b["r_0_high"], b["r_0_base"])
        self.assertEqual(b["alpha_high"], b["alpha_base"])

    def test_split(self):
        for p, z in [(2, 0), (25, -15), (15, 10)]:
            d = m.compute_compression_attribution(p, z)
            self.assertLess(
                abs(d["delta_pressure"] + d["delta_bz"] - d["delta_total"]), 1e-9
            )
        self.assertLess(d["delta_pressure"], 0)
        self.assertGreater(d["delta_bz"], 0)

    def test_quiet_identity(self):
        d = m.compute_compression_attribution(2, 0)
        for k in ("delta_pressure", "delta_bz", "delta_total"):
            self.assertEqual(d[k], 0)

    def test_preserve(self):
        from tempfile import TemporaryDirectory
        from pathlib import Path

        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "snapshot.json"
            original = (f.ROOT / "data/live_snapshot.json").read_bytes()
            path.write_bytes(original)
            with patch.object(f, "read", return_value=(None, {})), patch(
                "builtins.print"
            ) as warning:
                self.assertFalse(f.refresh(path))
                self.assertIn("Keeping last good", warning.call_args.args[0])
            self.assertEqual(path.read_bytes(), original)

    def test_header_mapping(self):
        t = "2024-05-10 17:00:00"
        data = [["speed", "time_tag", "density"], [400, t, "5"]]
        data.extend([[400, t, bad] for bad in [None, "null", "", "bad", "inf"]])
        data.append([400, t])
        self.assertEqual(
            list(f.parse(data, ["density", "speed"], [(0, 100), (1, 2000)]).values()),
            [[5, 400]],
        )

    def test_nonfinite(self):
        for x in [math.nan, math.inf, -math.inf]:
            self.assertRaises(ValueError, m.model, 5, 400, x, 0)
            self.assertRaises(ValueError, m.model, 5, 400, 0, x)
            self.assertRaises(ValueError, m.rk4, 1, 2, x)
        self.assertRaises(ValueError, m.radius, 10, 0.5, math.pi)
        self.assertEqual(m.model(5, 400, 5, 0)["ey"], 0)
        self.assertEqual(m.model(5, 400, -5, 0)["ey"], 2)
