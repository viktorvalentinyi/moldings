import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/**
 * Minimal argv parser: positional args + `--flag value`, `--flag=value`, boolean
 * `--flag`. A flag repeated becomes an array. Values starting with `--` are treated as
 * missing so `--json --out x` keeps `--json` boolean. Negative numbers are accepted.
 */
export function parseFlags(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--") {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (arg.startsWith("--") && arg.length > 2) {
      const eq = arg.indexOf("=");
      let key;
      let value;
      if (eq >= 0) {
        key = arg.slice(2, eq);
        value = arg.slice(eq + 1);
      } else {
        key = arg.slice(2);
        const next = argv[i + 1];
        const looksLikeFlag = next !== undefined && next.startsWith("--") && !/^--?\d/.test(next);
        if (next !== undefined && !looksLikeFlag) {
          value = next;
          i += 1;
        } else {
          value = true;
        }
      }
      if (Object.prototype.hasOwnProperty.call(flags, key)) {
        const prev = flags[key];
        flags[key] = Array.isArray(prev) ? [...prev, value] : [prev, value];
      } else {
        flags[key] = value;
      }
    } else {
      positional.push(arg);
    }
  }
  return { flags, positional };
}

export function asArray(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

export function toInt(value, fallback, { min = -Infinity, max = Infinity } = {}) {
  const n = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

export function toNumber(value, fallback) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function isTruthyFlag(value) {
  if (value === true) return true;
  const s = String(value ?? "").trim().toLowerCase();
  return s === "1" || s === "true" || s === "yes" || s === "on";
}

export function slugify(text, fallback = "model") {
  const slug = String(text ?? "")
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,5}$/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return slug || fallback;
}

/** Write a file atomically (temp + rename) so readers never see a partial file. */
export function writeFileAtomic(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, data);
  try {
    renameSync(tmp, path);
  } catch {
    writeFileSync(path, data);
  }
}

/** 32-bit FNV-1a hash (for deterministic seeds). */
export function hashString(text) {
  let hash = 0x811c9dc5;
  const s = String(text ?? "");
  for (let i = 0; i < s.length; i += 1) {
    hash ^= s.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Small deterministic PRNG (mulberry32). Returns () => [0, 1). */
export function createRng(seed) {
  const start = typeof seed === "number" ? seed >>> 0 : hashString(seed ?? Date.now());
  let a = start || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function fmtDeg(value) {
  return `${value >= 0 ? "+" : ""}${value.toFixed(1)}°`;
}

export function printJson(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}
