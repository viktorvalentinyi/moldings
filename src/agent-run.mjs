// Optional built-in API runner: spawn an agent turn directly against a model API.
//
// Primary multi-agent path is the host harness's own subagent tool (the skill tells the
// orchestrating agent to spawn worker subagents). When a harness has no subagent tool —
// or when explicitly preferred — `moldings agent-run` calls a model API directly using
// env credentials:
//   OPENAI_API_KEY + (optional OPENAI_BASE_URL)         OpenAI-compatible chat/completions
//   ANTHROPIC_API_KEY                                   Anthropic messages
//   GEMINI_API_KEY / GOOGLE_API_KEY                     Google Generative Language API
//   MOLDINGS_API_KEY / MOLDINGS_API_BASE_URL            override key/base for openai-compatible
// Images are passed inline (base64) so a vision model can inspect preview PNGs.

import { readFileSync } from "node:fs";
import { extname } from "node:path";

function mimeForPath(path) {
  switch (extname(path).toLowerCase()) {
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    case ".gif":
      return "image/gif";
    default:
      return "image/png";
  }
}

export function loadImages(paths = []) {
  return paths.map((path) => ({
    path,
    mime: mimeForPath(path),
    dataBase64: readFileSync(path).toString("base64"),
  }));
}

export function inferProvider({ provider, model }) {
  if (provider && provider !== "auto") return provider;
  const id = String(model ?? "");
  if (/\bgemini\b/i.test(id)) return "gemini";
  if (/claude|opus|sonnet|haiku/i.test(id)) return "anthropic";
  if (/\b(astra|gpt|o[1-9]|chatgpt)\b/i.test(id)) return "openai";
  if (process.env.ANTHROPIC_API_KEY && !process.env.OPENAI_API_KEY && !process.env.GEMINI_API_KEY) {
    return "anthropic";
  }
  if ((process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY) && !process.env.OPENAI_API_KEY) {
    return "gemini";
  }
  return "openai";
}

async function readErrorBody(response) {
  try {
    const text = await response.text();
    return text.slice(0, 800);
  } catch {
    return "";
  }
}

function flattenContent(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === "string" ? part : part?.text ?? part?.content ?? ""))
      .join("");
  }
  return content == null ? "" : JSON.stringify(content);
}

async function callOpenAi({ model, system, prompt, images, maxTokens, temperature }) {
  const base = (
    process.env.MOLDINGS_API_BASE_URL ||
    process.env.OPENAI_BASE_URL ||
    "https://api.openai.com/v1"
  ).replace(/\/+$/, "");
  const key = process.env.MOLDINGS_API_KEY || process.env.OPENAI_API_KEY;
  if (!key) throw new Error("OPENAI_API_KEY (or MOLDINGS_API_KEY) is not set");
  if (!model) throw new Error("--model is required for the OpenAI-compatible runner");
  const content = [{ type: "text", text: prompt }];
  for (const image of images) {
    content.push({
      type: "image_url",
      image_url: { url: `data:${image.mime};base64,${image.dataBase64}` },
    });
  }
  const messages = [];
  if (system) messages.push({ role: "system", content: system });
  messages.push({ role: "user", content });
  const body = { model, messages, max_tokens: maxTokens, temperature };
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`OpenAI-compatible API ${res.status}: ${await readErrorBody(res)}`);
  const data = await res.json();
  return flattenContent(data?.choices?.[0]?.message?.content) || JSON.stringify(data);
}

async function callAnthropic({ model, system, prompt, images, maxTokens, temperature }) {
  const base = (process.env.MOLDINGS_ANTHROPIC_BASE_URL || "https://api.anthropic.com").replace(
    /\/+$/,
    "",
  );
  const key = process.env.ANTHROPIC_API_KEY || process.env.MOLDINGS_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY is not set");
  if (!model) throw new Error("--model is required for the Anthropic runner");
  const content = [{ type: "text", text: prompt }];
  for (const image of images) {
    content.push({
      type: "image",
      source: { type: "base64", media_type: image.mime, data: image.dataBase64 },
    });
  }
  const body = {
    model,
    max_tokens: maxTokens,
    temperature,
    messages: [{ role: "user", content }],
    ...(system ? { system } : {}),
  };
  const res = await fetch(`${base}/v1/messages`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Anthropic API ${res.status}: ${await readErrorBody(res)}`);
  const data = await res.json();
  return flattenContent(data?.content) || JSON.stringify(data);
}

async function callGemini({ model, system, prompt, images, maxTokens, temperature }) {
  const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.MOLDINGS_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY (or GOOGLE_API_KEY) is not set");
  if (!model) throw new Error("--model is required for the Gemini runner");
  const base = (
    process.env.MOLDINGS_GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta"
  ).replace(/\/+$/, "");
  const parts = [{ text: prompt }];
  for (const image of images) {
    parts.push({ inline_data: { mime_type: image.mime, data: image.dataBase64 } });
  }
  const body = {
    contents: [{ role: "user", parts }],
    generationConfig: { maxOutputTokens: maxTokens, temperature },
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
  };
  const url = `${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Gemini API ${res.status}: ${await readErrorBody(res)}`);
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("");
  return text || JSON.stringify(data);
}

/** Run one agent turn. Returns { provider, model, text }. */
export async function runAgent({
  model,
  provider = "auto",
  system = undefined,
  prompt,
  imagePaths = [],
  maxTokens = 2048,
  temperature = 0.2,
} = {}) {
  if (!prompt || !String(prompt).trim()) throw new Error("prompt is required");
  const chosen = inferProvider({ provider, model });
  const images = loadImages(imagePaths);
  const args = { model, system, prompt: String(prompt), images, maxTokens, temperature };
  let text;
  if (chosen === "anthropic") text = await callAnthropic(args);
  else if (chosen === "gemini") text = await callGemini(args);
  else if (chosen === "openai") text = await callOpenAi(args);
  else throw new Error(`unknown provider "${chosen}" (use openai | anthropic | gemini)`);
  return { provider: chosen, model: model ?? null, text };
}
