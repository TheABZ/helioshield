# HelioShield v1.1

[![CI](https://github.com/TheABZ/helioshield/actions/workflows/ci.yml/badge.svg)](https://github.com/TheABZ/helioshield/actions/workflows/ci.yml)
[![NOAA Live Sync](https://github.com/TheABZ/helioshield/actions/workflows/update_space_weather.yml/badge.svg)](https://github.com/TheABZ/helioshield/actions/workflows/update_space_weather.yml)
[![Live site](https://img.shields.io/badge/Live_site-HelioShield-263742)](https://theabz.github.io/helioshield/)
[![MIT License](https://img.shields.io/badge/License-MIT-465864)](LICENSE)
[![Data source](https://img.shields.io/badge/Data-NOAA_SWPC-346080)](https://services.swpc.noaa.gov/)

[NOAA operational alerts](https://www.swpc.noaa.gov/)

Explore how the solar wind changes Earth's magnetic boundary. Compare a modeled dayside distance with geostationary orbit, explore a storm reconstruction or test your own inputs. This educational workbench runs in a browser with no keys, dependencies, backend or build step. Use official forecasts for safety and operations.

## v1.1 Additions & Methodological Notes

- **Helium envelope.** `shue_helium_band` recomputes both r₀ and α at 1.20 P. Five helium nuclei per hundred protons at the same speed add roughly 20% mass. This sensitivity envelope assumes a representative composition. It carries no live helium measurement or statistical confidence level.
- **Signed compression.** `compute_compression_attribution` takes r₀ from (2 nPa, 0 nT) to (P, 0) and then (P, Bz). The two changes sum to the net displacement. Inward motion plots left of zero. Shue's multiplicative form makes the split order-dependent.
- **Peak ghost.** The dashed outline uses the smallest modeled r₀ in the five-minute parametric Gannon replay. It represents a reconstruction.
- **Time provenance.** `observed_at_utc` records the latest shared UTC minute of plasma and IMF. `synced_at_utc` records successful snapshot generation. The browser reports its last poll separately. Older snapshots use the last row time and show unknown sync time. Invalid, missing, regressing or over-90-minute-old wind data leave the last good file intact.
- **Share a scenario.** [Open the example](https://theabz.github.io/helioshield/?mode=sandbox&n=20&v=650&bz=-18&he=1&ghost=1). Copy Scenario Link preserves mode, n, v, bz, by, he, ghost and model (burton or obrien). The link stores model inputs. Live data continue to change.

## Run and reproduce

From the repository root with Python 3.11+ and Node 24 on PATH:

```sh
python -B -m unittest discover -s python
node tests/test_physics.mjs
python -m http.server 8000
```

Open http://localhost:8000/ over HTTP. ES modules and JSON fetches require an HTTP origin. To replace the placeholder locally with a network snapshot run `python -B python/fetch_noaa.py` and reload. Node calls Python directly for parity checks at every replay step under both pressure corrections. No third-party packages are required.

For new deployments, in **Settings → Pages → Build and deployment**, open **Source** and choose **GitHub Actions**. The Pages workflow publishes on main pushes, manual runs and scheduled updates (one target per UTC half hour, subject to GitHub scheduling delays or dropped runs). If the initial push predates activation, rerun its deploy job or wait for a successful refresh. Allow Actions to write repository contents for snapshot commits and deploy to github-pages. The workflow stages only the snapshot for Git and publishes only HTML, CSS, JS and data. Failed requests for required inputs leave the previous site intact.

[NOAA half-hourly schedule](https://github.com/TheABZ/helioshield/actions/workflows/noaa_clock.yml) checks the public snapshot at minutes 03, 13, 23, 33, 43 and 53 UTC. A fresh snapshot synced since the start of the current UTC half hour skips the refresh. Missing, malformed or stale data trigger the same refresh, tests and public verification as a push. **Run workflow** on the clock tests the same decision manually. A skipped refresh means the clock found current data. To audit timing, compare consecutive schedule events, their wind UTC summaries and the published snapshot. GitHub cron is best effort. A browser refresh does not write to GitHub or deploy the site.

## Reading the workbench

- **Live Monitor** starts from a checked-in file. Actions retains up to one day of active RTSW samples. Check the wind and Kp timestamps independently. Wind older than two hours is marked stale. The visible Live Monitor checks immediately on entry and every 30 minutes, catches up after a hidden tab resumes, and retries on reconnect. Refresh Live resets this timer. Each check reads the same-origin snapshot and polls NOAA directly for one-minute RTSW plasma, IMF and Kp with an eight-second timeout. The browser recomputes the models using active samples paired by UTC minute, retaining matching Dst references from the snapshot. Observation time follows the newest matched wind, while pipeline sync refers to the saved GitHub copy. NOAA publication delays and background browser throttling can affect freshness. A blocked request retains existing data. After the app loads, sandbox and replay run locally without NOAA access. An unavailable snapshot selects replay, then sandbox if both files are unavailable. A cold offline visit requires locally served files.
- **What-If Sandbox** applies constant inputs for six hours starting at Dst* = 0. Change the target distance to solve for pressure at the selected Bz. Preset Kp values illustrate scenarios and clear on slider changes. No Kp prediction is inferred from the wind.
- **Gannon 2024 Replay** — Parametric benchmark profile anchored to published May 10–11, 2024 Gannon storm peaks, NOT raw archived DSCOVR telemetry. Five-minute samples interpolate pressure, speed, GSM components and illustrative Kp between chosen UTC knots. Density follows from pressure, Kp is rounded and Bx is assumed zero. The times, field orientation and path between peaks are illustrative. The quiet state is about 400 km/s, 2 nPa, Bz = 0. The stress case reaches 69 nT, 53 cm⁻³ and 53 nPa at separate or overlapping phases, then 1006 km/s on May 12. Kp 9 corresponds to G5. The approximately −412 nT Dst benchmark is context only. It is neither a fitting target nor a sampled series. See [NOAA's event report](https://www.swpc.noaa.gov/news/g5-conditions-observed), [Kyoto Dst](https://wdc.kugi.kyoto-u.ac.jp/dst_realtime/202405/) and [NASA OMNI](https://omniweb.gsfc.nasa.gov/) for independent event data. Index revisions and averaging intervals can change extrema.
- **Impact guide** uses illustrative thresholds. Severe takes precedence at Kp ≥ 8 or modeled Dst ≤ −200 nT, compressed below 8 Rᴇ, unsettled at Kp ≥ 4 or Dst < −30 nT, quiet otherwise. G0 means below storm level and G1–G5 use integer Kp bands 5–9. The rough auroral edge (67 − 2.5 Kp degrees magnetic latitude) ignores local time, viewing conditions and hemisphere asymmetries. No ground current, signal loss or satellite exposure is calculated.
- **Exports** include current JSON or CSV through the selected time. CSV t is UTC Unix seconds, elapsed seconds in sandbox or zero for the seed. obs is a same-minute reference when available. Empty fields mean missing. Live Kp is a separate timestamped reading in JSON. OM indicates alternate pressure coefficients. The display uses 6371 km per Earth radius.

## Equations and scope

Use numerical inputs n in cm⁻³, v in km/s, GSM By and Bz in nT, pressure P in nPa and distances in Earth radii.

1. Proton momentum flux **P = 1.6726 × 10⁻⁶ n v²** requires positive density and speed. Helium omitted. Approximate L1 transit **t = 1.5 × 10⁶ / v / 60** minutes assumes a straight path without shock acceleration or tilt.
2. [Shue et al. (1998), JGR 103, 17691](https://doi.org/10.1029/98JA01103). S = 10.22 + 1.29 tanh[0.184(Bz + 8.14)]. **r₀ = S P^(−1/6.6)**, α = (0.58 − 0.007 Bz)(1 + 0.024 ln P). **r(θ) = r₀ [2/(1 + cos θ)]^α**. Inverse **P = (S/r₀)^6.6**. Plot (x,y) = r(cos θ,sin θ) for |θ| ≤ 150° with equal scales, +X sunward. The axisymmetric, un-aberrated equilibrium boundary cannot capture oscillations, shifts or all extreme behavior. r₀ < 6.6 flags possible dayside GEO crossings. Margin = 100(r₀/6.6 − 1)%. The dotted bow shock uses an illustrative offset of 3.5 Rᴇ and exponent 0.78.
3. [Burton et al. (1975)](https://doi.org/10.1029/JA080i031p04204). **Dst* = Dst − b√P + c**, b = 15.8 nT/√nPa, c = 20 nT. Ey = 10⁻³ v max(0, −Bz) mV/m. **dDst*/dt = F − a Dst***, a = 3.6 × 10⁻⁵ s⁻¹ (τ ≈ 7.72 h), F = −1.5 × 10⁻³ max(0, Ey − 0.5) nT/s. Classical RK4 uses the preceding sample over each interval in steps ≤ 60 s. Dst* starts at zero and restarts after gaps > 15 minutes. [O’Brien & McPherron (2000)](https://doi.org/10.1029/1998JA000437) comparison replaces only b and c with 7.26 and 11. Linear decay, finite history and extreme forcing limit accuracy.
4. [Newell et al. (2007)](https://doi.org/10.1029/2006JA012015). BT = √(By² + Bz²), θc = atan2(By,Bz), **dΦMP/dt = v^(4/3) BT^(2/3) |sin(θc/2)|^(8/3)**. This uncalibrated empirical coupling index uses arbitrary units.

## Data and verification

Relative to [NOAA SWPC services](https://services.swpc.noaa.gov/):

| Quantity | JSON path | Fallback |
| --- | --- | --- |
| IMF | json/rtsw/rtsw_mag_1m.json | products/solar-wind/mag-1-day.json (legacy) |
| Plasma | json/rtsw/rtsw_wind_1m.json | products/solar-wind/plasma-1-day.json and plasma-2-hour.json (legacy) |
| Kp | json/planetary_k_index_1m.json | |
| Dst | products/kyoto-dst.json | json/geospace/geospace_dst_1_hour.json |
| GOES 0.1–0.8 nm flux | json/goes/primary/xrays-1-day.json | |

Malformed samples are skipped. Wind joins require matching UTC minutes. Kp, Dst and X-ray flux are optional. Geospace is a model estimate. The drawer reports √mean((modeled − reference)²) over matched UTC minutes only, without L1 time shifting, interpolation or spin-up exclusion. This is a descriptive comparison and cannot establish forecasting skill.

MIT © 2026 Gabriel Chiazor Unomah. See [LICENSE](LICENSE).
