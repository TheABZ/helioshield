"""Units: seconds, km/s, cm^-3, nPa, nT and Earth radii."""

from math import atan2, cos, hypot, isfinite, log, sin, sqrt, tanh

A = 3.6e-5
GEO = 6.6


def positive(x):
    if finite(x) <= 0:
        raise ValueError("Expected finite positive input")
    return x


def pressure(n, v):
    return positive(1.6726e-6 * positive(n) * positive(v) ** 2)


def nose(bz):
    return 10.22 + 1.29 * tanh(0.184 * (finite(bz) + 8.14))


def needed(r, bz):
    return (nose(bz) / positive(r)) ** 6.6


def shue(p, bz):
    return (
        nose(bz) * positive(p) ** (-1 / 6.6),
        (0.58 - 0.007 * bz) * (1 + 0.024 * log(p)),
    )


def radius(r0, alpha, theta):
    if abs(finite(theta)) > 5 * 3.141592653589793 / 6:
        raise ValueError("Outside plot domain")
    return positive(r0) * (2 / (1 + cos(theta))) ** finite(alpha)


def correction(p, alternate=False):
    b, c = (7.26, 11) if alternate else (15.8, 20)
    return b * sqrt(positive(p)) - c


def injection(ey):
    return -0.0015 * (ey - 0.5) if finite(ey) > 0.5 else 0


def rk4(star, ey, seconds):
    """Piecewise constant forcing, steps of at most one minute."""

    finite(star)
    finite(ey)
    if finite(seconds) < 0:
        raise ValueError("Negative time")

    def rate(x):
        return injection(ey) - A * x

    while seconds > 0:
        h = min(seconds, 60)
        k1 = rate(star)
        k2 = rate(star + h * k1 / 2)
        k3 = rate(star + h * k2 / 2)
        k4 = rate(star + h * k3)
        star += h * (k1 + 2 * k2 + 2 * k3 + k4) / 6
        seconds -= h
    return star


def model(n, v, bz, by):
    finite(by)
    p = pressure(n, v)
    r0, alpha = shue(p, bz)
    coupling = (
        v ** (4 / 3) * hypot(by, bz) ** (2 / 3) * abs(sin(atan2(by, bz) / 2)) ** (8 / 3)
    )
    return dict(
        p=p,
        r0=r0,
        alpha=alpha,
        inside=r0 < GEO,
        ey=v * max(0, -bz) * 0.001,
        coupling=coupling,
        minutes=1.5e6 / v / 60,
    )


def integrate(rows, alternate=False):
    star = 0
    previous = None
    for row in rows:
        finite(row["t"])
        row.update(model(*(row[k] for k in ("n", "v", "bz", "by"))))
        dt = row["t"] - previous["t"] if previous else 0
        if dt > 900:
            star = 0
        elif previous:
            star = rk4(star, previous["ey"], dt)
        row.update(star=star, dst=star + correction(row["p"], alternate))
        previous = row
    return rows


def finite(x):
    if type(x) not in (int, float) or not isfinite(x):
        raise ValueError("Expected finite number")
    return x


def shue_helium_band(p_dyn_proton, b_z, alpha_boost=0.20):
    if finite(alpha_boost) < 0:
        raise ValueError("Negative mass boost")
    r, a = shue(p_dyn_proton, b_z)
    high, exponent = shue(p_dyn_proton * (1 + alpha_boost), b_z)
    return dict(
        r_0_base=r, alpha_base=a, r_0_high=high, alpha_high=exponent, delta_r0=high - r
    )


def compute_compression_attribution(p_dyn, b_z, p0=2.0, bz0=0.0):
    base = shue(p0, bz0)[0]
    pressure_only = shue(p_dyn, bz0)[0]
    active = shue(p_dyn, b_z)[0]
    return dict(
        r0_base=base,
        r0_pressure_only=pressure_only,
        r0_active=active,
        delta_pressure=pressure_only - base,
        delta_bz=active - pressure_only,
        delta_total=active - base,
    )
