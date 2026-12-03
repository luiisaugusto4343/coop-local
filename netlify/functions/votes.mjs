// Like / dislike ("você curte meu conteúdo?") — um voto por pessoa (pelo IP, guardado só como hash).
// GET  /api/votes?site=luisin            -> { up, down, mine }
// POST /api/votes?site=luisin {vote}     -> vote = "up" | "down" | "none"
import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";

const SITES = { luisin: "votes-luisin" };
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
};
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

async function count(store, prefix) {
  let n = 0;
  for await (const page of store.list({ prefix, paginate: true })) n += page.blobs.length;
  return n;
}

export default async (req, context) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const site = new URL(req.url).searchParams.get("site") || "";
  if (!SITES[site]) return json({ error: "site" }, 400);
  const store = getStore({ name: SITES[site], consistency: "strong" });

  const ip = context?.ip || req.headers.get("x-nf-client-connection-ip") || "0";
  const who = crypto.createHash("sha256").update("luisin-votes:" + ip).digest("hex").slice(0, 24);
  const has = async (k) => (await store.getMetadata(k)) !== null;

  if (req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const vote = ["up", "down", "none"].includes(body?.vote) ? body.vote : null;
    if (!vote) return json({ error: "vote" }, 400);
    if (vote === "up") { await store.set("up/" + who, "1"); await store.delete("down/" + who); }
    else if (vote === "down") { await store.set("down/" + who, "1"); await store.delete("up/" + who); }
    else { await store.delete("up/" + who); await store.delete("down/" + who); }
  } else if (req.method !== "GET") {
    return json({ error: "method" }, 405);
  }

  const [up, down, mineUp, mineDown] = await Promise.all([
    count(store, "up/"), count(store, "down/"), has("up/" + who), has("down/" + who),
  ]);
  return json({ up, down, mine: mineUp ? "up" : mineDown ? "down" : "none" });
};

export const config = { path: "/api/votes" };
