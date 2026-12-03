import { ballPath, playState, type Pose } from './timeline';

/** Retro palette (loosely PICO-8-like). */
export const PAL = {
  ink: '#14121f',
  navy: '#1d2b53',
  maroon: '#7e2553',
  grassA: '#4aa84a',
  grassB: '#3d9640',
  line: '#f4f1e8',
  cream: '#fff1e8',
  tan: '#d7c7a0',
  skin: '#ffccaa',
  ball: '#ab5236',
  // Muted crowd with a few bright fans on top, so the stands feel alive without shouting.
  seats: ['#2b3f7a', '#3a2f63', '#7e2553', '#1d2b53', '#5b3b6e', '#8a4b3a', '#2b3f7a'],
  fans: ['#ff004d', '#ffa300', '#ffec27', '#29adff', '#fff1e8'],
};

const DIGITS: Record<string, string[]> = {
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
  '7': ['111', '001', '010', '010', '010'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'],
};

interface Team {
  jersey: string;
  jerseyDark: string;
  helmet: string;
  pants: string;
}
const TEAMS: [Team, Team] = [
  { jersey: '#ff004d', jerseyDark: '#b3003a', helmet: '#ff004d', pants: '#fff1e8' },
  { jersey: '#29adff', jerseyDark: '#1b78c2', helmet: '#29adff', pants: '#fff1e8' },
];

type Ctx = CanvasRenderingContext2D;
const rect = (c: Ctx, x: number, y: number, w: number, h: number, col: string) => {
  c.fillStyle = col;
  c.fillRect(Math.round(x), Math.round(y), w, h);
};

/** Cheap deterministic hash for crowd seats. */
const hash = (x: number, y: number) => {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};

function drawDigits(c: Ctx, text: string, cx: number, y: number, col: string) {
  const w = text.length * 4 - 1;
  let x = Math.round(cx - w / 2);
  for (const ch of text) {
    DIGITS[ch].forEach((row, ry) => {
      for (let rx = 0; rx < 3; rx++) if (row[rx] === '1') rect(c, x + rx, y + ry, 1, 1, col);
    });
    x += 4;
  }
}

export interface SceneGeometry {
  w: number;
  h: number;
  /** Logical y where the page header ends (the scene starts below it). */
  top: number;
}

function drawBackdrop(c: Ctx, g: SceneGeometry, t: number) {
  const { w, h, top } = g;
  const crowdH = 14;
  const wallH = 3;
  const fieldTop = top + crowdH + wallH;

  // Grass: vertical bands every 24px, so yard lines fall on the band edges.
  const cx = Math.round(w / 2);
  for (let x = 0; x < w; x++) {
    const band = Math.floor((x - cx + 12 + 24 * 100) / 24) % 2;
    rect(c, x, fieldTop, 1, h - fieldTop, band ? PAL.grassA : PAL.grassB);
  }
  // Fill above the field too (hidden by the header) so there is never a gap.
  rect(c, 0, 0, w, top, PAL.navy);

  // Yard lines, every band edge, plus dashed half-lines and little hash ticks.
  for (let x = cx - 12 - 24 * 40; x < w + 24; x += 24) {
    if (x >= 0 && x < w) rect(c, x, fieldTop, 1, h - fieldTop, PAL.line);
    const half = x + 12;
    if (half >= 0 && half < w) for (let y = fieldTop + 2; y < h; y += 6) rect(c, half, y, 1, 2, 'rgba(244,241,232,0.55)');
  }
  // Yard numbers, mirrored around midfield.
  for (let k = -4; k <= 4; k++) {
    const n = 50 - 10 * Math.abs(k);
    if (n < 10) continue;
    const x = cx + k * 48 + 12 - 12; // band edges every 24; numbers on every second edge
    if (x < 6 || x > w - 6) continue;
    drawDigits(c, String(n), x, fieldTop + 4, 'rgba(244,241,232,0.8)');
  }

  // Crowd: dim seats, a handful of bright fans, and a few who jump up now and then.
  rect(c, 0, top, w, crowdH, PAL.navy);
  for (let y = 0; y < crowdH; y += 2) {
    for (let x = 0; x < w; x += 2) {
      const base = hash(x, y + top);
      let col = PAL.seats[Math.floor(base * PAL.seats.length)];
      let lift = 0;
      if (hash(x + 91, y + 7) > 0.84) col = PAL.fans[Math.floor(hash(x, y) * PAL.fans.length)];
      const jumping = hash(x + Math.floor(t * 2), y + 3) > 0.965;
      if (jumping) {
        col = PAL.fans[Math.floor(hash(y, x) * PAL.fans.length)];
        lift = -1;
      }
      rect(c, x, top + y + lift + ((y / 2) % 2), 2, 2, col);
    }
  }
  // Padded wall with stripes, then the sideline.
  rect(c, 0, top + crowdH, w, wallH, PAL.maroon);
  for (let x = 0; x < w; x += 8) rect(c, x, top + crowdH + 1, 4, 1, PAL.cream);
  rect(c, 0, fieldTop - 1, w, 1, PAL.line);
}

interface Part {
  x: number;
  y: number;
  w: number;
  h: number;
  col: string;
}

function drawPlayer(c: Ctx, px: number, py: number, dir: 1 | -1, pose: Pose, team: Team, t: number, withBall: boolean) {
  // dx is "forward positive": mirrors automatically when facing left.
  const P = (dx: number, dy: number, w: number, h: number, col: string): Part => ({
    x: dir === 1 ? px + dx : px - dx - w,
    y: py + dy,
    w,
    h,
    col,
  });

  const bob = pose === 'idle' || pose === 'ready' || pose === 'hold' ? (Math.floor(t * 4) % 2 === 0 ? 0 : -1) : 0;
  const jump = pose === 'catch' ? -2 : 0;
  const lift = bob + jump;
  const stance = pose === 'ready' || pose === 'catch' ? 1 : 0;

  const parts: Part[] = [];
  // legs and boots
  parts.push(P(-3 - stance, -8 + lift, 2, 6, team.pants), P(1 + stance, -8 + lift, 2, 6, team.pants));
  parts.push(P(-3 - stance, -2 + lift * 0, 3, 2, PAL.ink), P(1 + stance, -2 + lift * 0, 3, 2, PAL.ink));
  // torso and shoulder pads
  parts.push(P(-3, -15 + lift, 6, 7, team.jersey), P(-4, -15 + lift, 8, 2, team.jerseyDark));
  parts.push(P(-1, -12 + lift, 2, 3, PAL.cream)); // jersey number
  // helmet, stripe, face and mask
  parts.push(P(-2, -21 + lift, 6, 6, team.helmet), P(0, -21 + lift, 1, 3, PAL.cream));
  parts.push(P(2, -18 + lift, 2, 2, PAL.skin), P(4, -19 + lift, 1, 4, PAL.ink));

  // arms by pose
  const arm = (dx: number, dy: number, w: number, h: number) => P(dx, dy + lift, w, h, team.jerseyDark);
  const hand = (dx: number, dy: number) => P(dx, dy + lift, 1, 1, PAL.skin);
  let ballAt: { dx: number; dy: number } | null = null;
  switch (pose) {
    case 'windup':
      parts.push(arm(-5, -19, 2, 5), hand(-5, -20), arm(2, -14, 4, 2)); // throwing arm cocked back and up
      ballAt = { dx: -7, dy: -23 };
      break;
    case 'throw':
      parts.push(arm(2, -18, 5, 2), hand(7, -19), arm(-4, -14, 2, 4));
      break;
    case 'catch':
      parts.push(arm(2, -18, 4, 2), arm(2, -15, 4, 2), hand(6, -18), hand(6, -15));
      break;
    case 'hold':
      parts.push(arm(2, -13, 3, 2), arm(-4, -13, 2, 3));
      ballAt = { dx: 2, dy: -13 };
      break;
    case 'ready':
      parts.push(arm(2, -14, 4, 2), hand(6, -14), arm(-4, -14, 2, 4));
      break;
    default:
      parts.push(arm(-4, -14, 2, 5), arm(3, -14, 2, 5));
  }

  // Outline pass, then fill pass: gives the chunky dark outline of old sprites.
  for (const p of parts) rect(c, p.x - 1, p.y - 1, p.w + 2, p.h + 2, PAL.ink);
  for (const p of parts) rect(c, p.x, p.y, p.w, p.h, p.col);

  // ground shadow
  rect(c, px - 4, py, 9, 1, 'rgba(20,18,31,0.35)');

  if (withBall && ballAt) {
    const bx = dir === 1 ? px + ballAt.dx : px - ballAt.dx - 4;
    drawBall(c, bx, py + ballAt.dy + lift, 0);
  }
}

/** Ball in four rotation frames (flat, tilted, upright, tilted the other way). */
function drawBall(c: Ctx, x: number, y: number, frame: number) {
  const f = ((frame % 4) + 4) % 4;
  c.fillStyle = PAL.ink;
  if (f === 0 || f === 2) {
    const w = f === 0 ? 4 : 3;
    const h = f === 0 ? 3 : 4;
    c.fillRect(Math.round(x) - 1, Math.round(y) - 1, w + 2, h + 2);
    rect(c, x, y, w, h, PAL.ball);
    rect(c, x + (f === 0 ? 1 : 1), y + (f === 0 ? 1 : 1), 1, 1, PAL.cream);
  } else {
    // diagonal: three pixels along the slope
    const s = f === 1 ? 1 : -1;
    const pts = [
      [0, s > 0 ? 2 : 0],
      [1, 1],
      [2, s > 0 ? 0 : 2],
      [3, s > 0 ? 0 : 2],
    ];
    for (const [dx, dy] of pts) rect(c, x + dx - 1, y + dy - 1, 3, 3, PAL.ink);
    for (const [dx, dy] of pts) rect(c, x + dx, y + dy, 1, 1, PAL.ball);
    rect(c, x + 1, y + 1, 1, 1, PAL.cream);
  }
}

/** Where the players stand for a given scene size. */
export function stage(g: SceneGeometry) {
  const feet = Math.max(g.top + 40, Math.round(g.h * 0.34));
  const margin = Math.round(g.w * 0.12);
  const left = Math.max(14, margin);
  const right = Math.min(g.w - 14, g.w - margin);
  // keep a throwable distance on tiny screens
  const mid = g.w / 2;
  const minHalf = 28;
  return {
    feet,
    xs: [Math.min(left, mid - minHalf), Math.max(right, mid + minHalf)] as [number, number],
  };
}

export function drawScene(c: Ctx, g: SceneGeometry, t: number) {
  drawBackdrop(c, g, t);
  const st = playState(t);
  const { feet, xs } = stage(g);
  const dirs: [1 | -1, 1 | -1] = [1, -1];

  const arc = Math.min(15, Math.max(9, Math.abs(xs[1] - xs[0]) * 0.05));
  const handFrom = (i: 0 | 1) => ({ x: xs[i] + dirs[i] * 8, y: feet - 19 });
  const handTo = (i: 0 | 1) => ({ x: xs[i] + dirs[i] * 6, y: feet - 16 });

  for (const i of [0, 1] as const) {
    const holdsBall = st.flight == null && st.holder === i && (st.poses[i] === 'windup' || st.poses[i] === 'hold');
    drawPlayer(c, xs[i], feet, dirs[i], st.poses[i], TEAMS[i], t, holdsBall);
  }

  if (st.flight != null) {
    const from = handFrom(st.thrower);
    const to = handTo((1 - st.thrower) as 0 | 1);
    const p = ballPath(st.flight, from, to, arc);
    // ball shadow on the grass, smaller the higher the ball is
    const height = Math.max(0, feet - p.y - 12);
    const sw = Math.max(2, 5 - Math.round(height / 8));
    rect(c, p.x - sw / 2, feet - 1, sw, 1, 'rgba(20,18,31,0.4)');
    drawBall(c, p.x - 2, p.y - 1, Math.floor(st.flight * 9));
  }
}
