---
name: moldings
description: Code-first 3D modeling engine (Three.js -> GLB). Use when the user asks to generate, edit, refine or export a 3D model/asset, or asks for a 3D element in code. Bundles Three.js r187 + GLTFExporter, renders fast contact-sheet previews, scores task complexity, runs a swarm of worker agents with a head orchestrator (except Claude Opus / Gemini / ChatGPT Astra), does a 6-angle random final check and learns into a local per-device knowledge base. Exclude ordinary coding work, and never call paid/remote 3D generation APIs.
---

# Moldings — code-first 3D modeling engine

Build 3D assets locally as **Three.js code → GLB**, with fast visual checks and (for
non-exempt models) a swarm of worker agents overseen by you, the head orchestrator.

Engine repo: the folder containing `bin/moldings.mjs` (below called `$M`). If it is not
present, clone it once (e.g. `git clone <this-repo> ~/.moldings/engine`) and use:

```bash
M="node ~/.moldings/engine/bin/moldings.mjs"
```

No npm install is needed. Node >= 20 required.

## Hard rules

- **Local code only.** Never call Meshy, Tripo, Hunyuan, TRELLIS or any paid/remote 3D
  generation API. Geometry comes from Three.js code in `source.mjs` / `parts/*.mjs`.
- `import * as THREE from "three"` resolves to the bundled Three.js r187. Export is
  binary glTF (`.glb`) via the bundled GLTFExporter.
- **Art style belongs to the user.** Follow the prompt / reference image (realistic,
  stylized, low-poly, toon, voxel, painterly, …). Do not impose a default style.
- **No rigid low-poly shapes unless the user explicitly asked for them.** By default
  avoid raw boxy primitives, sharp un-beveled slabs and low segment counts. Use smooth
  silhouettes (cylinders/spheres 24–64 segments, lathe/extrude/curve-based forms),
  bevels or chamfers on hard edges, rounded transitions, layered detail and refined
  proportions. Only go low-poly / voxel / blocky / retro when the prompt or reference
  explicitly requests that style.
- **Pieces must fit together to the pixel.** Treat metric dimensions as exact contracts:
  mating parts must match exactly (same radius / same contact plane / same axis), with
  no guessing, no hairline gaps, no floating pieces and no unintended clipping. Share
  dimensions between parts as constants and align against measured bounds/anchors (see
  “Precision & assembly” below). “Close enough” is a defect.
- **Look at every image you rely on.** Read the PNG preview files with your image
  viewer/read tool before judging or continuing. Never claim success without viewing.
- **Judge the painted model, and watch for blurry textures.** Colors, materials and
  any painted/textured surfaces are part of the deliverable. Check that the painted
  look matches the prompt/reference and that textures are crisp: no blurry,
  low-resolution, stretched or muddy texture maps, no visible UV seams, no smeared
  patterns on curved or large surfaces. Use high enough texture resolution / clean
  procedural patterns and fix blur before finishing.
- Model folder layout (the contract):

```
<model-dir>/
  plan.json            execution plan (complexity score, agents, budgets)
  parts.json           part breakdown (swarm decomposition)
  parts/<name>.mjs     one worker-owned part each (factory returning THREE.Group)
  parts/<name>.preview.png
  source.mjs           assembles parts -> one THREE.Group (metres, Y-up, y=0 floor, xz centred)
  previews/*.png       iteration sheets
  preview.png          final preview sheet
  model.glb            final export
  asset.json           bytes/triangles/meshes/materials/bounds
  model.json           { name, prompt, source, engine, createdAt }
```

## Moldings SDK (use it by default for geometry & placement)

The engine bundles a thin helper SDK over Three.js r187. Import it with the bare
specifier `moldings/sdk` (resolved automatically by the engine loader — no install):

```js
import {
  roundedBox, extrudeProfile, lathe, tube, cylinder, sphere, torus, capsule,
  mesh, group, material,
  placeOn, snapToFloor, centerOn, stack, mirror, radialArray, linearArray,
  bounds, measure, validateScene,
} from "moldings/sdk";
```

- **Geometry builders** return ordinary `THREE.BufferGeometry` (smooth segment defaults
  so models don't look low-poly):
  - `roundedBox({ width, height, depth, radius = 0.1, bevel = 0.02, segments = 8 })` —
    soft/rounded box centred at the origin, exact overall dimensions.
  - `extrudeProfile({ points, depth = 0.2, bevel = 0.02, holes = [], curveSegments })` —
    extrude a 2D outline `[[x,y], ...]` centred on z = 0, exact outline bounds.
  - `lathe({ points, segments = 48 })` — revolve `[[radius, y], ...]` around Y.
  - `tube({ points, radius = 0.05, radialSegments = 16, closed })` — sweep along a 3D
    path (or a `THREE.Curve`).
  - `cylinder({ radiusTop, radiusBottom, height, segments = 32 })`,
    `sphere({ radius, widthSegments = 32, heightSegments = 24 })`,
    `torus({ radius, tube, tubularSegments = 64, radialSegments = 16, arc })`,
    `capsule({ radius, length, radialSegments = 24 })`.
- **Placement / precision helpers** (all return the object/group, exact math):
  - `placeOn(obj, support, { gap = 0, center = true, dx = 0, dz = 0 })` — rest `obj`
    on another object's top (or a number = floor y), centred over it by default.
  - `stack([a, b, c], { gap = 0 })` — stack upward, each centred on the previous.
  - `snapToFloor(obj, y = 0)` / `centerOn(obj, { x = 0, z = 0 })`.
  - `mirror(obj, "x" | "y" | "z")` — mirrored copy across the parent-origin plane.
  - `radialArray(obj, { count = 6, radius = 1, startAngle = 0, axis = "y" })` — circular
    array of clones facing outward (+Z).
  - `linearArray(obj, { count = 3, step = [0.2, 0, 0] })`.
- **Inspection / QA:**
  - `bounds(obj)` → `{ min, max, size, center }` (arrays, world space).
  - `measure(root)` → `{ triangles, meshes, materials, bounds }`.
  - `validateScene(root, { floorY = 0, tolerance = 0.02 })` → `{ ok, errors, warnings,
    stats }` — flags off-floor / off-centre models, unnamed meshes, duplicate names,
    non-finite positions and degenerate triangles. Call it before rendering.
- `mesh(name, geometry, material)` and `group(name, children)` make named nodes;
  `material({ color, roughness = 0.55, metalness = 0.12, ... })` gives calm
  MeshStandardMaterial defaults.
- SDK objects are normal Three.js objects — **drop into raw `THREE.*` whenever a shape
  needs it** (no limit on creativity). Full demo: `examples/sdk-demo/source.mjs`.

## Step 1 — complexity score & execution plan (do this first, quickly)

Right after the user's prompt, give one quick complexity estimate **0–100** using this
rubric (don't overthink it — a few seconds):

| Dimension | Points | What raises it |
| --- | --- | --- |
| Silhouette & part count | 0–35 | many distinct pieces, complex outline |
| Mechanical precision / symmetry | 0–20 | moving parts, repeated elements, hard-surface joins |
| Organic curvature / detail | 0–20 | creatures, cloth, sculpted forms, fine ornament |
| Materials & colour regions | 0–10 | multiple distinct materials, patterns |
| Assembly & placement intricacy | 0–15 | tight tolerances, layered accessories, pose |

**Prompt score overrides — honor the user's wording.** The user can override your
estimate:

- Explicit numbers: “score this to 100 complexity”, “complexity: 85”, “set complexity to
  70” → that exact score wins.
- Full-effort wording: “give it your all”, “go all out”, “maximum effort”, “don’t hold
  back”, “no holding back”, “as detailed as possible”, “maximum complexity” → score 100.

Always pass the **full user prompt** with `--prompt "<user prompt>"`; the engine detects
these phrases automatically, overrides the score, and records `scoreOverride` in
`plan.json` (parts/agents/budgets follow the overridden score). If you notice such wording
yourself, treat the score as overridden — 100 for effort phrases — before running the
command.

Then create the model folder and the plan:

```bash
$M init <model-dir> --score <S> --model "<your-model-id>" --name "<asset name>" --prompt "<user prompt>"
# or, if the folder already exists:
$M plan --score <S> --model "<your-model-id>" --prompt "<user prompt>" --out <model-dir>/plan.json --json
```

`<your-model-id>` is the exact model id/name you are running on (fallback env
`MOLDINGS_MODEL_ID`). The plan returns:

- **mode**: `single` for **Claude Opus (any), any Gemini model, or ChatGPT Astra** — do
  everything yourself, no worker agents. `swarm` for **every other model** — you are the
  head orchestrator and must spawn worker agents.
- **Opus guard (no swarms on Opus):** if you are Claude Opus, **never spawn worker
  agents or any subagents** — Opus runs are expensive and extra agents burn excessive
  usage. `mode` is `single`, `agents` = 1: do the whole task sequentially in this one
  context regardless of complexity score. If you are unsure of your model id and you
  might be Opus, default to single-agent (no swarm).
- **parts** — how many independent parts to split the model into.
- **agents** — how many worker agents to create (1 in single mode).
- **reviewEverySeconds** — how often you must check worker output while they run.
- **maxIterationsPerWorker** — max self-check loops per worker.
- **workerTimeBudgetSec**, **totalTimeBudgetSec** — hard time budgets; interrupt/kill
  workers that exceed them.
- **detailLevel** — `draft` | `standard` | `high` (how hard to push refinement).
- **finalCheck** — 6 random views, minimum 45° separation.

You can re-run `$M route --model "<id>"` to confirm the routing rule.

## Step 2 — recall local lessons (knowledge base)

```bash
$M kb search "<prompt keywords + asset category>" --k <plan.knowledgeBase.topK> --json
```

Apply only relevant lessons to your plan and worker briefs. The KB is local and private
to this device (`~/.moldings/kb`).

## Step 3 — decompose & run the swarm (swarm mode)

1. Split the asset into `plan.parts` parts. For each: `name`, `brief` (geometry,
   proportions, colours), `origin` (local origin convention & size), `placement`
   (where it sits in the whole, exact numbers), `colours/materials`. Write
   `<model-dir>/parts.json` and a shared `<model-dir>/parts/dimensions.mjs` with every
   dimension / contact plane / mate radius. Parts should be independently buildable
   and easy to place (e.g. `base`, `body`, `head`, `wings`, `left-leg`, `right-leg`,
   `lid`, `handle`).
2. Spawn up to `plan.agents` worker agents concurrently, using the host harness's
   subagent/agent tool (for example: **Vorkspace/ZCode** `Agent` tool; **Claude Code**
   `Task`; **Codex** `spawn_agent`; **Cursor** `Task`; **OpenCode** `task`). Fill
   `templates/WORKER.md` (in the engine repo) per worker: part name, file path, brief,
   origin/scale, placement hint with exact numbers, the shared `dimensions.mjs` values,
   style (no rigid low-poly shapes unless the user asked for that style), budget
   (`workerTimeBudgetSec`, `maxIterationsPerWorker`), and the commands below.
   - If the harness has **no subagent tool**: use the optional API runner from the
     orchestrator — `$M agent-run --model <worker-model> --prompt-file <brief.md> --image <png> --json`
     (needs one of `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`).
   - If neither is available: fall back to single-agent mode (do all parts yourself,
     still using `plan.parts` as your decomposition guide).
3. **Orchestrator loop** — you do NOT build while workers run; you review and direct:
   - Every `reviewEverySeconds`, pull each worker's status and read its latest preview
     PNG (`parts/<name>.preview.png`).
   - Reply with **≤ 80 words**: either "approved" or a short list of specific fixes
     (shape, proportions, colour, missing feature). Send it to that worker only.
   - Interrupt/stop a worker that runs past `workerTimeBudgetSec`, loops without
     progress, or drifts off-brief; then either fix the brief and respawn or take the
     part over yourself.
   - Keep the whole job inside `plan.totalTimeBudgetSec`.
   - Workers may only write their own `parts/<name>.mjs` (+ their previews); never let
     two workers edit `source.mjs`.

Worker self-check commands (worker-generated previews keep iteration cheap):

```bash
$M preview <model-dir>/parts/<name>.mjs --views 2 --size 192 --out <model-dir>/parts/<name>.preview.png
$M build   <model-dir>/parts/<name>.mjs --out <model-dir>/parts/build-<name>
```

Every worker reply must be short: file path, preview path, one-line description,
origin/scale, issues.

## Step 4 — assemble & iterate (all modes)

Write `<model-dir>/source.mjs` importing the parts (or building all geometry directly
in single mode) and placing them with `position` / `rotation` / `scale`:

```js
import head from "./parts/head.mjs";
export default function build(THREE) {
  const g = new THREE.Group();
  g.name = "asset";
  const h = head(THREE);
  h.position.set(0, 0.9, 0.05);
  g.add(h);
  // ...
  return g;
}
```

Prefer the **Moldings SDK** (`roundedBox`, `placeOn`, `stack`, `radialArray`, `mirror`,
`validateScene`, …) for geometry and placement, then drop into raw `THREE` for custom
details. Verify `validateScene(root)` reports `ok: true` with no off-floor / off-centre
warnings before exporting.

Quick full-model preview (one PNG, several views):

```bash
$M preview <model-dir> --views 4 --size 256 --out <model-dir>/previews/overview.png --json
```

Read the PNG. Fix the biggest issues (placement, proportions, silhouette, colours).
Inspect a single part in isolation with `--filter <name>`. Iterate as `detailLevel`
demands (`draft` = one pass; `standard` = a couple; `high` = refine until finished).

`--views 4` sheet layout: 1 = front-right 3/4, 2 = back-left 3/4, 3 = front, 4 = top.

### Fast rasterizer previews (PNG contact sheets — the only preview path)

Visual checks use the built-in CPU rasterizer (`preview` / `verify`), never a browser
server or live renderer: it renders straight from the in-memory Three.js geometry into
a small labeled PNG, which is the fastest, cheapest way for you to look at the model.

- Iteration sheet: `$M preview <model-dir> --views 4 --size 256 --out <model-dir>/previews/overview.png --json`
  (sheet layout: 1 = front-right 3/4, 2 = back-left 3/4, 3 = front, 4 = top).
- Close-up of one part: add `--filter <name>`; more angles: `--views 6 --seed <n>`.
- Final check: `$M verify <model-dir>` (6 random well-spaced angles, see Step 5).
- Keep check images small (≤256 px tiles) and read one sheet per check — do not
  re-render or inspect the same thing twice.

## Precision & assembly — fit pieces to the pixel

Placement accuracy matters as much as shape quality. Treat the model as one measured
assembly, never as independent parts tossed near each other:

1. **One shared dimension sheet.** Put every dimension and position in
   `parts/dimensions.mjs` (or exported constants in `source.mjs`): heights, radii, wall
   thickness, contact planes, mate positions. Every part imports the same numbers —
   never re-estimate a mating size in another module.
2. **Match mates exactly.** Contacts are either flush (same plane/radius) or a tiny
   deliberate embed (e.g. 2–5 mm) — never hairline gaps and never obvious clipping.
   Examples: peg radius = hole radius; lid lip inner radius = vessel inner radius; a
   stacked part starts exactly at the previous part's top `y` (`topY = bottomY + height`).
3. **Align to anchors, not eyeballs.** Compute each part's real bounds (`Box3.setFromObject`
   or `asset.json`) and place children from measured anchor points using real numbers in
   `position.set(x, y, z)` / `rotation` / `scale`. Mirror exactly (`-x`, `Math.PI`
   rotations) and reuse the same geometry for repeated elements so they are identical.
4. **Keep local origins meaningful.** A part's local origin is its mount point (bottom
   centre, hinge axis, socket centre), documented in its brief, so the orchestrator can
   place it with one translation/rotation.
5. **Check in renders, then fix numbers.** Use `--filter <part>` close-ups and the
   final 6-angle sheet to confirm: flush seams, no gaps at joints, no unwanted
   intersections, repeated elements evenly spaced and symmetric, nothing floating,
   top/bottom faces of stacked pieces meeting exactly.
6. In swarm mode give each worker the shared dimension sheet and its exact mate sizes
   and placement numbers; on assembly re-measure each part's bounds and correct offsets
   until the numbers meet.

## Step 5 — final 6-angle check (always required)

```bash
$M verify <model-dir> --size 256 --out <model-dir>/previews/final-6.png --json
```

`verify` picks **6 random directions with ≥ 45° separation** (mixed elevations), renders
them into one labeled sheet (digits 1–6) and reports bounds checks
(`restsOnFloor`, `centeredXZ`, triangle count).

Look at every numbered view. Check in particular:

- every part from `parts.json` is present and visible from a sensible angle;
- **to-the-pixel placement & alignment**: every joint is flush or intentionally
  embedded (no hairline gaps, no floating pieces, no visible clipping), stacked pieces
  meet at the same `y`/plane, sockets and pegs share the same radius/axis, repeated and
  mirrored parts are identical and symmetric — check each joint closely with
  `--filter <part>` close-ups;
- **proportions** match the prompt / reference (relative sizes, height/width ratios,
  nothing stretched or squashed);
- model rests on the floor (`y = 0`) and is centred (unless the user asked otherwise);
- **painted/model finish**: colours, materials and painted/textured details match the
  request and are clean — judge the painted look, with no blurry/low-res/stretched
  textures, visible seams or muddy colour regions;
- overall silhouette reads like the requested asset, with smooth refined forms (no
  rigid low-poly blockiness unless the user explicitly requested it).

If anything is off: write a short fix list (≤ 5 precise items with numbers), apply it
(to workers or directly), rebuild the preview and run `verify` again. Prefer at most
2–3 final rounds — but never stop while a visible seam, gap, misalignment or wrong
proportion remains.

## Step 6 — export

```bash
$M build <model-dir> --out <model-dir> --json
```

Writes `model.glb` and `asset.json`. Render the final preview sheet with a larger size
and anti-aliasing (also re-exports GLB):

```bash
$M preview <model-dir> --views 4 --size 512 --ssaa 3 --export --out <model-dir>/preview.png --json
```

Write `<model-dir>/model.json`:

```json
{
  "name": "Display name",
  "prompt": "the user's prompt (or reference image description)",
  "source": "text",
  "engine": "threejs",
  "createdAt": "2026-01-01T00:00:00.000Z"
}
```

`source` is `"text"` or `"image"`. If `model.json` already exists, keep fields the user
owns (e.g. their `tags`) — never invent tags on your own initiative.

Report the saved `.glb` path, the preview image path and one line about what was built.

## Step 7 — self-improvement (local knowledge base)

After a finished task, add **0–3** short, generalizable, *validated* lessons to the
local KB (skip if nothing was learned). Examples: a failure→fix pattern, a part
placement heuristic, a material/colour recipe, a note about how a model family tends to
fail. Never store raw user prompts, secrets or personal data.

```bash
$M kb add --title "<short title>" --text "<1–2 sentence actionable lesson>" \
  --tags "part-placement,materials" --category assembly --model-family "<family>"
```

KB commands: `kb search "<query>" [--k 4] [--max-chars 1200] [--json]`, `kb list`,
`kb stats`, `kb delete <id>`, `kb prune`. Data lives only on this device at
`~/.moldings/kb/entries.jsonl` (override with `MOLDINGS_KB_DIR`).

## Command reference

```text
$M plan --score <0-100> [--model <id>] [--prompt <text>] [--out plan.json] [--json]
$M route --model <id> [--json]
$M init <dir> [--score <S>] [--model <id>] [--name <name>] [--prompt <text>]
$M build <modelDir|module.mjs> [--out <dir>] [--name model.glb] [--json]
$M preview <modelDir|module.mjs> [--views 1|2|4|N] [--size 256] [--ssaa 2]
    [--angles "az,el;..."] [--random N --seed S --min-sep 45] [--filter <name>]
    [--out file] [--export] [--no-ground] [--ground-y 0] [--json]
$M verify <modelDir|module.mjs> [--seed S] [--views 6] [--size 256] [--min-sep 45]
    [--out file] [--filter <name>] [--json]
$M kb search|add|list|stats|delete|prune|path ...
$M agent-run --model <id> --prompt <text> | --prompt-file <file> [--image png]...
    [--provider openai|anthropic|gemini] [--system <text>] [--json]
```

## Editing an existing model

Small change (e.g. "make the tusks longer"): edit the relevant `parts/<name>.mjs` or
`source.mjs`, run `preview` on that part or the whole model, and only rerun `verify`
when placement/shape changed. Structural change: treat as a new task (score → plan →
maybe swarm) in the same folder.

## Reference images

If the user provides an image, or an attached/pasted reference image exists, **read it
first** (silhouette, proportions, colours, materials, style) and pass its description in
the worker briefs. `preview`/`verify` accept no image inputs; it's only for your
analysis.
