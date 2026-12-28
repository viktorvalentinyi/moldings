// Random, well-spread viewing directions for the final 6-angle check.
//
// Base set = the 6 octahedron axes (±X, ±Y, ±Z). Rotating that set by a random 3D
// rotation gives a fresh random orientation every run while every pair of views stays
// ~90° apart (minimum pairwise separation is enforced after a small jitter). Elevations
// are naturally mixed: one view looks from above, one from below, four from the sides.

import { createRng } from "./util.mjs";

const BASE_DIRECTIONS = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

function normalize(v) {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-9) return [0, 0, 1];
  return [v[0] / len, v[1] / len, v[2] / len];
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function rotateByQuaternion(v, q) {
  const [x, y, z] = v;
  const [qx, qy, qz, qw] = q;
  // v' = v + 2*q_vec x (q_vec x v + q_w v)
  const ix = qw * x + qy * z - qz * y;
  const iy = qw * y + qz * x - qx * z;
  const iz = qw * z + qx * y - qy * x;
  const iw = -qx * x - qy * y - qz * z;
  return normalize([
    ix * qw + iw * -qx + iy * -qz - iz * -qy,
    iy * qw + iw * -qy + iz * -qx - ix * -qz,
    iz * qw + iw * -qz + ix * -qy - iy * -qx,
  ]);
}

/** Uniform random rotation (Shoemake) as quaternion [x, y, z, w]. */
function randomQuaternion(rng) {
  const u1 = rng();
  const u2 = rng() * Math.PI * 2;
  const u3 = rng() * Math.PI * 2;
  const a = Math.sqrt(1 - u1);
  const b = Math.sqrt(u1);
  return [a * Math.sin(u2), a * Math.cos(u2), b * Math.sin(u3), b * Math.cos(u3)];
}

export function angleBetweenDeg(a, b) {
  return (Math.acos(Math.max(-1, Math.min(1, dot(normalize(a), normalize(b))))) * 180) / Math.PI;
}

export function directionToSpherical(direction) {
  const [x, y, z] = normalize(direction);
  const elevationDeg = (Math.asin(Math.max(-1, Math.min(1, y))) * 180) / Math.PI;
  let azimuthDeg = (Math.atan2(x, z) * 180) / Math.PI;
  if (azimuthDeg < 0) azimuthDeg += 360;
  return { azimuthDeg, elevationDeg };
}

/**
 * Generate `count` viewing directions (default 6) with pairwise separation >=
 * `minSepDeg` (default 45°).
 *
 * When count == 6 we rotate the octahedron axes: guaranteed >= 90° separation before
 * jitter. For other counts we sample uniform random directions and greedily maximise
 * the minimum separation, retrying until the constraint is met.
 */
export function generateSpreadDirections({ count = 6, minSepDeg = 45, seed } = {}) {
  const rng = createRng(seed ?? Date.now());
  let directions;

  if (count === 6) {
    const q = randomQuaternion(rng);
    directions = BASE_DIRECTIONS.map((base) => rotateByQuaternion(base, q));
    // Tiny jitter so views are not perfectly orthogonal, reverted whenever it would
    // break the minimum separation constraint.
    const jittered = directions.map((dir) => {
      const jitter = [
        (rng() - 0.5) * 0.22,
        (rng() - 0.5) * 0.22,
        (rng() - 0.5) * 0.22,
      ];
      return normalize([dir[0] + jitter[0], dir[1] + jitter[1], dir[2] + jitter[2]]);
    });
    directions = satisfiesSeparation(jittered, minSepDeg) ? jittered : directions;
  } else {
    directions = sampleGreedy(rng, count, minSepDeg);
  }

  if (!satisfiesSeparation(directions, minSepDeg)) {
    throw new Error(
      `could not find ${count} directions with >= ${minSepDeg}° separation`,
    );
  }

  return directions.map((direction, index) => {
    const { azimuthDeg, elevationDeg } = directionToSpherical(direction);
    return {
      index,
      direction,
      azimuthDeg: round1(azimuthDeg),
      elevationDeg: round1(elevationDeg),
    };
  });
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

export function minPairwiseSeparationDeg(directions) {
  let min = 180;
  for (let i = 0; i < directions.length; i += 1) {
    for (let j = i + 1; j < directions.length; j += 1) {
      min = Math.min(min, angleBetweenDeg(directions[i], directions[j]));
    }
  }
  return min;
}

function satisfiesSeparation(directions, minSepDeg) {
  return minPairwiseSeparationDeg(directions) >= minSepDeg - 1e-6;
}

/** Uniform random direction on the sphere. */
function randomDirection(rng) {
  const z = 2 * rng() - 1;
  const angle = 2 * Math.PI * rng();
  const r = Math.sqrt(Math.max(0, 1 - z * z));
  return [r * Math.cos(angle), z, r * Math.sin(angle)];
}

/** Farthest-point sampling: each new direction maximises the minimum distance to existing ones. */
function sampleGreedy(rng, count, minSepDeg) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const chosen = [randomDirection(rng)];
    const candidates = Array.from({ length: 400 }, () => randomDirection(rng));
    while (chosen.length < count) {
      let best = null;
      let bestMin = -1;
      for (const candidate of candidates) {
        let min = 180;
        for (const existing of chosen) min = Math.min(min, angleBetweenDeg(candidate, existing));
        if (min > bestMin) {
          bestMin = min;
          best = candidate;
        }
      }
      if (!best) break;
      chosen.push(best);
    }
    if (chosen.length === count && satisfiesSeparation(chosen, minSepDeg)) return chosen;
  }
  return [];
}

export { normalize as normalizeDirection, dot as dotDirection, cross as crossDirection };
