"""Build a snapshot using UTC minute joins. Preserve prior data on failure."""

import json
from datetime import datetime, timezone
from math import isfinite
from pathlib import Path
from urllib.request import urlopen
from urllib.error import HTTPError

from physics import integrate

ROOT = Path(__file__).resolve().parents[1]
BASE = "https://services.swpc.noaa.gov/"
WIND = "products/solar-wind/"
MAG = WIND + "mag-1-day"
PLASMA = [WIND + "plasma-" + span for span in ("1-day", "2-hour")]
MAG_PATHS = ["json/rtsw/rtsw_mag_1m", MAG]
PLASMA.insert(0, "json/rtsw/rtsw_wind_1m")
KP = "json/planetary_k_index_1m"
DST = ["products/kyoto-dst", "json/geospace/geospace_dst_1_hour"]
XRAY = "json/goes/primary/xrays-1-day"


def parse(data, fields, limits):
    if not isinstance(data, list) or not data:
        return {}
    if isinstance(data[0], list):
        if not all(isinstance(k, str) for k in data[0]):
            return {}
        data = [dict(zip(data[0], r)) for r in data[1:] if isinstance(r, list)]
    result = {}
    for row in data:
        if not isinstance(row, dict):
            continue
        if row.get("active") in (False, "false", "False", 0):
            continue
        if "flux" in fields and row.get("energy") != "0.1-0.8nm":
            continue
        try:
            stamp = datetime.fromisoformat(row["time_tag"].replace("Z", "+00:00"))
            if not stamp.tzinfo:
                stamp = stamp.replace(tzinfo=timezone.utc)
            values = [
                float(next(row[k] for k in names.split("|") if k in row))
                for names in fields
            ]
            if all(
                isfinite(x) and low <= x <= high
                for x, (low, high) in zip(values, limits)
            ):
                result[int(stamp.timestamp()) // 60 * 60] = values
        except (
            KeyError,
            TypeError,
            AttributeError,
            ValueError,
            StopIteration,
            OverflowError,
        ):
            continue
    return result


def read(paths, fields, limits):
    for path in paths:
        try:
            with urlopen(BASE + path + ".json", timeout=15) as response:
                data = json.load(response)
                rows = parse(data, fields, limits)
            if rows:
                if path.startswith("json/rtsw/"):
                    max_time = max(rows)
                    rows = {t: r for t, r in rows.items() if t > max_time - 86400}
                return path, rows
            columns = (
                list(data[0])
                if isinstance(data, list) and data and isinstance(data[0], (list, dict))
                else []
            )
            print(f"::warning::{path}: no valid records, columns {columns[:30]}")
        except (OSError, ValueError, HTTPError) as error:
            print(f"::warning::{path}: {error}")
    return None, {}


def snapshot():
    mag_source, mag = read(MAG_PATHS, ["by_gsm", "bz_gsm"], [(-500, 500)] * 2)
    plasma_source, plasma = read(
        PLASMA,
        ["density|proton_density", "speed|proton_speed"],
        [(0.000001, 1000), (1, 5000)],
    )
    times = sorted(mag.keys() & plasma.keys())
    if not times:
        raise ValueError("No simultaneous valid wind samples")
    kp_source, kp = read([KP], ["estimated_kp|kp_index|kp"], [(0, 9)])
    dst_source, dst = read(DST, ["dst|Dst"], [(-3000, 1000)])
    x_source, flux = read([XRAY], ["flux"], [(0, 1)])
    rows = []
    for t in times:
        n, v = plasma[t]
        by, bz = mag[t]
        rows.append(dict(t=t, n=n, v=v, by=by, bz=bz, obs=dst.get(t, [None])[0]))
    observed = datetime.fromtimestamp(times[-1], timezone.utc).isoformat()
    result = dict(
        observed_at_utc=observed,
        mag_observed_at_utc=observed,
        plasma_observed_at_utc=observed,
        synced_at_utc=datetime.now(timezone.utc).isoformat(timespec="seconds"),
        is_placeholder=False,
        source="NOAA SWPC Snapshot",
        rows=integrate(rows),
        feeds=dict(
            mag=mag_source,
            plasma=plasma_source,
            kp=kp_source,
            dst=dst_source,
            xray=x_source,
        ),
    )
    for name, series in [("kp", kp), ("flux", flux)]:
        if series:
            result[name] = dict(t=max(series), value=series[max(series)][0])
    return result


def refresh(path):
    """Publish only a valid matched snapshot, atomically on the same filesystem."""
    try:
        payload = snapshot()
        latest = payload["rows"][-1]["t"]
        if not -300 <= datetime.now(timezone.utc).timestamp() - latest <= 5400:
            raise ValueError("Wind observations outside freshness window")
        if path.exists():
            old = json.loads(path.read_text())
            if old["rows"][-1]["t"] > latest:
                raise ValueError("Older wind data")
        text = json.dumps(payload, allow_nan=False, indent=2) + "\n"
    except (ValueError, OSError, IndexError, KeyError, TypeError) as error:
        print(f"::warning::Keeping last good snapshot: {error}")
        return False
    temp = path.with_suffix(".tmp")
    temp.write_text(text)
    temp.replace(path)
    return True


if __name__ == "__main__":
    refresh(ROOT / "data/live_snapshot.json")
