// Live profile art for github.com/rzeta-10.
//
//   cron, every 30 min   pick the top trending open model on Hugging Face and read its config.json;
//                        run Llama Guard on Workers AI against one curated prompt; save both in KV
//   GET  /art.svg        render the saved state as an animated SVG (?theme=light|dark)
//   POST /beat           optional: the MacBook reports its GPU use (bearer token, every 5 min)
//
// Views only read KV and render, so they stay fast enough for GitHub's image proxy.

import { pickModel } from "./models.js";
import { promptForSlot, runGuard } from "./guard.js";
import { render, renderNotice } from "./render.js";

const PROFILE = "https://github.com/rzeta-10";
const SVG_HEADERS = {
  "content-type": "image/svg+xml; charset=utf-8",
  "cache-control": "no-cache, no-store, must-revalidate, max-age=0",
  expires: "0",
};

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname === "/art.svg" && req.method === "GET") return art(url, env, ctx);
    if (url.pathname === "/beat" && req.method === "POST") return beat(req, env);
    return Response.redirect(PROFILE, 302);
  },
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(refresh(env));
  },
};

async function art(url, env, ctx) {
  const theme = url.searchParams.get("theme") === "dark" ? "dark" : "light";
  const [state, beatState] = await Promise.all([env.LIVE.get("state", "json"), env.LIVE.get("beat", "json")]);
  if (!state?.model) {
    // first run after a deploy: draw once now instead of waiting for the cron, at most once a minute
    if (!(await env.LIVE.get("warming"))) {
      await env.LIVE.put("warming", "1", { expirationTtl: 60 });
      ctx.waitUntil(refresh(env));
    }
    return new Response(renderNotice(theme, "the first blueprint is being drawn; it appears on your next visit"), { headers: SVG_HEADERS });
  }
  return new Response(render({ ...state, beat: beatState, now: Date.now(), theme }), { headers: SVG_HEADERS });
}

export async function refresh(env, now = Date.now()) {
  const prev = (await env.LIVE.get("state", "json")) || {};
  const [model, guard] = await Promise.allSettled([pickModel(), runGuard(env.AI, promptForSlot(now))]);
  // a failed source keeps its last good value; its own timestamp shows how old it is
  const state = {
    model: model.status === "fulfilled" ? model.value : prev.model ?? null,
    guard: guard.status === "fulfilled" ? guard.value : prev.guard ?? null,
    at: now,
  };
  if (model.status === "rejected") console.error("model refresh failed:", model.reason?.message);
  if (guard.status === "rejected") console.error("guard refresh failed:", guard.reason?.message);
  if (state.model) await env.LIVE.put("state", JSON.stringify(state));
}

async function beat(req, env) {
  if (!env.BEAT_TOKEN) return new Response("not enabled", { status: 404 });
  if (!sameText(req.headers.get("authorization") || "", `Bearer ${env.BEAT_TOKEN}`)) return new Response("unauthorized", { status: 401 });
  let body;
  try { body = await req.json(); } catch { return new Response("bad json", { status: 400 }); }
  const gpu = Number(body?.gpu);
  if (!Number.isFinite(gpu) || gpu < 0 || gpu > 100) return new Response("bad gpu value", { status: 400 });
  const chip = String(body?.chip || "").replace(/[^\w .-]/g, "").trim().slice(0, 24);
  await env.LIVE.put("beat", JSON.stringify({ t: Date.now(), gpu: Math.round(gpu), chip }));
  return new Response(null, { status: 204 });
}

function sameText(a, b) {
  const enc = new TextEncoder(), x = enc.encode(a), y = enc.encode(b);
  return x.byteLength === y.byteLength && crypto.subtle.timingSafeEqual(x, y);
}
