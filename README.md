# Moldings

<img src="icon.png" width="104" alt="Moldings icon" align="right" />

**Code-first 3D modeling — as a skill + engine for any coding harness.**

Moldings turns a coding agent into a 3D modeler: the agent writes Three.js code, the
engine builds a GLB, renders fast contact-sheet PNGs so the agent can *see* and iterate,
and (when the model allows it) runs a swarm of worker agents under a head orchestrator.
Everything runs locally with zero dependencies — Three.js r187 and GLTFExporter are
bundled.

```
prompt ──> complexity score (0–100) ──> execution plan
             ├─ single-agent  (Claude Opus, any Gemini, ChatGPT Astra)
             └─ swarm         (every other model: workers + head orchestrator)
                   │
          parts/*.mjs (worker agents) ──> assemble source.mjs
                   │
          fast 4-view previews ──> orchestrator reviews & interrupts
                   │
          final check: 6 random angles (≥45° apart) ──> build model.glb
                   │
          local learning KB (~/.moldings/kb) for next time
```

## What's in the box

| Feature | What it does |
| --- | --- |
| **Three.js → GLB** | Bundled Three.js r187 + `GLTFExporter`. Any module exporting `build(THREE)` → `model.glb` + `asset.json` (bounds, triangle/mesh/material stats). |
| **Fast previews** | A dependency-free CPU rasterizer renders the in-memory scene straight from geometry into labeled PNG contact sheets — no GPU, no browser, no GLB round-trip. Used mid-progress and for final review. |
| **Complexity benchmark** | The AI gives a quick 0–100 score right after the prompt. Deterministic bands turn it into: number of parts, number of worker agents, review cadence, per-worker time budget, total budget and detail level. |
| **Swarm orchestration** | For every model except **Claude Opus, any Gemini model and ChatGPT Astra**, multiple worker agents each build one part (`parts/<part>.mjs`) while a head orchestrator polls previews every `reviewEverySeconds`, gives short feedback, interrupts/reassigns runaway workers and assembles the model. Exempt models run single-agent; **Claude Opus never spawns subagents/swarms** (no excess usage). |
| **Moldings SDK** | Bundled thin helper layer (`import … from "moldings/sdk"`): `roundedBox`, `extrudeProfile`, `lathe`, `tube`, `cylinder`, `sphere`, `torus`, `capsule`; precision helpers `placeOn`, `stack`, `snapToFloor`, `centerOn`, `mirror`, `radialArray`, `linearArray`; `material`/`mesh`/`group`; `bounds`, `measure`, `validateScene`. Smooth defaults by construction; returns normal Three.js objects, raw `THREE.*` always available. |
| **Precision & style guidance** | The skill demands **pixel-accurate assembly** (shared dimension sheet, exact mates, flush or tiny-embed joints, anchor-based placement, no gaps/floating/clipping) and **no rigid low-poly / blocky primitives unless the user explicitly asked for that style** — default to smooth refined forms (24–64 segments, bevels, layered detail). It also tells the agent to judge the painted model and watch for blurry / stretched textures. |
| **Final 6-angle check** | `verify` picks **6 random view directions with ≥ 45° minimum pairwise separation** and mixed elevations (randomly rotated octahedron), renders one labeled sheet, and reports floor/centering/triangle checks. The orchestrator checks every part for placement, alignment and proportions. |
| **Local self-improvement KB** | A small local RAG knowledge base at `~/.moldings/kb/entries.jsonl` (per device, never uploaded). Retrieved before planning, updated after finished work with 0–3 validated, distilled lessons. BM25-style lexical search, dedupe/merge, prune. |
| **Optional API runner** | If a harness has no subagent tool (or you prefer), `moldings agent-run` calls an OpenAI-compatible, Anthropic or Gemini API directly with env keys and inline images. |

## Quick start

Requires **Node.js >= 20**. No `npm install` needed.

```bash
git clone <this-repo-url> moldings
cd moldings

# 1. Score the task and make a plan (the agent supplies the 0–100 score)
node bin/moldings.mjs plan --score 63 --model "deepseek-v4.1-flash" --prompt "a brass desk lantern"

# 2. (optional) local lessons
node bin/moldings.mjs kb search "lantern glass metal" --k 4

# 3. Build / preview / verify / export
node bin/moldings.mjs preview examples/lantern/source.mjs --views 4 --size 256 --out /tmp/lantern.png
node bin/moldings.mjs verify  examples/lantern/source.mjs --out /tmp/lantern-6.png
node bin/moldings.mjs build   examples/lantern/source.mjs --out /tmp/lantern-build
```

Point your coding agent at [`SKILL.md`](./SKILL.md) (e.g. add it to the harness's skill
folder, or paste its path) and give it a modeling prompt. The skill teaches the agent
the whole protocol: score → plan → KB recall → swarm or single → previews → final
6-angle check → export → learn. Worker brief template: [`templates/WORKER.md`](./templates/WORKER.md).

## CLI reference

```text
moldings plan --score <0-100> [--model <id>] [--prompt <text>] [--out plan.json] [--json]
moldings route --model <id> [--json]
moldings init <dir> [--score <S>] [--model <id>] [--name <name>] [--prompt <text>] [--json]
moldings build <modelDir|module.mjs> [--out <dir>] [--name model.glb] [--json]
moldings preview <modelDir|module.mjs> [--views 1|2|4|N] [--size 256] [--ssaa 2]
                 [--angles "az,el;..."] [--random N --seed S --min-sep 45]
                 [--filter <name>] [--out file] [--export] [--no-ground] [--ground-y 0]
moldings verify <modelDir|module.mjs> [--seed S] [--views 6] [--size 256] [--min-sep 45]
                [--out file] [--filter <name>] [--json]
moldings kb search <query> [--k 4] [--max-chars 1200] [--json]
moldings kb add --title <t> --text <text> [--tags a,b] [--category c] [--model-family f]
moldings kb list|stats|path|prune [--json]
moldings kb delete <id>
moldings agent-run --model <id> --prompt <text> | --prompt-file <file>
                   [--image png]... [--provider openai|anthropic|gemini] [--system <text>]
                   [--max-tokens 2048] [--temperature 0.2] [--json]
```

### Plan bands

| Score | Band | Parts | Agents | Review every | Iter/worker | Worker budget | Total | Detail |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0–20 | simple | 1 | 2 | 90 s | 2 | 60 s | 240 s | draft |
| 21–40 | basic | 3 | 2 | 75 s | 3 | 90 s | 360 s | standard |
| 41–60 | moderate | 5 | 3 | 60 s | 3 | 150 s | 480 s | standard |
| 61–80 | complex | 8 | 4 | 45 s | 4 | 210 s | 720 s | high |
| 81–100 | intricate | 12 | 6 | 30 s | 5 | 300 s | 900 s | high |

Routing: **Claude Opus** (any), **any Gemini**, **ChatGPT Astra** → `single` (agents = 1,
no subagents — on Opus this is a hard guard to avoid excessive usage). Every other model
(or no model id) → `swarm`.

### Prompt score overrides

The user's prompt can override the quick estimate: explicit instructions like “score
this to 100 complexity” or “complexity: 85” set that score, and full-effort wording
(“give it your all”, “go all out”, “maximum effort”, “don’t hold back”, “as detailed as
possible”) forces **100**. Pass the user's prompt with `plan --prompt "<text>"`; the plan
records `scoreOverride` when this happens.

### Optional API runner env vars

| Provider | Env |
| --- | --- |
| OpenAI-compatible | `OPENAI_API_KEY`, optional `OPENAI_BASE_URL` (or `MOLDINGS_API_KEY` / `MOLDINGS_API_BASE_URL`) |
| Anthropic | `ANTHROPIC_API_KEY` |
| Gemini | `GEMINI_API_KEY` or `GOOGLE_API_KEY` |

## Moldings SDK (bundled helpers)

Source modules can import the helper SDK with a bare specifier (the engine's loader
resolves `moldings/sdk` and `three` to the bundled copies — nothing to install):

```js
import {
  roundedBox, lathe, material, mesh, group,
  placeOn, snapToFloor, centerOn, radialArray, validateScene,
} from "moldings/sdk";

export default function build(THREE) {
  const root = group("lantern");
  const base = mesh("base", roundedBox({ width: 1.2, height: 0.12, depth: 1.2, radius: 0.2, bevel: 0.025 }), material({ color: 0x2e3440 }));
  const body = mesh("body", lathe({ points: [[0, 0], [0.22, 0.02], [0.3, 0.2], [0.16, 0.5], [0, 0.52]], segments: 56 }), material({ color: 0xd9a45b }));
  placeOn(body, base, { gap: 0 });
  root.add(base, body);
  snapToFloor(root);
  centerOn(root);
  validateScene(root); // { ok, errors, warnings, stats }
  return root;
}
```

| Group | Helpers |
| --- | --- |
| Geometry (→ `THREE.BufferGeometry`, exact dims) | `roundedBox`, `extrudeProfile`, `lathe`, `tube`, `cylinder`, `sphere`, `torus`, `capsule` |
| Placement (→ object, exact math) | `placeOn(obj, support, { gap, center, dx, dz })`, `stack([…], { gap })`, `snapToFloor`, `centerOn`, `mirror`, `radialArray`, `linearArray` |
| Scene / material | `mesh(name, geo, mat)`, `group(name, children)`, `material({ color, roughness, metalness, … })` |
| Measure / QA | `bounds`, `measure`, `validateScene` (off-floor, off-centre, unnamed, duplicate names, non-finite or degenerate triangles) |

Everything returns ordinary Three.js objects, so raw `THREE.*` can be mixed in freely.
Demo: [`examples/sdk-demo/source.mjs`](./examples/sdk-demo/source.mjs).

## Source module contract

```js
// source.mjs  (or parts/<name>.mjs)
export default function build(THREE) {
  const group = new THREE.Group();
  group.name = "asset";
  // ...BoxGeometry, LatheGeometry, ExtrudeGeometry, TubeGeometry, LatheGeometry,
  //    BufferGeometry, Shape, InstancedMesh, CatmullRomCurve3, CanvasTexture, ...
  return group; // THREE.Group | Mesh | Scene, or { scene | object }
}
```

- Units **metres**, **+Y up**, model rests on **y = 0**, centred on **x/z**.
- `import * as THREE from "three"` resolves to bundled Three.js r187
  (`three/addons/*` → bundled addons; currently `GLTFExporter` is included).
- `build` writes `model.glb` (glTF 2.0 binary, sha checkable bytes) and `asset.json`:
  `{ file, bytes, triangles, meshes, materials, bounds{min,max,size,center}, upAxis, unit }`.
- Empty/degenerate bounds fail instead of writing a broken GLB.

## Precision, assembly & style defaults

The skill encodes three hard quality bars:

- **Fit to the pixel.** All metric dimensions live in one shared
  `parts/dimensions.mjs`; mating parts match exactly (same radius, contact plane, axis);
  contacts are flush or a tiny deliberate embed (2–5 mm) — no hairline gaps, floating
  parts or unintended clipping. Parts have meaningful local origins (mount points) and
  are placed from measured bounds/anchors with real numbers, then checked again in
  renders (`preview --filter`, `verify`).
- **No rigid low-poly shapes by default.** Raw boxy slabs, sharp un-beveled edges and
  low segment counts are only allowed when the user explicitly asks for a low-poly /
  voxel / blocky / retro style. Otherwise: smooth silhouettes (cylinders/spheres 24–64
  segments, lathe/extrude/curve forms), bevels/chamfers, layered detail.
- **Judge the painted model.** Colours, materials and painted/textured surfaces are
  checked against the prompt/reference — crisp details, no blurry or low-resolution
  textures, no stretched UVs or muddy patches.

## Fast preview renderer

`src/render.mjs` is a small pure-JS software rasterizer: triangle setup in world space
once, then z-buffered rasterization per view at `tileSize × ssaa` with box-filter
downsampling, a procedural checker floor (ground contact), gradient background, simple
key/fill/back lighting, vertex-colour interpolation (smooth normals if present) and
numbered tiles in one contact sheet PNG.

- 4-view sheet: `1` front-right 3/4, `2` back-left 3/4, `3` front, `4` top.
- 2-view sheet for workers: two opposite 3/4 views.
- `verify` uses a random 3D rotation of the octahedron axes (`±X ±Y ±Z`) plus small
  jitter — 6 views, guaranteed ≥ 45° apart, naturally mixed elevations, fresh each run
  (seed with `--seed` to reproduce).
- **Limits:** it shades using `material.color` and vertex normals; UV textures are not
  sampled (use material colours for what you need to see). It is for iteration/QA, not
  marketing stills; a separate renderer (e.g. Blender/vork) can be used for beauty shots.

## Self-improvement knowledge base

- Location: `~/.moldings/kb/entries.jsonl` (Windows: `%USERPROFILE%\.moldings\kb`).
  Override with `MOLDINGS_KB_DIR`. Local to this device, never uploaded.
- Entry shape: `{ id, title, text, tags[], category, modelFamily, source, uses,
  createdAt, updatedAt, lastUsedAt }`.
- Retrieval: tokenizer (ASCII words + CJK unigrams/bigrams), stopwords removed, BM25-ish
  ranking over title×3 / tags×2.5 / category×2 / text, light recency+usage boost,
  `k` and character-budget capped. Empty if nothing matches.
- Writes: `addKbEntry` dedupes identical or near-duplicate text (token Jaccard > 0.75)
  by merging tags and keeping the longer text; `prune`/caps keep the most used/recent.

## Repository layout

```
bin/moldings.mjs          CLI entry
icon.png                  repository icon (glossy black cube with M on each face)
sdk/index.mjs             Moldings SDK (geometry builders, placement, validation)
src/plan.mjs              complexity bands + model routing
src/scene.mjs             load scene (loader hook, FileReader polyfill), analyze
src/build.mjs             GLB export + asset.json
src/render.mjs            CPU rasterizer + contact sheets
src/angles.mjs            random well-separated view directions
src/png.mjs               minimal PNG encoder (zlib)
src/kb.mjs                local learning knowledge base
src/agent-run.mjs         optional API runner (OpenAI-compatible / Anthropic / Gemini)
src/cli.mjs               commands
src/util.mjs              argv, seeded RNG, atomic writes
templates/                source.mjs, part.mjs, WORKER.md
examples/lantern/         demo Three.js asset
test/                     node --test suite
vendor/three/             Three.js r187 (MIT) — build + GLTFExporter
SKILL.md                  agent-facing instructions (the skill)
```

## Tests

```bash
npm test        # node --test
```

## License

MIT. Three.js is MIT (see `vendor/three/LICENSE`). Not affiliated with Meshy, Tripo or
any paid 3D generation service; Moldings never calls them.
