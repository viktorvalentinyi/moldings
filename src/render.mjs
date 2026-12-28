// Fast, dependency-free software rasterizer for iteration previews.
//
// Renders the in-memory THREE scene straight from geometry (no GPU, no browser, no GLB
// round-trip) into a labeled contact-sheet PNG. One image per check keeps the visual
// review cheap for the orchestrator while still showing real geometry, colors, ground
// contact and perspective. The optional vork/other external renderer is only for final
// beauty shots; this rasterizer is the always-available fast path.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { normalizeDirection } from "./angles.mjs";
import { encodePng } from "./png.mjs";
import { clamp } from "./util.mjs";

const FOV_DEG = 32;

const DIGITS = {
  0: ["111", "101", "101", "101", "111"],
  1: ["010", "110", "010", "010", "111"],
  2: ["111", "001", "111", "100", "111"],
  3: ["111", "001", "111", "001", "111"],
  4: ["101", "101", "111", "001", "001"],
  5: ["111", "100", "111", "001", "111"],
  6: ["111", "100", "111", "101", "111"],
  7: ["111", "001", "010", "010", "010"],
  8: ["111", "101", "111", "101", "111"],
  9: ["111", "101", "111", "001", "111"],
};

function linearToSrgb(c) {
  return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

function parseHexColor(hex, fallback = [20, 23, 28]) {
  if (typeof hex !== "string") return fallback;
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return fallback;
  const n = Number.parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function niceStep(value) {
  if (!(value > 0)) return 1;
  const exp = Math.floor(Math.log10(value));
  const base = Math.pow(10, exp);
  const f = value / base;
  const nice = f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10;
  return nice * base;
}

function meshMatchesFilter(node, root, matcher) {
  let current = node;
  while (current && current !== root.parent) {
    const name = typeof current.name === "string" ? current.name.toLowerCase() : "";
    if (name.includes(matcher)) return true;
    if (current === root) break;
    current = current.parent;
  }
  return false;
}

/**
 * Flatten all mesh triangles into world space on CPU.
 * Returns typed arrays ready for repeated rasterization from different cameras.
 */
export function prepareTriangles(root, THREE, { filter } = {}) {
  root.updateMatrixWorld(true);
  const matcher = filter ? String(filter).toLowerCase() : null;
  const colorCache = new Map();
  const posOut = [];
  const normOut = [];
  const colOut = [];
  const flagOut = [];
  const faceOut = [];
  const roughOut = [];
  const metalOut = [];

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const na = new THREE.Vector3();
  const nb = new THREE.Vector3();
  const nc = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const fn = new THREE.Vector3();
  const nMat = new THREE.Matrix3();

  const materialColor = (material) => {
    if (!material) return [0.8, 0.8, 0.8];
    if (colorCache.has(material.uuid ?? material)) return colorCache.get(material.uuid ?? material);
    let rgb = [0.8, 0.8, 0.8];
    const color = material.color;
    if (color && typeof color.r === "number") {
      rgb = [
        clamp(linearToSrgb(color.r), 0, 1),
        clamp(linearToSrgb(color.g), 0, 1),
        clamp(linearToSrgb(color.b), 0, 1),
      ];
    }
    colorCache.set(material.uuid ?? material, rgb);
    return rgb;
  };

  root.traverse((node) => {
    if (!node.isMesh || !node.geometry || node.visible === false) return;
    if (matcher && !meshMatchesFilter(node, root, matcher)) return;
    const geometry = node.geometry;
    const position = geometry.attributes?.position;
    if (!position || position.count < 3) return;
    const normal = geometry.attributes?.normal ?? null;
    const index = geometry.index ? geometry.index.array : null;
    const matrix = node.matrixWorld;
    nMat.getNormalMatrix(matrix);
    const mirrored = matrix.determinant() < 0;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    const groups =
      Array.isArray(node.material) && Array.isArray(geometry.groups) && geometry.groups.length > 0
        ? geometry.groups
        : [{ start: 0, count: index ? index.length : position.count, materialIndex: 0, isDefault: true }];

    const readVertex = (vi, out) => {
      out.set(position.getX(vi), position.getY(vi), position.getZ(vi)).applyMatrix4(matrix);
    };
    const readNormal = (vi, out) => {
      if (!normal) {
        out.copy(fn);
        return;
      }
      out.set(normal.getX(vi), normal.getY(vi), normal.getZ(vi)).applyMatrix3(nMat).normalize();
    };

    for (const group of groups) {
      const start = Math.max(0, Math.floor(group.start ?? 0));
      const end = group.isDefault
        ? start + (group.count ?? 0)
        : Math.min(start + (group.count ?? 0), index ? index.length : position.count);
      const material = materials[group.materialIndex ?? 0] ?? materials[0] ?? null;
      const rgb = materialColor(material);
      const doubleSided = material?.side === THREE.DoubleSide || material?.side === THREE.BackSide;
      const rough = typeof material?.roughness === "number" ? clamp(material.roughness, 0.04, 1) : 0.6;
      const metal = typeof material?.metalness === "number" ? clamp(material.metalness, 0, 1) : 0.08;
      for (let t = start; t + 2 < end; t += 3) {
        const i0 = index ? index[t] : t;
        const i1 = index ? index[t + 1] : t + 1;
        const i2 = index ? index[t + 2] : t + 2;
        readVertex(i0, a);
        readVertex(i1, b);
        readVertex(i2, c);
        e1.subVectors(b, a);
        e2.subVectors(c, a);
        fn.crossVectors(e1, e2);
        const len = fn.length();
        if (!(len > 1e-12)) continue; // skip degenerate triangles
        fn.multiplyScalar((mirrored ? -1 : 1) / len);
        readNormal(i0, na);
        readNormal(i1, nb);
        readNormal(i2, nc);
        if (!normal) {
          na.copy(fn);
          nb.copy(fn);
          nc.copy(fn);
        }
        posOut.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
        faceOut.push(fn.x, fn.y, fn.z);
        normOut.push(na.x, na.y, na.z, nb.x, nb.y, nb.z, nc.x, nc.y, nc.z);
        colOut.push(rgb[0], rgb[1], rgb[2]);
        flagOut.push(doubleSided ? 1 : 0);
        roughOut.push(rough);
        metalOut.push(metal);
      }
    }
  });

  const triangleCount = flagOut.length;
  if (triangleCount === 0) {
    throw new Error(
      filter
        ? `no triangles matched filter "${filter}"`
        : "scene contains no renderable triangles",
    );
  }
  const positions = new Float32Array(posOut);
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  return {
    triangleCount,
    positions,
    faceNormals: new Float32Array(faceOut),
    normals: new Float32Array(normOut),
    colors: new Float32Array(colOut),
    doubleSided: new Uint8Array(flagOut),
    roughness: new Float32Array(roughOut),
    metalness: new Float32Array(metalOut),
    bounds: {
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
      center: [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2],
      size: [maxX - minX, maxY - minY, maxZ - minZ],
    },
  };
}

function normalizeViewDirection(view) {
  const raw = Array.isArray(view) ? view : view?.direction;
  if (!Array.isArray(raw) || raw.length !== 3) {
    throw new Error("view direction must be [x, y, z]");
  }
  return normalizeDirection(raw.map(Number));
}

function renderViewTile(geometry, viewDir, { tileSize, ssaa, ground, groundY, background, zoom = 1 }) {
  const size = tileSize * ssaa;
  const pixels = new Uint8Array(size * size * 3);
  const invW = new Float32Array(size * size);

  const cx = geometry.bounds.center[0];
  const cy = geometry.bounds.center[1];
  const cz = geometry.bounds.center[2];
  const sizeX = geometry.bounds.size[0];
  const sizeY = geometry.bounds.size[1];
  const sizeZ = geometry.bounds.size[2];
  const radius = Math.max(1e-4, 0.5 * Math.hypot(sizeX, sizeY, sizeZ));

  const halfFov = ((FOV_DEG / 2) * Math.PI) / 180;
  const tanHalf = Math.tan(halfFov);
  const dist = (radius / Math.sin(halfFov)) * 1.04 * clamp(zoom, 0.25, 3);

  // Camera basis (right/up/forward world vectors).
  const fwd = [-viewDir[0], -viewDir[1], -viewDir[2]];
  const upRef =
    Math.abs(viewDir[1]) > 0.985 ? [0, 0, viewDir[1] > 0 ? -1 : 1] : [0, 1, 0];
  // right = normalize(cross(fwd, upRef))
  let rx = fwd[1] * upRef[2] - fwd[2] * upRef[1];
  let ry = fwd[2] * upRef[0] - fwd[0] * upRef[2];
  let rz = fwd[0] * upRef[1] - fwd[1] * upRef[0];
  let rl = Math.hypot(rx, ry, rz) || 1;
  rx /= rl;
  ry /= rl;
  rz /= rl;
  // up = cross(right, fwd)
  let ux = ry * fwd[2] - rz * fwd[1];
  let uy = rz * fwd[0] - rx * fwd[2];
  let uz = rx * fwd[1] - ry * fwd[0];
  const ul = Math.hypot(ux, uy, uz) || 1;
  ux /= ul;
  uy /= ul;
  uz /= ul;
  const fx = fwd[0];
  const fy = fwd[1];
  const fz = fwd[2];

  const camX = cx + viewDir[0] * dist;
  const camY = cy + viewDir[1] * dist;
  const camZ = cz + viewDir[2] * dist;

  const half = size / 2;
  const f = half / tanHalf;

  // Lights relative to the camera: key upper-left-front, fill right-front, gentle back.
  const norm = (v) => {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const key = norm([-rx * 0.55 + ux * 0.75 - fx * 0.55, -ry * 0.55 + uy * 0.75 - fy * 0.55, -rz * 0.55 + uz * 0.75 - fz * 0.55]);
  const fill = norm([rx * 0.6 - ux * 0.15 - fx * 0.35, ry * 0.6 - uy * 0.15 - fy * 0.35, rz * 0.6 - uz * 0.15 - fz * 0.35]);
  const back = norm([-fx * 0.5 + ux * 0.35 + rx * 0.35, -fy * 0.5 + uy * 0.35 + ry * 0.35, -fz * 0.5 + uz * 0.35 + rz * 0.35]);

  // Background + ground plane (per-pixel ray cast).
  const customBg = background ? parseHexColor(background) : null;
  const bgTop = customBg ?? [34, 39, 47];
  const bgBase = customBg ?? [17, 20, 25];
  const useGround = ground && viewDir[1] > -0.35;
  const checkerStep = niceStep(radius / 3.5);
  const floorExtent = radius * 16;
  const floorOriginX = cx;
  const floorOriginZ = cz;
  const gY = groundY;

  for (let py = 0; py < size; py += 1) {
    const v = 1 - ((py + 0.5) / size) * 2;
    const gradT = py / Math.max(1, size - 1);
    for (let px = 0; px < size; px += 1) {
      const u = ((px + 0.5) / size) * 2 - 1;
      const idx = py * size + px;
      // background gradient (interpolate between top and chosen bottom/base)
      let r = bgTop[0] + (bgBase[0] - bgTop[0]) * gradT;
      let g = bgTop[1] + (bgBase[1] - bgTop[1]) * gradT;
      let b = bgTop[2] + (bgBase[2] - bgTop[2]) * gradT;
      let rayX = fx + rx * u * tanHalf + ux * v * tanHalf;
      let rayY = fy + ry * u * tanHalf + uy * v * tanHalf;
      let rayZ = fz + rz * u * tanHalf + uz * v * tanHalf;
      const rayLen = Math.hypot(rayX, rayY, rayZ) || 1;
      rayX /= rayLen;
      rayY /= rayLen;
      rayZ /= rayLen;
      let bestInvW = 0;
      if (useGround && rayY < -1e-5) {
        const t = (gY - camY) / rayY;
        if (t > 0) {
          const hitX = camX + rayX * t;
          const hitZ = camZ + rayZ * t;
          const dx = hitX - floorOriginX;
          const dz = hitZ - floorOriginZ;
          if (Math.hypot(dx, dz) <= floorExtent) {
            const ix = Math.floor(dx / checkerStep);
            const iz = Math.floor(dz / checkerStep);
            const checker = ((ix + iz) & 1) === 0;
            const w = t * (rayX * fx + rayY * fy + rayZ * fz);
            const fade = clamp(1 - Math.hypot(dx, dz) / (floorExtent * 1.15), 0, 1);
            const floor = checker ? [58, 63, 71] : [46, 50, 57];
            const alpha = 0.25 + 0.75 * fade;
            r = r * (1 - alpha) + floor[0] * alpha;
            g = g * (1 - alpha) + floor[1] * alpha;
            b = b * (1 - alpha) + floor[2] * alpha;
            bestInvW = w > 1e-6 ? 1 / w : 0;
          }
        }
      }
      const o = idx * 3;
      pixels[o] = clamp(Math.round(r), 0, 255);
      pixels[o + 1] = clamp(Math.round(g), 0, 255);
      pixels[o + 2] = clamp(Math.round(b), 0, 255);
      invW[idx] = bestInvW;
    }
  }

  // Rasterize triangles.
  const { positions, faceNormals, normals, colors, doubleSided, roughness, metalness, triangleCount } =
    geometry;
  for (let t = 0; t < triangleCount; t += 1) {
    const p = t * 9;
    const x0 = positions[p];
    const y0 = positions[p + 1];
    const z0 = positions[p + 2];
    const x1 = positions[p + 3];
    const y1 = positions[p + 4];
    const z1 = positions[p + 5];
    const x2 = positions[p + 6];
    const y2 = positions[p + 7];
    const z2 = positions[p + 8];

    const f3 = t * 3;
    const fnx = faceNormals[f3];
    const fny = faceNormals[f3 + 1];
    const fnz = faceNormals[f3 + 2];
    const facing = fnx * (camX - x0) + fny * (camY - y0) + fnz * (camZ - z0) > 0;
    if (!doubleSided[t] && !facing) continue;

    // Camera-space projection.
    const r0x = x0 - camX;
    const r0y = y0 - camY;
    const r0z = z0 - camZ;
    const w0 = r0x * fx + r0y * fy + r0z * fz;
    if (w0 <= 1e-4) continue;
    const r1x = x1 - camX;
    const r1y = y1 - camY;
    const r1z = z1 - camZ;
    const w1 = r1x * fx + r1y * fy + r1z * fz;
    if (w1 <= 1e-4) continue;
    const r2x = x2 - camX;
    const r2y = y2 - camY;
    const r2z = z2 - camZ;
    const w2 = r2x * fx + r2y * fy + r2z * fz;
    if (w2 <= 1e-4) continue;

    const sx0 = half + (r0x * rx + r0y * ry + r0z * rz) * (f / w0);
    const sy0 = half - (r0x * ux + r0y * uy + r0z * uz) * (f / w0);
    const sx1 = half + (r1x * rx + r1y * ry + r1z * rz) * (f / w1);
    const sy1 = half - (r1x * ux + r1y * uy + r1z * uz) * (f / w1);
    const sx2 = half + (r2x * rx + r2y * ry + r2z * rz) * (f / w2);
    const sy2 = half - (r2x * ux + r2y * uy + r2z * uz) * (f / w2);

    const minX = Math.max(0, Math.floor(Math.min(sx0, sx1, sx2)));
    const maxX = Math.min(size - 1, Math.ceil(Math.max(sx0, sx1, sx2)));
    const minY = Math.max(0, Math.floor(Math.min(sy0, sy1, sy2)));
    const maxY = Math.min(size - 1, Math.ceil(Math.max(sy0, sy1, sy2)));
    if (minX > maxX || minY > maxY) continue;

    const area = (sx1 - sx0) * (sy2 - sy0) - (sy1 - sy0) * (sx2 - sx0);
    if (Math.abs(area) < 1e-9) continue;
    const invArea = 1 / area;

    // Lighting per vertex: diffuse + Blinn-Phong specular from material roughness/metalness.
    const sign = facing ? 1 : -1;
    const n3 = t * 9;
    const c3 = t * 3;
    const baseR = colors[c3];
    const baseG = colors[c3 + 1];
    const baseB = colors[c3 + 2];
    const rough = roughness[t];
    const metal = metalness[t];
    const shininess = clamp(2 / Math.max(0.0006, rough ** 4) - 2, 4, 512);
    const specStrength = 0.34 + 0.5 * (1 - metal);
    const specR = 1 - metal + baseR * metal;
    const specG = 1 - metal + baseG * metal;
    const specB = 1 - metal + baseB * metal;
    const shadeVertex = (nx, ny, nz, px, py, pz) => {
      const nlx = nx * sign;
      const nly = ny * sign;
      const nlz = nz * sign;
      let vx = camX - px;
      let vy = camY - py;
      let vz = camZ - pz;
      const vl = Math.hypot(vx, vy, vz) || 1;
      vx /= vl;
      vy /= vl;
      vz /= vl;
      let diffuse = 0.3;
      let sp = 0;
      const accumulate = (L, weight) => {
        const a = nlx * L[0] + nly * L[1] + nlz * L[2];
        if (a <= 0) return;
        diffuse += weight * a;
        const hx = L[0] + vx;
        const hy = L[1] + vy;
        const hz = L[2] + vz;
        const hl = Math.hypot(hx, hy, hz) || 1;
        const nh = Math.max(0, (nlx * hx + nly * hy + nlz * hz) / hl);
        // Sharp specular lobe + broad glossy sheen so low-roughness surfaces read as shiny.
        sp += weight * (Math.pow(nh, shininess) + 0.42 * Math.pow(nh, 10));
      };
      accumulate(key, 0.78);
      accumulate(fill, 0.24);
      accumulate(back, 0.12);
      const s = sp * specStrength;
      return [
        clamp((baseR * diffuse + specR * s) * 255, 0, 255),
        clamp((baseG * diffuse + specG * s) * 255, 0, 255),
        clamp((baseB * diffuse + specB * s) * 255, 0, 255),
      ];
    };
    const c0 = shadeVertex(normals[n3], normals[n3 + 1], normals[n3 + 2], x0, y0, z0);
    const c1 = shadeVertex(normals[n3 + 3], normals[n3 + 4], normals[n3 + 5], x1, y1, z1);
    const c2 = shadeVertex(normals[n3 + 6], normals[n3 + 7], normals[n3 + 8], x2, y2, z2);
    const cr0 = c0[0];
    const cg0 = c0[1];
    const cb0 = c0[2];
    const cr1 = c1[0];
    const cg1 = c1[1];
    const cb1 = c1[2];
    const cr2 = c2[0];
    const cg2 = c2[1];
    const cb2 = c2[2];

    const iw0 = 1 / w0;
    const iw1 = 1 / w1;
    const iw2 = 1 / w2;

    for (let py = minY; py <= maxY; py += 1) {
      const y = py + 0.5;
      for (let px = minX; px <= maxX; px += 1) {
        const x = px + 0.5;
        const e0 = ((sx2 - sx1) * (y - sy1) - (sy2 - sy1) * (x - sx1)) * invArea;
        const e1 = ((sx0 - sx2) * (y - sy2) - (sy0 - sy2) * (x - sx2)) * invArea;
        const e2 = ((sx1 - sx0) * (y - sy0) - (sy1 - sy0) * (x - sx0)) * invArea;
        if (e0 < 0 || e1 < 0 || e2 < 0) continue;
        const inv = e0 * iw0 + e1 * iw1 + e2 * iw2;
        const idx = py * size + px;
        if (inv <= invW[idx]) continue;
        invW[idx] = inv;
        const o = idx * 3;
        pixels[o] = clamp(Math.round(e0 * cr0 + e1 * cr1 + e2 * cr2), 0, 255);
        pixels[o + 1] = clamp(Math.round(e0 * cg0 + e1 * cg1 + e2 * cg2), 0, 255);
        pixels[o + 2] = clamp(Math.round(e0 * cb0 + e1 * cb1 + e2 * cb2), 0, 255);
      }
    }
  }

  // Downsample (box filter) from render scale to tile size.
  const out = new Uint8Array(tileSize * tileSize * 3);
  if (ssaa <= 1) {
    out.set(pixels);
    return out;
  }
  const inv = 1 / (ssaa * ssaa);
  for (let y = 0; y < tileSize; y += 1) {
    for (let x = 0; x < tileSize; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < ssaa; sy += 1) {
        let row = ((y * ssaa + sy) * size + x * ssaa) * 3;
        for (let sx = 0; sx < ssaa; sx += 1) {
          r += pixels[row];
          g += pixels[row + 1];
          b += pixels[row + 2];
          row += 3;
        }
      }
      const o = (y * tileSize + x) * 3;
      out[o] = Math.round(r * inv);
      out[o + 1] = Math.round(g * inv);
      out[o + 2] = Math.round(b * inv);
    }
  }
  return out;
}

function drawLabel(rgba, width, height, x0, y0, text, color, scale = 2) {
  const chars = String(text).split("");
  const glyphW = 3 * scale;
  const gap = scale;
  const totalW = chars.length * glyphW + (chars.length - 1) * gap;
  const h = 5 * scale;
  // dark translucent backing plate
  for (let y = -scale; y < h + scale; y += 1) {
    for (let x = -scale; x < totalW + scale; x += 1) {
      const px = x0 + x;
      const py = y0 + y;
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      const o = (py * width + px) * 4;
      rgba[o] = Math.round(rgba[o] * 0.35);
      rgba[o + 1] = Math.round(rgba[o + 1] * 0.35);
      rgba[o + 2] = Math.round(rgba[o + 2] * 0.35);
    }
  }
  let cursor = x0;
  for (const ch of chars) {
    const glyph = DIGITS[ch];
    if (glyph) {
      for (let gy = 0; gy < 5; gy += 1) {
        for (let gx = 0; gx < 3; gx += 1) {
          if (glyph[gy][gx] !== "1") continue;
          for (let sy = 0; sy < scale; sy += 1) {
            for (let sx = 0; sx < scale; sx += 1) {
              const px = cursor + gx * scale + sx;
              const py = y0 + gy * scale + sy;
              if (px < 0 || py < 0 || px >= width || py >= height) continue;
              const o = (py * width + px) * 4;
              rgba[o] = color[0];
              rgba[o + 1] = color[1];
              rgba[o + 2] = color[2];
            }
          }
        }
      }
    }
    cursor += glyphW + gap;
  }
}

/**
 * Render views of a loaded scene into a single contact-sheet PNG.
 *
 * @param {object} params
 * @param {object} params.root      normalized THREE.Group (from loadScene)
 * @param {object} params.THREE     Three.js module
 * @param {Array}  params.views     array of view directions ([x,y,z] or {direction})
 * @param {object} [params.geometry] optional precomputed prepareTriangles() result
 * @returns {{ buffer: Buffer, width: number, height: number, tileSize: number, cols, rows, views, triangleCount }}
 */
export function renderContactSheet({
  root,
  THREE,
  views,
  geometry,
  tileSize = 256,
  ssaa = 2,
  filter,
  ground = true,
  groundY = 0,
  labels = true,
  background,
  zoom = 1,
  padding = 2,
}) {
  if (!Array.isArray(views) || views.length === 0) {
    throw new Error("renderContactSheet: at least one view is required");
  }
  const geo = geometry ?? prepareTriangles(root, THREE, { filter });
  const dirs = views.map(normalizeViewDirection);
  const cols = dirs.length <= 1 ? 1 : dirs.length <= 4 ? 2 : 3;
  const rows = Math.ceil(dirs.length / cols);
  const sheetW = padding + cols * (tileSize + padding);
  const sheetH = padding + rows * (tileSize + padding);
  const sheet = new Uint8ClampedArray(sheetW * sheetH * 4);
  const border = [10, 12, 15];
  for (let i = 0; i < sheet.length; i += 4) {
    sheet[i] = border[0];
    sheet[i + 1] = border[1];
    sheet[i + 2] = border[2];
    sheet[i + 3] = 255;
  }
  for (let i = 0; i < dirs.length; i += 1) {
    const tile = renderViewTile(geo, dirs[i], {
      tileSize,
      ssaa,
      ground,
      groundY,
      background,
      zoom,
    });
    const col = i % cols;
    const row = Math.floor(i / cols);
    const ox = padding + col * (tileSize + padding);
    const oy = padding + row * (tileSize + padding);
    for (let y = 0; y < tileSize; y += 1) {
      for (let x = 0; x < tileSize; x += 1) {
        const so = (y * tileSize + x) * 3;
        const o = ((oy + y) * sheetW + (ox + x)) * 4;
        sheet[o] = tile[so];
        sheet[o + 1] = tile[so + 1];
        sheet[o + 2] = tile[so + 2];
        sheet[o + 3] = 255;
      }
    }
    if (labels) {
      const scale = Math.max(2, Math.round(tileSize / 128));
      drawLabel(sheet, sheetW, sheetH, ox + 4 * scale, oy + tileSize - 5 * scale - 4 * scale, String(i + 1), [245, 247, 250], scale);
    }
  }
  const buffer = encodePng(sheetW, sheetH, sheet);
  return {
    buffer,
    width: sheetW,
    height: sheetH,
    tileSize,
    cols,
    rows,
    triangleCount: geo.triangleCount,
    views: dirs.map((direction, index) => {
      const azimuthDeg = (Math.atan2(direction[0], direction[2]) * 180) / Math.PI;
      const elevationDeg = (Math.asin(clamp(direction[1], -1, 1)) * 180) / Math.PI;
      return {
        index: index + 1,
        direction: direction.map((v) => Number(v.toFixed(4))),
        azimuthDeg: Math.round(((azimuthDeg + 360) % 360) * 10) / 10,
        elevationDeg: Math.round(elevationDeg * 10) / 10,
      };
    }),
  };
}

export function writeSheet(path, result) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, result.buffer);
  return path;
}
