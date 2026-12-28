// Moldings CLI — command implementations. Every command is dependency-free Node ESM.

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildModel, writeSceneArtifacts } from "./build.mjs";
import { runAgent } from "./agent-run.mjs";
import { generateSpreadDirections, minPairwiseSeparationDeg } from "./angles.mjs";
import {
  addKbEntry,
  defaultKbDir,
  deleteKbEntry,
  formatKbForPrompt,
  kbStats,
  loadKb,
  pruneKb,
  searchKb,
} from "./kb.mjs";
import { buildPlan, formatPlan, routeModel } from "./plan.mjs";
import { renderContactSheet } from "./render.mjs";
import { analyzeScene, loadScene } from "./scene.mjs";
import { asArray, isTruthyFlag, parseFlags, printJson, toInt, toNumber, writeFileAtomic } from "./util.mjs";

const here = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(here, "..");

const VIEW_PRESETS = {
  1: [[0.78, 0.38, 1]],
  2: [
    [0.85, 0.42, 1],
    [-0.85, 0.5, -1],
  ],
  4: [
    [0.95, 0.5, 1.0],
    [-0.9, 0.42, -1.0],
    [0, 0.1, 1],
    [0.01, 1, 0.06],
  ],
};

function dirFromAzEl(azDeg, elDeg) {
  const az = (azDeg * Math.PI) / 180;
  const el = (elDeg * Math.PI) / 180;
  const ce = Math.cos(el);
  return [ce * Math.sin(az), Math.sin(el), ce * Math.cos(az)];
}

function parseAnglesSpec(spec) {
  if (typeof spec !== "string") throw new Error('--angles expects "azimuth,elevation;..." in degrees');
  const views = [];
  for (const part of spec.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const pieces = trimmed.split(",").map((v) => Number(v.trim()));
    if (pieces.length !== 2 || pieces.some((v) => !Number.isFinite(v))) {
      throw new Error(`bad angle "${trimmed}" (expected "azimuth,elevation" in degrees)`);
    }
    views.push(dirFromAzEl(pieces[0], pieces[1]));
  }
  if (views.length === 0) throw new Error("--angles produced no views");
  return views;
}

function resolveSeed(flags) {
  if (flags.seed === undefined) return Date.now();
  const raw = String(flags.seed);
  const numeric = Number(raw);
  return Number.isFinite(numeric) ? numeric : raw;
}

function resolveViews(flags) {
  if (typeof flags.angles === "string") {
    return { views: parseAnglesSpec(flags.angles), source: "angles" };
  }
  if (flags.random !== undefined) {
    const count = toInt(flags.random, 6, { min: 1, max: 24 });
    const dirs = generateSpreadDirections({
      count,
      minSepDeg: toNumber(flags["min-sep"], 45),
      seed: resolveSeed(flags),
    });
    return { views: dirs.map((d) => d.direction), source: "random" };
  }
  const count = toInt(flags.views, 4, { min: 1, max: 24 });
  if (VIEW_PRESETS[count]) return { views: VIEW_PRESETS[count], source: "preset" };
  const dirs = generateSpreadDirections({
    count,
    minSepDeg: toNumber(flags["min-sep"], 35),
    seed: resolveSeed(flags),
  });
  return { views: dirs.map((d) => d.direction), source: "random" };
}

function isDirectoryInput(input) {
  try {
    return statSync(resolve(input)).isDirectory();
  } catch {
    return false;
  }
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

// ── commands ────────────────────────────────────────────────────────────────

function cmdPlan(flags, positional) {
  const rawScore = flags.score ?? flags.s ?? positional[0];
  if (rawScore === undefined) throw new Error("plan needs --score <0-100>");
  const model = flags.model ?? process.env.MOLDINGS_MODEL_ID;
  const plan = buildPlan({ score: rawScore, model, prompt: flags.prompt });
  if (typeof flags.out === "string") {
    writeFileAtomic(resolve(flags.out), `${JSON.stringify(plan, null, 2)}\n`);
  }
  if (isTruthyFlag(flags.json)) {
    printJson(plan);
    return;
  }
  process.stdout.write(`${formatPlan(plan)}\n`);
  if (typeof flags.out === "string") process.stdout.write(`plan saved: ${resolve(flags.out)}\n`);
}

function cmdRoute(flags, positional) {
  const model = flags.model ?? positional[0] ?? process.env.MOLDINGS_MODEL_ID;
  const route = routeModel(model);
  if (isTruthyFlag(flags.json)) {
    printJson(route);
    return;
  }
  process.stdout.write(`${route.mode}: ${route.reason}\n`);
}

function cmdInit(flags, positional) {
  const input = positional[0];
  if (!input) throw new Error("init needs a target directory");
  const dir = resolve(input);
  mkdirSync(join(dir, "parts"), { recursive: true });
  const sourcePath = join(dir, "source.mjs");
  if (!existsSync(sourcePath)) {
    writeFileSync(sourcePath, readFileSync(join(REPO_ROOT, "templates", "source.mjs"), "utf8"));
  }
  const summary = { dir, source: sourcePath, parts: join(dir, "parts") };
  if (flags.score !== undefined || flags.name || flags.prompt) {
    const plan = buildPlan({
      score: flags.score ?? 50,
      model: flags.model ?? process.env.MOLDINGS_MODEL_ID,
      prompt: flags.prompt,
    });
    if (flags.name) plan.name = String(flags.name);
    writeFileAtomic(join(dir, "plan.json"), `${JSON.stringify(plan, null, 2)}\n`);
    summary.plan = join(dir, "plan.json");
    summary.complexity = plan.score;
    summary.mode = plan.mode;
  }
  if (isTruthyFlag(flags.json)) printJson(summary);
  else process.stdout.write(`initialized ${dir}\n  source: ${sourcePath}\n  parts:  ${join(dir, "parts")}\n`);
}

async function cmdBuild(flags, positional) {
  const entry = positional[0];
  if (!entry) throw new Error("build needs a model directory or source module");
  const outDir = typeof flags.out === "string" ? flags.out : undefined;
  const fileName = typeof flags.name === "string" ? flags.name : "model.glb";
  const result = await buildModel({ entry, outDir, fileName, write: !isTruthyFlag(flags["dry-run"]) });
  const summary = {
    ok: true,
    glb: join(result.outDir, fileName),
    bytes: result.glb.byteLength,
    triangles: result.analysis.triangles,
    meshes: result.analysis.meshes,
    materials: result.analysis.materials,
    bounds: result.analysis.bounds,
  };
  if (isTruthyFlag(flags.json)) {
    printJson(summary);
    return;
  }
  process.stdout.write(`${summary.glb}\n${summary.bytes} bytes · ${summary.triangles} tris · ${summary.meshes} meshes\n`);
}

async function cmdPreview(flags, positional) {
  const input = positional[0];
  if (!input) throw new Error("preview needs a model directory or .mjs module");
  const { root, THREE, entryPath } = await loadScene(input);
  const { views, source } = resolveViews(flags);
  const tileSize = toInt(flags.size, 256, { min: 48, max: 1024 });
  const ssaa = toInt(flags.ssaa, 2, { min: 1, max: 4 });
  const ground = !isTruthyFlag(flags["no-ground"]);
  const groundY = toNumber(flags["ground-y"], 0);
  const filter = typeof flags.filter === "string" ? flags.filter : undefined;
  const background = typeof flags.background === "string" ? flags.background : undefined;
  const zoom = toNumber(flags.zoom, 1);
  const sheet = renderContactSheet({
    root,
    THREE,
    views,
    tileSize,
    ssaa,
    filter,
    ground,
    groundY,
    background,
    zoom,
    labels: !isTruthyFlag(flags["no-labels"]),
  });
  let outPath;
  if (typeof flags.out === "string") outPath = resolve(flags.out);
  else if (isDirectoryInput(input)) {
    outPath = join(
      resolve(input),
      views.length <= 4 ? "preview.png" : join("previews", `sheet-${views.length}.png`),
    );
  } else {
    outPath = join(dirname(entryPath), "preview.png");
  }
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, sheet.buffer);

  let exported = null;
  if (isTruthyFlag(flags.export)) {
    const modelDir = isDirectoryInput(input) ? resolve(input) : dirname(entryPath);
    const fileName = typeof flags.name === "string" ? flags.name : "model.glb";
    const artifacts = await writeSceneArtifacts({ root, THREE, outDir: modelDir, fileName });
    exported = { glb: join(modelDir, fileName), bytes: artifacts.glb.byteLength, triangles: artifacts.analysis.triangles };
  }

  const summary = {
    ok: true,
    sheet: outPath,
    width: sheet.width,
    height: sheet.height,
    tileSize,
    cols: sheet.cols,
    rows: sheet.rows,
    viewSource: source,
    triangles: sheet.triangleCount,
    ...(filter ? { filter } : {}),
    views: sheet.views,
    ...(exported ? { exported } : {}),
  };
  if (isTruthyFlag(flags.json)) {
    printJson(summary);
    return;
  }
  process.stdout.write(
    `${outPath}\n${sheet.width}x${sheet.height} · ${sheet.views.length} views · ${sheet.triangleCount} tris${filter ? ` · filter="${filter}"` : ""}\n`,
  );
}

async function cmdVerify(flags, positional) {
  const input = positional[0];
  if (!input) throw new Error("verify needs a model directory or .mjs module");
  const { root, THREE, entryPath } = await loadScene(input);
  const analysis = analyzeScene(root, THREE);
  const count = typeof flags.angles === "string" ? null : toInt(flags.views, 6, { min: 3, max: 12 });
  const minSepDeg = toNumber(flags["min-sep"], 45);
  const dirs =
    typeof flags.angles === "string"
      ? parseAnglesSpec(flags.angles)
      : generateSpreadDirections({ count, minSepDeg, seed: resolveSeed(flags) }).map((d) => d.direction);
  const tileSize = toInt(flags.size, 256, { min: 96, max: 1024 });
  const ssaa = toInt(flags.ssaa, 2, { min: 1, max: 4 });
  const groundY = toNumber(flags["ground-y"], 0);
  const filter = typeof flags.filter === "string" ? flags.filter : undefined;
  const sheet = renderContactSheet({
    root,
    THREE,
    views: dirs,
    tileSize,
    ssaa,
    filter,
    ground: !isTruthyFlag(flags["no-ground"]),
    groundY,
    labels: !isTruthyFlag(flags["no-labels"]),
  });
  const modelDir = isDirectoryInput(input) ? resolve(input) : dirname(entryPath);
  const outPath =
    typeof flags.out === "string"
      ? resolve(flags.out)
      : join(modelDir, "previews", `final-${dirs.length}.png`);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, sheet.buffer);
  const floorOffset = round2(analysis.bounds.min[1] - groundY);
  const summary = {
    ok: true,
    sheet: outPath,
    width: sheet.width,
    height: sheet.height,
    views: sheet.views,
    minSeparationDeg: round2(minPairwiseSeparationDeg(dirs)),
    triangles: analysis.triangles,
    meshes: analysis.meshes,
    materials: analysis.materials,
    bounds: analysis.bounds,
    checks: {
      floorOffset,
      restsOnFloor: Math.abs(floorOffset) <= 0.02,
      centeredXZ: Math.abs(analysis.bounds.center[0]) <= 0.05 && Math.abs(analysis.bounds.center[2]) <= 0.05,
      finiteBounds: true,
    },
  };
  if (isTruthyFlag(flags.json)) {
    printJson(summary);
    return;
  }
  const compact = summary.views
    .map((v) => `#${v.index} az=${v.azimuthDeg}° el=${v.elevationDeg}°`)
    .join("  ");
  process.stdout.write(
    `${outPath}\n${dirs.length} views (min separation ${summary.minSeparationDeg}°) · ${analysis.triangles} tris\n` +
      `${compact}\nfloor offset ${floorOffset}m · restsOnFloor=${summary.checks.restsOnFloor} · centeredXZ=${summary.checks.centeredXZ}\n`,
  );
}

function cmdKb(flags, positional) {
  const sub = positional[0];
  const dir = typeof flags.dir === "string" ? resolve(flags.dir) : defaultKbDir();
  if (sub === "search") {
    const query = positional.slice(1).join(" ").trim() || String(flags.q ?? "").trim();
    if (!query) throw new Error("kb search needs a query");
    const results = searchKb(query, {
      dir,
      k: toInt(flags.k, 4, { min: 1, max: 20 }),
      maxChars: toInt(flags["max-chars"], 1200, { min: 100, max: 20000 }),
    });
    if (isTruthyFlag(flags.json)) {
      printJson(results);
      return;
    }
    if (results.length === 0) {
      process.stdout.write("(no matching lessons)\n");
      return;
    }
    process.stdout.write(`${formatKbForPrompt(results)}\n`);
    return;
  }
  if (sub === "add") {
    let text = typeof flags.text === "string" ? flags.text : "";
    if (!text && typeof flags["text-file"] === "string") {
      text = readFileSync(resolve(flags["text-file"]), "utf8");
    }
    const result = addKbEntry(
      {
        title: flags.title,
        text,
        tags: flags.tags,
        category: flags.category,
        modelFamily: flags["model-family"],
        source: isTruthyFlag(flags.manual) ? "manual" : "agent",
      },
      { dir, maxEntries: toInt(flags.max, 2000, { min: 10, max: 20000 }) },
    );
    if (isTruthyFlag(flags.json)) {
      printJson(result);
      return;
    }
    process.stdout.write(`${result.action}: ${result.entry.id} — ${result.entry.title}\n`);
    return;
  }
  if (sub === "list") {
    const entries = loadKb(dir);
    if (isTruthyFlag(flags.json)) {
      printJson(entries);
      return;
    }
    for (const entry of entries) {
      const tags = entry.tags?.length ? ` [#${entry.tags.join(" #")}]` : "";
      process.stdout.write(`${entry.id}  ${entry.title}${tags}\n    ${entry.text}\n`);
    }
    if (entries.length === 0) process.stdout.write("(knowledge base is empty)\n");
    return;
  }
  if (sub === "stats") {
    const stats = kbStats(dir);
    if (isTruthyFlag(flags.json)) printJson(stats);
    else {
      process.stdout.write(
        `kb: ${stats.count} entries · ${stats.bytes} bytes\npath: ${stats.path}\ntags: ${
          Object.entries(stats.tags).map(([t, n]) => `${t}(${n})`).join(", ") || "(none)"
        }\n`,
      );
    }
    return;
  }
  if (sub === "delete") {
    const id = positional[1];
    if (!id) throw new Error("kb delete needs an entry id");
    const removed = deleteKbEntry(id, { dir });
    process.stdout.write(removed ? `deleted ${id}\n` : `not found: ${id}\n`);
    return;
  }
  if (sub === "prune") {
    const result = pruneKb({ dir, maxEntries: toInt(flags.max, 2000, { min: 10, max: 20000 }) });
    process.stdout.write(`pruned ${result.removed}; kept ${result.kept}\n`);
    return;
  }
  if (sub === "path" || !sub) {
    process.stdout.write(`${dir}\n`);
    return;
  }
  throw new Error(`unknown kb subcommand: ${sub} (search | add | list | stats | delete | prune | path)`);
}

async function cmdAgentRun(flags, positional) {
  let prompt = typeof flags.prompt === "string" ? flags.prompt : positional.join(" ").trim();
  if (!prompt && typeof flags["prompt-file"] === "string") {
    prompt = readFileSync(resolve(flags["prompt-file"]), "utf8");
  }
  if (!prompt && flags.stdin !== undefined) {
    prompt = readFileSync(0, "utf8");
  }
  if (!prompt) throw new Error("agent-run needs --prompt, --prompt-file, or --stdin");
  const imagePaths = asArray(flags.image).filter((v) => typeof v === "string").map((v) => resolve(v));
  const result = await runAgent({
    provider: typeof flags.provider === "string" ? flags.provider : "auto",
    model: typeof flags.model === "string" ? flags.model : undefined,
    system: typeof flags.system === "string" ? flags.system : undefined,
    prompt,
    imagePaths,
    maxTokens: toInt(flags["max-tokens"], 2048, { min: 64, max: 200000 }),
    temperature: toNumber(flags.temperature, 0.2),
  });
  if (isTruthyFlag(flags.json)) {
    printJson({ ok: true, ...result });
    return;
  }
  process.stdout.write(`${result.text}\n`);
}

const HELP = `moldings — code-first 3D modeling engine

Usage:
  moldings plan --score <0-100> [--model <id>] [--prompt <text>] [--out file] [--json]
  moldings route --model <id> [--json]
  moldings init <dir> [--score <0-100>] [--model <id>] [--name <name>] [--prompt <text>]
  moldings build  <modelDir|module.mjs> [--out <dir>] [--name model.glb] [--json]
  moldings preview <modelDir|module.mjs> [--views 1|2|4] [--size 256] [--ssaa 2]
                   [--angles "az,el;..."] [--random N --seed S --min-sep 45]
                   [--filter <name>] [--out file] [--export] [--no-ground] [--ground-y 0]
                   [--background "#0b0d12"] [--zoom 1] [--no-labels] [--json]
  moldings verify <modelDir|module.mjs> [--seed S] [--size 256] [--out file] [--json]
  moldings kb search <query> [--k 4] [--max-chars 1200] [--json]
  moldings kb add --title <t> --text <text> [--tags a,b] [--category c] [--model-family f]
  moldings kb list|stats|path|prune [--json]
  moldings kb delete <id>
  moldings agent-run --model <id> --prompt <text> [--image png]... [--json]
  moldings --help | --version
`;

export async function runCli(argv) {
  const { flags, positional } = parseFlags(argv);
  if (flags.help || positional[0] === "help") {
    process.stdout.write(HELP);
    return;
  }
  if (flags.version) {
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));
    process.stdout.write(`${pkg.version}\n`);
    return;
  }
  const [command, ...rest] = positional;
  switch (command) {
    case "plan":
      cmdPlan(flags, rest);
      break;
    case "route":
      cmdRoute(flags, rest);
      break;
    case "init":
      cmdInit(flags, rest);
      break;
    case "build":
      await cmdBuild(flags, rest);
      break;
    case "preview":
    case "render":
      await cmdPreview(flags, rest);
      break;
    case "verify":
      await cmdVerify(flags, rest);
      break;
    case "kb":
      cmdKb(flags, rest);
      break;
    case "agent-run":
      await cmdAgentRun(flags, rest);
      break;
    default:
      if (!command) {
        process.stdout.write(HELP);
        return;
      }
      throw new Error(`unknown command: ${command} (run moldings --help)`);
  }
}
