const { tanh, cos, sin, atan2, hypot, log, sqrt, abs, max, min } = Math;
export const A = 3.6e-5,
  GEO = 6.6;
function positive(x) {
  if (!Number.isFinite(x) || x <= 0)
    throw new RangeError("Expected finite positive input");
  return x;
}
export const pressure = (n, v) =>
  positive(1.6726e-6 * positive(n) * positive(v) ** 2);
const nose = (bz) => 10.22 + 1.29 * tanh(0.184 * (finite(bz) + 8.14));
export const needed = (r, bz) => (nose(bz) / positive(r)) ** 6.6;
export const shue = (p, bz) => [
  nose(bz) * positive(p) ** (-1 / 6.6),
  (0.58 - 0.007 * bz) * (1 + 0.024 * log(p)),
];
export const radius = (r0, alpha, theta) => {
  if (abs(finite(theta)) > (5 * Math.PI) / 6)
    throw new RangeError("Outside plot domain");
  return positive(r0) * (2 / (1 + cos(theta))) ** finite(alpha);
};
export const correction = (p, alternate = false) =>
  (alternate ? 7.26 : 15.8) * sqrt(positive(p)) - (alternate ? 11 : 20);
export const injection = (ey) => (finite(ey) > 0.5 ? -0.0015 * (ey - 0.5) : 0);
export function rk4(star, ey, seconds) {
  finite(star);
  finite(ey);
  if (finite(seconds) < 0) throw new RangeError("Negative time");
  const rate = (x) => injection(ey) - A * x;
  while (seconds > 0) {
    const h = min(seconds, 60),
      k1 = rate(star),
      k2 = rate(star + (h * k1) / 2),
      k3 = rate(star + (h * k2) / 2),
      k4 = rate(star + h * k3);
    star += (h * (k1 + 2 * k2 + 2 * k3 + k4)) / 6;
    seconds -= h;
  }
  return star;
}
export function model(n, v, bz, by) {
  finite(by);
  const p = pressure(n, v),
    [r0, alpha] = shue(p, bz);
  const coupling =
    v ** (4 / 3) *
    hypot(by, bz) ** (2 / 3) *
    abs(sin(atan2(by, bz) / 2)) ** (8 / 3);
  return {
    p,
    r0,
    alpha,
    inside: r0 < GEO,
    ey: v * max(0, -bz) * 0.001,
    coupling,
    minutes: 1.5e6 / v / 60,
  };
}
export function integrate(rows, alternate = false) {
  let star = 0,
    previous;
  return rows.map((row) => {
    const { n, v, bz, by, t } = row,
      state = model(n, v, bz, by);
    finite(t);
    if (previous) {
      const dt = t - previous.t;
      star = dt > 900 ? 0 : rk4(star, previous.ey, dt);
    }
    previous = {
      ...row,
      ...state,
      star,
      dst: star + correction(state.p, alternate),
    };
    return previous;
  });
}

function finite(x) {
  if (!Number.isFinite(x)) throw new RangeError("Expected finite number");
  return x;
}
export function shue_helium_band(p_dyn_proton, b_z, alpha_boost = 0.2) {
  if (finite(alpha_boost) < 0) throw new RangeError("Negative mass boost");
  const [r_0_base, alpha_base] = shue(p_dyn_proton, b_z);
  const [r_0_high, alpha_high] = shue(p_dyn_proton * (1 + alpha_boost), b_z);
  return {
    r_0_base,
    alpha_base,
    r_0_high,
    alpha_high,
    delta_r0: r_0_high - r_0_base,
  };
}
export function compute_compression_attribution(p_dyn, b_z, p0 = 2, bz0 = 0) {
  const [r0_base] = shue(p0, bz0),
    [r0_pressure_only] = shue(p_dyn, bz0),
    [r0_active] = shue(p_dyn, b_z);
  return {
    r0_base,
    r0_pressure_only,
    r0_active,
    delta_pressure: r0_pressure_only - r0_base,
    delta_bz: r0_active - r0_pressure_only,
    delta_total: r0_active - r0_base,
  };
}
