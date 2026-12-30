import { shue, radius, GEO } from "./physics.js";
const ink = "#17242c",
  orange = "#c84616",
  blue = "#347599",
  gray = "#84949c";
function setup(canvas) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    d = window.devicePixelRatio || 1;
  canvas.width = w * d;
  canvas.height = h * d;
  const c = canvas.getContext("2d");
  c.scale(d, d);
  c.font = "11px monospace";
  return { c, w, h };
}
function line(c, points, color, width = 1, dash = []) {
  c.beginPath();
  for (const [x, y] of points) c.lineTo(x, y);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.setLineDash(dash);
  c.stroke();
}
export function diagram(canvas, s, zoom, band, ghost) {
  const { c, w, h } = setup(canvas),
    u = Math.min(w / 36, h / 26) * zoom,
    X = w * 0.48,
    Y = h / 2;
  const point = (x, y) => [X + x * u, Y - y * u];
  const label = (text, x, y, color = ink) => {
    c.fillStyle = color;
    c.fillText(text, x, y);
  };
  for (let i = -100; i <= 100; i += 5) {
    const [x, y] = point(i, i);
    line(
      c,
      [
        [x, 0],
        [x, h],
      ],
      i ? "#e8ebe8" : "#bdc7c8",
    );
    line(
      c,
      [
        [0, y],
        [w, y],
      ],
      i ? "#e8ebe8" : "#bdc7c8",
    );
    if (i && i % 10 === 0) {
      label(i, x - 6, Y + 14, gray);
      label(i, X + 5, y - 4, gray);
    }
  }
  function ring(r, color, dash = [], fill = false) {
    c.beginPath();
    c.arc(X, Y, r * u, 0, 2 * Math.PI);
    c.setLineDash(dash);
    c.strokeStyle = color;
    c.lineWidth = 1.4;
    c.stroke();
    if (fill) {
      c.fillStyle = color;
      c.fill();
    }
  }
  ring(GEO, blue, [5, 4]);
  ring(1, ink, [], true);
  c.beginPath();
  c.arc(X, Y, u * 0.92, -Math.PI / 2, Math.PI / 2);
  c.fillStyle = "#b6d6df";
  c.fill();
  const curve = (r, a) => {
    const pts = [];
    for (let i = -300; i <= 300; i++) {
      const t = (i * Math.PI) / 360,
        d = radius(r, a, t);
      pts.push([...point(d * Math.cos(t), d * Math.sin(t)), d]);
    }
    return pts;
  };
  line(c, curve(...shue(2, 0)), gray, 1.8, [6, 5]);
  line(c, curve(s.r0 + 3.5, 0.78), "#9e8b77", 1.6, [2, 4]);
  const pts = curve(s.r0, s.alpha);
  if (band) {
    const high = curve(band.r_0_high, band.alpha_high);
    c.beginPath();
    for (const [x, y] of [...pts, ...high.slice().reverse()]) c.lineTo(x, y);
    c.closePath();
    c.fillStyle = "rgba(52,117,153,.23)";
    c.fill();
    line(c, high, blue, 1);
  }
  if (ghost) line(c, curve(ghost.r0, ghost.alpha), "#877685", 1.6, [4, 5]);
  line(c, pts, ink, 2.8);
  line(
    c,
    pts.filter((p) => p[2] < GEO),
    orange,
    4,
  );
  const nose = X + s.r0 * u;
  line(
    c,
    [
      [X + u, Y],
      [nose, Y],
    ],
    orange,
    1.6,
  );
  c.fillStyle = orange;
  c.beginPath();
  c.arc(nose, Y, 4, 0, 7);
  c.fill();
  label(s.r0.toFixed(2) + " Rᴇ", X + u + 4, Y - 9, orange);
  label("Earth", X - 18, Y + u + 16);
  label("GEO", X - 11, Y - GEO * u - 7, blue);
  label("+Y", X + 6, 16);
  label("+X", w - 24, Y - 6);
  label("Bow shock · schematic", 12, h - 12, "#806d58");
  label("SUN", w - 76, 24);
  line(
    c,
    [
      [w - 50, 20],
      [w - 14, 20],
      [w - 21, 15],
      [w - 14, 20],
      [w - 21, 25],
    ],
    ink,
    1.5,
  );
}
export function chart(canvas, rows, key, compare = false) {
  const { c, w, h } = setup(canvas),
    values = rows.map((r) => r[key]);
  if (compare) values.push(...rows.map((r) => r.obs).filter(Number.isFinite));
  const lo = Math.min(...values),
    hi = Math.max(...values);
  const x = (r) =>
    rows.length === 1
      ? w / 2
      : 6 + ((w - 12) * (r.t - rows[0].t)) / (rows.at(-1).t - rows[0].t);
  const y = (v) => (hi === lo ? h / 2 : 10 + ((h - 20) * (hi - v)) / (hi - lo));
  line(
    c,
    [
      [0, h / 2],
      [w, h / 2],
    ],
    "#dde2de",
  );
  let prev;
  for (const r of rows) {
    const p = [x(r), y(r[key])];
    if (prev && r.t - prev.t <= 900) line(c, [prev.p, p], ink, 1.7);
    else {
      c.fillStyle = ink;
      c.fillRect(p[0] - 2, p[1] - 2, 4, 4);
    }
    prev = { t: r.t, p };
    if (compare && Number.isFinite(r.obs)) {
      c.fillStyle = orange;
      c.fillRect(x(r) - 3, y(r.obs) - 3, 6, 6);
    }
  }
  if (compare) {
    c.fillStyle = blue;
    c.fillText(hi.toFixed(1), 4, 12);
    c.fillText(lo.toFixed(1), 4, h - 3);
  }
}
