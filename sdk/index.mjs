// Moldings SDK — thin, composable helpers on top of Three.js r187.
//
// Import from agent code with the bare specifier:
//
//   import {
//     roundedBox, lathe, tube, extrudeProfile, cylinder, sphere, torus, capsule,
//     mesh, group, material,
//     placeOn, snapToFloor, centerOn, stack, mirror, radialArray, linearArray,
//     bounds, measure, validateScene,
//   } from "moldings/sdk";
//
// Everything returns ordinary THREE geometries / objects — raw Three.js still works
// anywhere. The SDK exists to give coding models a higher quality floor: smooth
// segment defaults, rounded/beveled forms, exact placement helpers and a quick
// validation pass so parts fit together without eyeballing numbers.

import * as THREE from "three";

// ── small helpers ───────────────────────────────────────────────────────────

const TAU = Math.PI * 2;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function toVec2(point) {
  return point && point.isVector2 ? point : new THREE.Vector2(Number(point[0]), Number(point[1]));
}

function toVec3(point) {
  return point && point.isVector3
    ? point
    : new THREE.Vector3(Number(point[0]), Number(point[1]), Number(point[2]));
}

function roundedRectShape(width, height, radius) {
  const w = Math.max(1e-4, width);
  const h = Math.max(1e-4, height);
  const r = clamp(radius, 0, Math.min(w, h) / 2 - 1e-5);
  const x = -w / 2;
  const y = -h / 2;
  const shape = new THREE.Shape();
  if (r <= 1e-6) {
    shape.moveTo(x, y);
    shape.lineTo(x + w, y);
    shape.lineTo(x + w, y + h);
    shape.lineTo(x, y + h);
    shape.closePath();
    return shape;
  }
  shape.moveTo(x + r, y);
  shape.lineTo(x + w - r, y);
  shape.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  shape.lineTo(x + w, y + h - r);
  shape.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  shape.lineTo(x + r, y + h);
  shape.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  shape.lineTo(x, y + r);
  shape.absarc(x + r, y + r, r, Math.PI, (3 * Math.PI) / 2, false);
  shape.closePath();
  return shape;
}

function centerGeometryZ(geometry, depth) {
  geometry.translate(0, 0, -depth / 2);
  geometry.computeVertexNormals();
  return geometry;
}

// ── geometry builders (return THREE.BufferGeometry) ────────────────────────

/**
 * Soft/rounded box centred at the origin. Rounded vertical edges (radius) plus an
 * optional bevel on front/back edges. Great default hard-surface primitive.
 */
export function roundedBox({
  width = 1,
  height = 1,
  depth = 1,
  radius = 0.1,
  bevel = 0.02,
  segments = 8,
} = {}) {
  const w = Math.max(1e-4, Number(width));
  const h = Math.max(1e-4, Number(height));
  const d = Math.max(1e-4, Number(depth));
  const r = clamp(Number(radius), 0, Math.min(w, h) / 2 - 1e-4);
  const b = clamp(Number(bevel), 0, Math.min(r > 0 ? r : 0.02, d / 2 - 1e-4));
  const innerDepth = Math.max(1e-4, d - 2 * b);
  // ExtrudeGeometry expands the outline outward by bevelSize; pre-shrink the shape so
  // the final bounds are exactly width x height x depth.
  const shape = roundedRectShape(w - 2 * b, h - 2 * b, Math.max(0, r - b));
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    steps: 1,
    curveSegments: Math.max(2, Math.trunc(segments)),
    bevelEnabled: b > 1e-6,
    bevelSegments: 3,
    bevelSize: b,
    bevelThickness: b,
  });
  return centerGeometryZ(geometry, innerDepth);
}

/**
 * Extrude a 2D closed outline ([[x,y], ...]) along Z with optional bevel; centred
 * on z = 0. Optional holes = array of outlines. This is the general "profile" tool
 * for custom silhouettes, gears, plaques, brackets, blades, etc.
 */
export function extrudeProfile({
  points,
  depth = 0.2,
  bevel = 0.02,
  curveSegments = 24,
  holes = [],
} = {}) {
  if (!Array.isArray(points) || points.length < 3) {
    throw new Error("extrudeProfile: points must be an array with at least 3 [x, y] points");
  }
  const shape = new THREE.Shape();
  points.forEach((point, index) => {
    const [x, y] = toVec2(point).toArray();
    if (index === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  for (const hole of holes ?? []) {
    if (!Array.isArray(hole) || hole.length < 3) continue;
    const path = new THREE.Path();
    hole.forEach((point, index) => {
      const [x, y] = toVec2(point).toArray();
      if (index === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    });
    path.closePath();
    shape.holes.push(path);
  }
  const d = Math.max(1e-4, Number(depth));
  const b = clamp(Number(bevel), 0, d / 2 - 1e-4);
  const innerDepth = Math.max(1e-4, d - 2 * b);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    steps: 1,
    curveSegments: Math.max(2, Math.trunc(curveSegments)),
    bevelEnabled: b > 1e-6,
    bevelSegments: 3,
    bevelSize: b,
    bevelThickness: b,
  });
  centerGeometryZ(geometry, innerDepth);
  // ExtrudeGeometry's bevel grows the outline outward by bevelSize; rescale XY to the
  // exact requested outline bounds so dimensions stay predictable to the millimetre.
  if (b > 1e-6) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const point of points) {
      const [x, y] = toVec2(point).toArray();
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    geometry.computeBoundingBox();
    const bb = geometry.boundingBox;
    const actualW = bb.max.x - bb.min.x;
    const actualH = bb.max.y - bb.min.y;
    const targetW = maxX - minX;
    const targetH = maxY - minY;
    if (actualW > 1e-9 && actualH > 1e-9 && targetW > 1e-9 && targetH > 1e-9) {
      const sx = targetW / actualW;
      const sy = targetH / actualH;
      geometry.translate(-bb.min.x, -bb.min.y, 0);
      geometry.scale(sx, sy, 1);
      geometry.translate(minX, minY, 0);
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      geometry.computeVertexNormals();
    }
  }
  return geometry;
}

/**
 * Revolve a profile ([[radius, y], ...]) around Y. High default segment count —
 * ideal for vases, columns, bottles, lamp bodies, chess pieces, wheels.
 */
export function lathe({
  points,
  segments = 48,
  phiStart = 0,
  phiLength = TAU,
} = {}) {
  if (!Array.isArray(points) || points.length < 2) {
    throw new Error("lathe: points must be an array of at least 2 [radius, y] pairs");
  }
  const profile = points.map((point) => {
    if (point && point.isVector2) return point.clone();
    return new THREE.Vector2(Math.max(0, Number(point[0])), Number(point[1]));
  });
  const geometry = new THREE.LatheGeometry(
    profile,
    Math.max(8, Math.trunc(segments)),
    phiStart,
    phiLength,
  );
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Sweep a circular tube along a 3D path ([[x,y,z], ...] or a THREE.Curve).
 * Good for handles, pipes, cables, tails, branches, hoses.
 */
export function tube({
  points,
  radius = 0.05,
  tubularSegments,
  radialSegments = 16,
  closed = false,
  curveType = "centripetal",
} = {}) {
  let curve;
  if (points && typeof points.getPointAt === "function") {
    curve = points;
  } else if (Array.isArray(points) && points.length >= 2) {
    curve = new THREE.CatmullRomCurve3(points.map(toVec3), closed, curveType);
  } else {
    throw new Error("tube: points must be an array of >= 2 [x,y,z] points or a THREE.Curve");
  }
  const segments = Math.max(4, Math.trunc(tubularSegments ?? Math.max(24, (points.length ?? 8) * 10)));
  return new THREE.TubeGeometry(
    curve,
    segments,
    Math.max(1e-4, Number(radius)),
    Math.max(3, Math.trunc(radialSegments)),
    closed,
  );
}

/** Smooth-default cylinder centred on the origin, axis Y. */
export function cylinder({
  radiusTop = 0.5,
  radiusBottom = 0.5,
  height = 1,
  segments = 32,
  openEnded = false,
} = {}) {
  return new THREE.CylinderGeometry(
    Math.max(0, Number(radiusTop)),
    Math.max(0, Number(radiusBottom)),
    Math.max(1e-4, Number(height)),
    Math.max(3, Math.trunc(segments)),
    1,
    Boolean(openEnded),
  );
}

/** Smooth-default sphere centred on the origin. */
export function sphere({ radius = 0.5, widthSegments = 32, heightSegments = 24 } = {}) {
  return new THREE.SphereGeometry(
    Math.max(1e-4, Number(radius)),
    Math.max(4, Math.trunc(widthSegments)),
    Math.max(3, Math.trunc(heightSegments)),
  );
}

/** Smooth-default torus (default axis Z, lying in XY). */
export function torus({
  radius = 0.5,
  tube: tubeRadius = 0.12,
  tubularSegments = 64,
  radialSegments = 16,
  arc = TAU,
} = {}) {
  return new THREE.TorusGeometry(
    Math.max(1e-4, Number(radius)),
    Math.max(1e-4, Number(tubeRadius)),
    Math.max(3, Math.trunc(radialSegments)),
    Math.max(3, Math.trunc(tubularSegments)),
    Number(arc),
  );
}

/** Smooth-default capsule (axis Y, centred on the origin). */
export function capsule({
  radius = 0.25,
  length = 0.5,
  capSegments = 8,
  radialSegments = 24,
} = {}) {
  return new THREE.CapsuleGeometry(
    Math.max(1e-4, Number(radius)),
    Math.max(0, Number(length)),
    Math.max(1, Math.trunc(capSegments)),
    Math.max(3, Math.trunc(radialSegments)),
  );
}

// ── scene-building convenience ──────────────────────────────────────────────

/** Create a Mesh with a name (name it — reviews and filters rely on it). */
export function mesh(name, geometry, material) {
  const object = new THREE.Mesh(geometry, material);
  if (name) object.name = name;
  return object;
}

/** Create a named Group, optionally with children. */
export function group(name, children = []) {
  const object = new THREE.Group();
  if (name) object.name = name;
  for (const child of children) {
    if (child) object.add(child);
  }
  return object;
}

/** MeshStandardMaterial with sensible soft defaults. */
export function material({
  color = 0x9aa4b2,
  roughness = 0.55,
  metalness = 0.12,
  ...rest
} = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, ...rest });
}

// ── measurement & precision placement ───────────────────────────────────────

function requireObject(value, fnName) {
  if (!value || typeof value !== "object" || !("isObject3D" in value)) {
    throw new Error(`${fnName}: expected a THREE.Object3D`);
  }
}

function worldBox(object) {
  object.updateWorldMatrix(true, true);
  return new THREE.Box3().setFromObject(object);
}

function boxToPlain(box) {
  return {
    min: [box.min.x, box.min.y, box.min.z],
    max: [box.max.x, box.max.y, box.max.z],
    size: [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z],
    center: [(box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, (box.min.z + box.max.z) / 2],
  };
}

/** World-space bounding box of an object: { min, max, size, center } (arrays). */
export function bounds(object) {
  requireObject(object, "bounds");
  return boxToPlain(worldBox(object));
}

/**
 * Rest `object` on top of `support` (another object, or a number = floor plane y).
 * By default centres it over the support's X/Z centre; pass `center: false` to keep
 * the object's current X/Z. `dx` / `dz` add an exact offset after centring.
 */
export function placeOn(
  object,
  support,
  { gap = 0, center = true, dx = 0, dz = 0 } = {},
) {
  requireObject(object, "placeOn");
  const objBox = worldBox(object);
  let topY;
  let cx;
  let cz;
  if (typeof support === "number") {
    topY = support;
    cx = 0;
    cz = 0;
  } else {
    requireObject(support, "placeOn");
    const supBox = worldBox(support);
    topY = supBox.max.y;
    cx = (supBox.min.x + supBox.max.x) / 2;
    cz = (supBox.min.z + supBox.max.z) / 2;
  }
  object.position.y += topY + gap - objBox.min.y;
  if (center) {
    const objCx = (objBox.min.x + objBox.max.x) / 2;
    const objCz = (objBox.min.z + objBox.max.z) / 2;
    object.position.x += cx + dx - objCx;
    object.position.z += cz + dz - objCz;
  }
  object.updateWorldMatrix(true, true);
  return object;
}

/** Move `object` so its lowest point is exactly `floorY` (default 0). */
export function snapToFloor(object, floorY = 0) {
  requireObject(object, "snapToFloor");
  const box = worldBox(object);
  object.position.y += Number(floorY) - box.min.y;
  object.updateWorldMatrix(true, true);
  return object;
}

/** Move `object` so its bounding box centre in X/Z sits at (x, z) (default 0,0). */
export function centerOn(object, { x = 0, z = 0 } = {}) {
  requireObject(object, "centerOn");
  const box = worldBox(object);
  const cx = (box.min.x + box.max.x) / 2;
  const cz = (box.min.z + box.max.z) / 2;
  object.position.x += Number(x) - cx;
  object.position.z += Number(z) - cz;
  object.updateWorldMatrix(true, true);
  return object;
}

/** Stack objects upward: each one rests on the previous (centred), with optional gap. */
export function stack(objects, { gap = 0 } = {}) {
  if (!Array.isArray(objects)) throw new Error("stack: expected an array of objects");
  const out = objects.filter(Boolean);
  for (let i = 1; i < out.length; i += 1) {
    placeOn(out[i], out[i - 1], { gap, center: true });
  }
  return out;
}

/** Mirrored copy of an object across a parent-origin plane along axis ("x" | "y" | "z"). */
export function mirror(object, axis = "x") {
  requireObject(object, "mirror");
  if (!["x", "y", "z"].includes(axis)) throw new Error(`mirror: bad axis "${axis}"`);
  const copy = object.clone(true);
  copy.name = `${object.name || "part"}-mirror`;
  copy.scale[axis] *= -1;
  copy.position[axis] = -copy.position[axis];
  copy.updateMatrixWorld(true);
  return copy;
}

/** A circular array of clones around `axis`; clones face outward along their +Z. */
export function radialArray(
  object,
  { count = 6, radius = 1, startAngle = 0, axis = "y" } = {},
) {
  requireObject(object, "radialArray");
  if (!["x", "y", "z"].includes(axis)) throw new Error(`radialArray: bad axis "${axis}"`);
  const n = Math.max(1, Math.trunc(count));
  const groupObject = new THREE.Group();
  groupObject.name = `${object.name || "part"}-radial`;
  for (let i = 0; i < n; i += 1) {
    const angle = startAngle + (i / n) * TAU;
    const pivot = new THREE.Group();
    pivot.rotation[axis] = angle;
    const copy = object.clone(true);
    copy.name = `${object.name || "part"}-${i + 1}`;
    copy.position.z += radius;
    pivot.add(copy);
    groupObject.add(pivot);
  }
  return groupObject;
}

/** A linear array of clones: clone i is offset by i * step ([x, y, z]). */
export function linearArray(object, { count = 3, step = [0.2, 0, 0] } = {}) {
  requireObject(object, "linearArray");
  const n = Math.max(1, Math.trunc(count));
  const [sx, sy, sz] = toVec3(step).toArray();
  const groupObject = new THREE.Group();
  groupObject.name = `${object.name || "part"}-linear`;
  for (let i = 0; i < n; i += 1) {
    const copy = object.clone(true);
    copy.name = `${object.name || "part"}-${i + 1}`;
    copy.position.x += sx * i;
    copy.position.y += sy * i;
    copy.position.z += sz * i;
    groupObject.add(copy);
  }
  return groupObject;
}

// ── measurement & validation ────────────────────────────────────────────────

/** Count meshes, triangles and materials; returns { triangles, meshes, materials, bounds }. */
export function measure(root) {
  requireObject(root, "measure");
  root.updateWorldMatrix(true, true);
  let triangles = 0;
  let meshes = 0;
  const materials = new Set();
  root.traverse((node) => {
    if (!node.isMesh || !node.geometry) return;
    meshes += 1;
    const geometry = node.geometry;
    const count = geometry.index
      ? geometry.index.count / 3
      : (geometry.attributes.position?.count ?? 0) / 3;
    if (Number.isFinite(count)) triangles += Math.round(count);
    const mats = Array.isArray(node.material) ? node.material : node.material ? [node.material] : [];
    for (const mat of mats) materials.add(mat?.name || mat?.type || "Material");
  });
  return { triangles, meshes, materials: [...materials], bounds: boxToPlain(worldBox(root)) };
}

/**
 * Quick scene QA before preview: finite/degenerate geometry, empty scene, floor
 * contact and X/Z centring. Returns { ok, errors, warnings, stats }.
 */
export function validateScene(root, { floorY = 0, tolerance = 0.02 } = {}) {
  const errors = [];
  const warnings = [];
  if (!root || !("isObject3D" in root)) {
    return { ok: false, errors: ["root is not a THREE.Object3D"], warnings, stats: null };
  }
  root.updateWorldMatrix(true, true);
  let meshes = 0;
  let degenerate = 0;
  let nonFinite = 0;
  let unnamed = 0;
  const seenNames = new Map();
  root.traverse((node) => {
    if (!node.name) return;
    if (node.isMesh || node.isGroup) {
      seenNames.set(node.name, (seenNames.get(node.name) ?? 0) + 1);
    }
  });
  for (const [name, count] of seenNames) {
    if (count > 1) warnings.push(`duplicate node name "${name}" (${count}x) — preview --filter will include all`);
  }
  root.traverse((node) => {
    if (!node.isMesh || !node.geometry) return;
    meshes += 1;
    if (!node.name) unnamed += 1;
    const position = node.geometry.attributes?.position;
    if (!position || position.count === 0) {
      errors.push(`mesh "${node.name || "(unnamed)"}" has no vertex positions`);
      return;
    }
    const arr = position.array;
    for (let i = 0; i < arr.length; i += 1) {
      if (!Number.isFinite(arr[i])) {
        nonFinite += 1;
        break;
      }
    }
    const index = node.geometry.index ? node.geometry.index.array : null;
    const triCount = index ? Math.floor(index.length / 3) : Math.floor(position.count / 3);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const ab = new THREE.Vector3();
    const ac = new THREE.Vector3();
    const cross = new THREE.Vector3();
    const sampleLimit = Math.min(triCount, 4000);
    for (let t = 0; t < sampleLimit; t += 1) {
      const i0 = index ? index[t * 3] : t * 3;
      const i1 = index ? index[t * 3 + 1] : t * 3 + 1;
      const i2 = index ? index[t * 3 + 2] : t * 3 + 2;
      a.fromBufferAttribute(position, i0);
      b.fromBufferAttribute(position, i1);
      c.fromBufferAttribute(position, i2);
      ab.subVectors(b, a);
      ac.subVectors(c, a);
      cross.crossVectors(ab, ac);
      if (!(cross.lengthSq() > 1e-18)) degenerate += 1;
    }
  });
  if (meshes === 0) errors.push("scene has no meshes");
  if (nonFinite > 0) errors.push(`${nonFinite} mesh(es) contain non-finite vertex positions`);
  if (degenerate > 0) warnings.push(`${degenerate} degenerate (zero-area) triangle(s) detected`);
  if (unnamed > 0) warnings.push(`${unnamed} mesh(es) have no name — name key meshes for filtering/review`);
  const stats = measure(root);
  const size = stats.bounds.size;
  if (!(size[0] > 0 && size[1] > 0 && size[2] > 0)) {
    errors.push("bounding box has zero size on at least one axis");
  }
  const floorOffset = stats.bounds.min[1] - floorY;
  if (Math.abs(floorOffset) > tolerance) {
    warnings.push(`model is ${floorOffset.toFixed(4)} m off the floor (expected y=${floorY}) — use snapToFloor()`);
  }
  const cx = stats.bounds.center[0];
  const cz = stats.bounds.center[2];
  if (Math.abs(cx) > 0.05 || Math.abs(cz) > 0.05) {
    warnings.push(
      `model is off-centre in X/Z by (${cx.toFixed(3)}, ${cz.toFixed(3)}) — use centerOn()`,
    );
  }
  return { ok: errors.length === 0, errors, warnings, stats };
}

export const SDK_VERSION = "1.0.0";
