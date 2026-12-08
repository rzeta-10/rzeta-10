// Picks the top trending open text-generation model on the Hugging Face Hub and reads its
// architecture from its real config.json. Pure module: no Cloudflare imports, so Node can run it.

const LIST_URL =
  "https://huggingface.co/api/models?sort=trendingScore&limit=40&filter=text-generation" +
  "&expand[]=safetensors&expand[]=gated&expand[]=tags&expand[]=likes&expand[]=trendingScore";
const HEADERS = { "user-agent": "profile-art-worker" };

// quantised re-uploads and "uncensored" finetunes are not what a profile should feature
const SKIP_NAME = /uncensored|abliterat|nsfw|erotic|gguf|awq|gptq|exl2|mlx|bnb|[48]bit/i;
const SKIP_TAGS = ["gguf", "not-for-all-audiences"];
const VALID_ID = /^[\w.-]+\/[\w.-]+$/;
const MAX_CONFIG_FETCHES = 8; // keeps one refresh well under the Worker subrequest limit

export async function pickModel(fetchImpl = fetch) {
  const res = await fetchImpl(LIST_URL, { headers: HEADERS });
  if (!res.ok) throw new Error(`hub list ${res.status}`);
  const list = await res.json();

  let fetched = 0;
  for (let i = 0; i < list.length && fetched < MAX_CONFIG_FETCHES; i++) {
    const m = list[i];
    const tags = m.tags || [];
    if (m.private || m.gated !== false || !VALID_ID.test(m.id) || SKIP_NAME.test(m.id)) continue;
    if (SKIP_TAGS.some((t) => tags.includes(t)) || !m.safetensors?.total) continue;

    fetched++;
    const c = await fetchImpl(`https://huggingface.co/${m.id}/resolve/main/config.json`, { headers: HEADERS });
    if (!c.ok) continue;
    let config;
    try { config = await c.json(); } catch { continue; }
    const spec = normalizeConfig(config);
    if (!spec) continue;
    // rank is the model's real position in the trending list, skipped entries included
    return { id: m.id, rank: i + 1, likes: m.likes || 0, params: m.safetensors.total, ...spec, fetchedAt: Date.now() };
  }
  throw new Error("no usable trending model");
}

const int = (v) => (Number.isInteger(v) && v > 0 ? v : null);
const first = (...vs) => vs.find((v) => v != null) ?? null;

// Maps the many config.json dialects onto one shape. Returns null when the essentials are missing,
// so the caller moves on to the next model instead of drawing something made up.
export function normalizeConfig(config) {
  if (!config || typeof config !== "object") return null;
  const t = config.text_config || config.llm_config || config.language_config || config;

  const layers = int(first(t.num_hidden_layers, t.n_layer, t.num_layers));
  const d = int(first(t.hidden_size, t.n_embd, t.d_model));
  const q = int(first(t.num_attention_heads, t.n_head));
  if (!layers || !d || !q || layers > 512) return null;

  const kv = Math.min(q, int(t.num_key_value_heads) || (t.multi_query ? 1 : q));
  const experts = int(first(t.num_experts, t.num_local_experts, t.n_routed_experts, t.moe_num_experts)) || 0;
  const inter = int(first(t.intermediate_size, t.ffn_dim, t.n_inner)) || 4 * d;

  let types = Array(layers).fill("full");
  if (Array.isArray(t.layer_types) && t.layer_types.length === layers) {
    types = t.layer_types.map((s) =>
      /linear|mamba|ssm|recurrent|delta/i.test(s) ? "linear" : /sliding|local|chunk/i.test(s) ? "sliding" : "full");
  } else if (int(t.sliding_window_pattern) && t.sliding_window) {
    const p = t.sliding_window_pattern;
    types = types.map((_, i) => ((i + 1) % p === 0 ? "full" : "sliding"));
  }

  return {
    arch: config.architectures?.[0] || t.architectures?.[0] || t.model_type || config.model_type || "unknown",
    layers,
    d,
    q,
    kv,
    headDim: int(t.head_dim) || Math.round(d / q),
    kvRank: int(t.kv_lora_rank),
    types,
    slidingWindow: int(t.sliding_window),
    experts,
    topk: experts ? Math.min(experts, int(first(t.num_experts_per_tok, t.moe_topk, t.top_k)) || 1) : 0,
    shared: experts ? int(first(t.n_shared_experts, t.num_shared_experts)) || (t.shared_expert_intermediate_size ? 1 : 0) : 0,
    denseFirst: experts ? Math.min(layers, int(t.first_k_dense_replace) || 0) : 0,
    inter,
    moeInter: int(t.moe_intermediate_size) || inter,
    ctx: int(first(t.max_position_embeddings, t.n_positions, t.seq_length)),
    vocab: int(first(t.vocab_size, config.vocab_size)),
    dtype: first(t.torch_dtype, t.dtype, config.torch_dtype, config.dtype),
  };
}
