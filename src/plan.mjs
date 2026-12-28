// Complexity benchmark -> execution plan, and model routing.
//
// Right after a prompt arrives the orchestrating AI gives a quick 0-100 complexity
// score following the rubric in SKILL.md. `buildPlan` turns that score into concrete
// numbers: how many parts the model is split into, how many worker agents run, how
// often output is reviewed, and the per-worker / total time budgets.
//
// Model routing: Claude Opus, any Gemini model and ChatGPT Astra skip the swarm and
// run a single agent; every other model uses multiple worker agents + a head
// orchestrator.

export const MODEL_EXEMPTIONS = [
  { name: "claude-opus", pattern: /(^|[^a-z])claude[^a-z0-9]*(?:[a-z0-9.-]*[-_])?opus\b|\bopus\b/i },
  { name: "gemini", pattern: /\bgemini\b/i },
  { name: "chatgpt-astra", pattern: /\bastra\b/i },
];

/** Returns the routing mode for a model id: "single" for exempt models, "swarm" otherwise. */
export function routeModel(modelId) {
  const id = String(modelId ?? "").trim();
  if (!id) {
    return {
      model: null,
      mode: "swarm",
      reason: "no model id given — defaulting to swarm (any non-exempt model uses multiple agents)",
      exempt: false,
    };
  }
  for (const exemption of MODEL_EXEMPTIONS) {
    if (exemption.pattern.test(id)) {
      return {
        model: id,
        mode: "single",
        reason: `${exemption.name} models run single-agent (no swarm)`,
        exempt: true,
      };
    }
  }
  return {
    model: id,
    mode: "swarm",
    reason: "not an exempt model (Opus / Gemini / Astra) — multiple agents are created",
    exempt: false,
  };
}

/**
 * Score bands. `parts` is the target number of independent sub-models, `agents` the
 * target number of worker agents on the swarm path, `reviewEverySeconds` how often the
 * orchestrator must pull and inspect worker output, and `workerTimeBudgetSec` the
 * per-worker wall-clock cap before the orchestrator must interrupt.
 */
export const PLAN_BANDS = [
  {
    min: 0,
    max: 20,
    label: "simple",
    parts: 1,
    agents: 2,
    maxIterationsPerWorker: 2,
    reviewEverySeconds: 90,
    workerTimeBudgetSec: 60,
    totalTimeBudgetSec: 240,
    detailLevel: "draft",
  },
  {
    min: 21,
    max: 40,
    label: "basic",
    parts: 3,
    agents: 2,
    maxIterationsPerWorker: 3,
    reviewEverySeconds: 75,
    workerTimeBudgetSec: 90,
    totalTimeBudgetSec: 360,
    detailLevel: "standard",
  },
  {
    min: 41,
    max: 60,
    label: "moderate",
    parts: 5,
    agents: 3,
    maxIterationsPerWorker: 3,
    reviewEverySeconds: 60,
    workerTimeBudgetSec: 150,
    totalTimeBudgetSec: 480,
    detailLevel: "standard",
  },
  {
    min: 61,
    max: 80,
    label: "complex",
    parts: 8,
    agents: 4,
    maxIterationsPerWorker: 4,
    reviewEverySeconds: 45,
    workerTimeBudgetSec: 210,
    totalTimeBudgetSec: 720,
    detailLevel: "high",
  },
  {
    min: 81,
    max: 100,
    label: "intricate",
    parts: 12,
    agents: 6,
    maxIterationsPerWorker: 5,
    reviewEverySeconds: 30,
    workerTimeBudgetSec: 300,
    totalTimeBudgetSec: 900,
    detailLevel: "high",
  },
];

export function bandForScore(score) {
  const s = validateScore(score);
  return PLAN_BANDS.find((band) => s >= band.min && s <= band.max) ?? PLAN_BANDS[PLAN_BANDS.length - 1];
}

export function validateScore(score) {
  const n = typeof score === "number" ? score : Number.parseFloat(String(score ?? ""));
  if (!Number.isFinite(n)) {
    throw new Error(`complexity score must be a number 0-100, got: ${String(score)}`);
  }
  if (n < 0 || n > 100) {
    throw new Error(`complexity score must be between 0 and 100, got: ${n}`);
  }
  return Math.round(n);
}

export function buildPlan({ score, model, prompt } = {}) {
  const s = validateScore(score);
  const band = bandForScore(s);
  const route = routeModel(model);
  const agents = route.mode === "single" ? 1 : band.agents;
  return {
    version: 1,
    score: s,
    band: band.label,
    mode: route.mode,
    model: route.model,
    modelRule: route.reason,
    prompt: typeof prompt === "string" && prompt.trim() ? prompt.trim() : undefined,
    parts: band.parts,
    agents,
    maxIterationsPerWorker: band.maxIterationsPerWorker,
    reviewEverySeconds: band.reviewEverySeconds,
    workerTimeBudgetSec: band.workerTimeBudgetSec,
    totalTimeBudgetSec: band.totalTimeBudgetSec,
    detailLevel: band.detailLevel,
    finalCheck: { views: 6, minSeparationDeg: 45 },
    knowledgeBase: { topK: 4, maxChars: 1200 },
    createdAt: new Date().toISOString(),
  };
}

export function formatPlan(plan) {
  const lines = [
    `complexity ${plan.score}/100 (${plan.band}) -> ${plan.mode === "single" ? "SINGLE AGENT" : "MULTI-AGENT SWARM"}`,
    `model: ${plan.model ?? "(unspecified)"} — ${plan.modelRule}`,
    `parts: ${plan.parts} | worker agents: ${plan.agents} | detail: ${plan.detailLevel}`,
    `review cadence: every ${plan.reviewEverySeconds}s | max iterations/worker: ${plan.maxIterationsPerWorker}`,
    `time budget: ${plan.workerTimeBudgetSec}s per worker, ${plan.totalTimeBudgetSec}s total`,
    `final check: ${plan.finalCheck.views} random angles, min separation ${plan.finalCheck.minSeparationDeg}°`,
  ];
  return lines.join("\n");
}
