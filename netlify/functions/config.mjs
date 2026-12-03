// Configuração dos mods do portfólio Luisin4343 (status Beta/Estável, destaque, novo, escondido).
// GET  /api/config?site=luisin               -> { projects: { <id>: {status, featured, isNew} }, updated }
// PUT  /api/config?site=luisin  (x-admin-key) -> salva a configuração inteira
// POST /api/config?site=luisin&check=1 (x-admin-key) -> { ok: true } se a chave estiver certa
import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";

// Chave própria do painel do Luisin4343 (só o hash SHA-256 fica aqui; a chave em si não).
const LUISIN_KEY_SHA256 = "79cd7b8348ecf88e24afe5c31d9a5b45165cda7ad93ca52ec137a53795ae32d5";
const sha = (v) => crypto.createHash("sha256").update(v).digest("hex");

const SITES = { luisin: "config-luisin" };
const PROJECTS = ["coop-local", "entresonho", "novos-minerios", "someone-is-watching", "goods-time", "pvp-training", "bounty-hunter", "more-pickaxes", "pode-quebrar", "villagers-customized", "capivaracraft"];
const STATUS = ["stable", "beta", "alpha", "soon", "hidden"];
const DEFAULT = { projects: { "coop-local": { status: "stable", featured: true, isNew: false }, entresonho: { status: "beta", featured: false, isNew: false }, "someone-is-watching": { status: "beta", featured: false, isNew: false } }, updated: 0 };

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,PUT,POST,OPTIONS",
  "Access-Control-Allow-Headers": "content-type,x-admin-key",
};
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

const isAdmin = (req) => {
  const admin = (process.env.ADMIN_KEY || process.env.LUIS_ADMIN || "").trim();
  const given = (req.headers.get("x-admin-key") || "").trim();
  if (given && crypto.timingSafeEqual(Buffer.from(sha(given)), Buffer.from(LUISIN_KEY_SHA256))) return true;
  return !!admin && given.length === admin.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(admin));
};

export default async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const url = new URL(req.url);
  const site = url.searchParams.get("site") || "";
  if (!SITES[site]) return json({ error: "site" }, 400);
  const store = getStore({ name: SITES[site], consistency: "strong" });

  if (req.method === "GET") {
    return json((await store.get("config", { type: "json" })) || DEFAULT);
  }
  if (!isAdmin(req)) return json({ error: "forbidden" }, 403);

  if (req.method === "POST" && url.searchParams.get("check")) return json({ ok: true });

  if (req.method === "PUT") {
    const body = await req.json().catch(() => null);
    if (!body || typeof body.projects !== "object") return json({ error: "invalid" }, 400);
    const projects = {};
    for (const id of PROJECTS) {
      const p = body.projects[id] || {};
      projects[id] = {
        status: STATUS.includes(p.status) ? p.status : "stable",
        featured: !!p.featured,
        isNew: !!p.isNew,
      };
    }
    const config = { projects, updated: Date.now() };
    await store.setJSON("config", config);
    return json(config);
  }
  return json({ error: "method" }, 405);
};

export const config = { path: "/api/config" };
