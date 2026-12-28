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
- **Look at every image you rely on.** Read the PNG preview files with your image
  viewer/read tool before judging or continuing. Never claim success without viewing.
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
   (where it sits in the whole), `colours/materials`. Write `<model-dir>/parts.json`.
   Parts should be independently buildable and easy to place (e.g. `base`, `body`,
   `head`, `wings`, `left-leg`, `right-leg`, `lid`, `handle`).
2. Spawn up to `plan.agents` worker agents concurrently, using the host harness's
   subagent/agent tool (for example: **Vorkspace/ZCode** `Agent` tool; **Claude Code**
   `Task`; **Codex** `spawn_agent`; **Cursor** `Task`; **OpenCode** `task`). Fill
   `templates/WORKER.md` (in the engine repo) per worker: part name, file path, brief,
   origin/scale, placement hint, style, budget (`workerTimeBudgetSec`,
   `maxIterationsPerWorker`), and the commands below.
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

Quick full-model preview (one PNG, several views):

```bash
$M preview <model-dir> --views 4 --size 256 --out <model-dir>/previews/overview.png --json
```

Read the PNG. Fix the biggest issues (placement, proportions, silhouette, colours).
Inspect a single part in isolation with `--filter <name>`. Iterate as `detailLevel`
demands (`draft` = one pass; `standard` = a couple; `high` = refine until finished).

`--views 4` sheet layout: 1 = front-right 3/4, 2 = back-left 3/4, 3 = front, 4 = top.

## Step 5 — final 6-angle check (always required)

```bash
$M verify <model-dir> --size 256 --out <model-dir>/previews/final-6.png --json
```

`verify` picks **6 random directions with ≥ 45° separation** (mixed elevations), renders
them into one labeled sheet (digits 1–6) and reports bounds checks
(`restsOnFloor`, `centeredXZ`, triangle count).

Look at every numbered view. Check in particular:

- every part from `parts.json` is present and visible from a sensible angle;
- **placement & alignment**: parts touch / connect correctly, nothing floats, clips
  badly or is offset; symmetry holds where expected;
- **proportions** match the prompt / reference (relative sizes, height/width ratios);
- model rests on the floor (`y = 0`) and is centred (unless the user asked otherwise);
- colours / materials and overall silhouette read like the requested asset.

If something is off: write a short fix list (≤ 5 precise items), apply it (to workers or
directly), rebuild the preview and run `verify` again. Prefer at most 2–3 final rounds.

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
