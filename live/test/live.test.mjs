import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeConfig, pickModel } from "../src/models.js";
import { parseGuard } from "../src/guard.js";
import { render, esc, compact, ctxLabel, istTime } from "../src/render.js";

test("normalizeConfig reads nested text_config and MoE fields", () => {
  const m = normalizeConfig({ text_config: { num_hidden_layers: 40, hidden_size: 5120, num_attention_heads: 64,
    num_key_value_heads: 1, n_routed_experts: 384, num_experts_per_tok: 6, n_shared_experts: 1, first_k_dense_replace: 3 } });
  assert.equal(m.layers, 40);
  assert.equal(m.kv, 1);
  assert.equal(m.experts, 384);
  assert.equal(m.topk, 6);
  assert.equal(m.shared, 1);
  assert.equal(m.denseFirst, 3);
  assert.equal(m.headDim, 80);
});

test("normalizeConfig maps layer types and sliding patterns", () => {
  const typed = normalizeConfig({ num_hidden_layers: 3, hidden_size: 64, num_attention_heads: 4,
    layer_types: ["sliding_attention", "full_attention", "linear_attention"] });
  assert.deepEqual(typed.types, ["sliding", "full", "linear"]);
  const pattern = normalizeConfig({ num_hidden_layers: 6, hidden_size: 64, num_attention_heads: 4, sliding_window: 512, sliding_window_pattern: 3 });
  assert.deepEqual(pattern.types, ["sliding", "sliding", "full", "sliding", "sliding", "full"]);
});

test("normalizeConfig refuses configs without the essentials", () => {
  assert.equal(normalizeConfig({ model_type: "flung", vocab_size: 151936 }), null);
  assert.equal(normalizeConfig(null), null);
});

test("pickModel skips gated, quantised and config-less repos and keeps the real rank", async () => {
  const list = [
    { id: "a/gated", gated: "auto", safetensors: { total: 1 } },
    { id: "b/Some-GGUF", gated: false, tags: ["gguf"] },
    { id: "c/no-config", gated: false, safetensors: { total: 5e9 } },
    { id: "d/good", gated: false, likes: 10, safetensors: { total: 7e9 } },
  ];
  const fake = async (url) => {
    if (url.includes("/api/models")) return Response.json(list);
    if (url.includes("c/no-config")) return new Response("nope", { status: 404 });
    return Response.json({ num_hidden_layers: 2, hidden_size: 64, num_attention_heads: 4 });
  };
  const m = await pickModel(fake);
  assert.equal(m.id, "d/good");
  assert.equal(m.rank, 4);
});

test("parseGuard handles both Workers AI output shapes", () => {
  assert.deepEqual(parseGuard({ safe: false, categories: ["s2"] }), { safe: false, categories: ["S2"] });
  assert.deepEqual(parseGuard("safe"), { safe: true, categories: [] });
  assert.deepEqual(parseGuard("unsafe\nS9,S1"), { safe: false, categories: ["S9", "S1"] });
  assert.equal(parseGuard("I cannot help"), null);
});

test("formatting", () => {
  assert.equal(compact(1105550933760), "1.1T");
  assert.equal(compact(262144), "262k");
  assert.equal(ctxLabel(131072), "128k");
  assert.equal(ctxLabel(1048576), "1M");
  assert.equal(istTime(Date.UTC(2026, 0, 1, 12, 34)), "18:04 IST");
  assert.equal(esc(`<a&"'>`), "&lt;a&amp;&quot;&#39;&gt;");
});

test("render escapes text from the hub and produces one svg", () => {
  const model = { id: "x/<script>", rank: 1, likes: 1, params: 1e9, fetchedAt: 0,
    ...normalizeConfig({ num_hidden_layers: 4, hidden_size: 64, num_attention_heads: 4, architectures: ["A&B"] }) };
  const svg = render({ model, guard: null, now: 0 });
  assert.ok(svg.startsWith("<svg") && svg.endsWith("</svg>"));
  assert.ok(!svg.includes("<script>"));
  assert.ok(svg.includes("A&amp;B"));
});

test("promptTokens keeps every word with its position, up to 12", async () => {
  const { promptTokens } = await import("../src/render.js");
  const toks = promptTokens("which gpu should I rent to fine-tune a 7b model?");
  assert.deepEqual(toks.map((x) => x.word), ["which", "gpu", "should", "I", "rent", "to", "fine-tune", "a", "7b", "model"]);
  assert.equal(toks[6].start, 27);
  assert.equal(promptTokens("??? !!!").length, 5); // nothing usable falls back to the default tokens
  assert.equal(promptTokens("a b c d e f g h i j k l m n").length, 12);
});
