/**
 * Pure timing for the pass play. Two players throw the ball back and forth forever.
 * One "segment" is one throw: wind up, release, flight, catch. Roles swap every segment.
 */
export const SEGMENT = 2.8; // seconds per throw
export const WINDUP_END = 0.7;
export const RELEASE = 0.85;
export const FLIGHT = 1.2;
export const CATCH_START = 1.6;
export const LAND = RELEASE + FLIGHT; // 2.05

export type Pose = 'idle' | 'ready' | 'windup' | 'throw' | 'catch' | 'hold';

export interface PlayState {
  /** 0 = left player throws, 1 = right player throws. */
  thrower: 0 | 1;
  poses: [Pose, Pose];
  /** Ball progress along its flight 0..1, or null when it is in a player's hands. */
  flight: number | null;
  /** Who holds the ball when it is not flying. */
  holder: 0 | 1;
  /** Seconds into the current segment. */
  local: number;
}

export function playState(t: number): PlayState {
  const seg = Math.floor(t / SEGMENT);
  const local = t - seg * SEGMENT;
  const thrower = (seg % 2) as 0 | 1;
  const receiver = (1 - thrower) as 0 | 1;
  const poses: [Pose, Pose] = ['idle', 'idle'];

  let flight: number | null = null;
  let holder: 0 | 1 = thrower;

  if (local < WINDUP_END) {
    poses[thrower] = 'windup';
    poses[receiver] = 'ready';
  } else if (local < RELEASE) {
    poses[thrower] = 'throw';
    poses[receiver] = 'ready';
  } else if (local < LAND) {
    flight = (local - RELEASE) / FLIGHT;
    poses[thrower] = 'throw';
    poses[receiver] = local >= CATCH_START ? 'catch' : 'ready';
    holder = receiver;
  } else {
    poses[thrower] = 'idle';
    poses[receiver] = 'hold';
    holder = receiver;
  }
  // The throwing arm stays out briefly after release, then relaxes.
  if (local >= RELEASE + 0.3 && local < LAND) poses[thrower] = 'idle';
  return { thrower, poses, flight, holder, local };
}

/** Ball position along its arc between two hands, with a parabolic rise. */
export function ballPath(u: number, from: { x: number; y: number }, to: { x: number; y: number }, arc: number) {
  return { x: from.x + (to.x - from.x) * u, y: from.y + (to.y - from.y) * u - arc * 4 * u * (1 - u) };
}
