// Comentários do site Co-op Local — sem login, só o nome.
// GET    /api/comments            -> lista os comentários (mais novos primeiro)
// POST   /api/comments            -> cria um comentário {name, text, rating, version, website(honeypot)}
// DELETE /api/comments?id=...     -> apaga (precisa do header x-admin-key = ADMIN_KEY)
import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";

// Chave própria do painel do Luisin4343 (só o hash SHA-256 fica aqui; a chave em si não).
const LUISIN_KEY_SHA256 = "79cd7b8348ecf88e24afe5c31d9a5b45165cda7ad93ca52ec137a53795ae32d5";
// Chave própria do Co-op Local (só o hash).
const COOP_KEY_SHA256 = "b3c914c55781f6daf663f0a2730e930236a1d070163659e65840e72f75ed82e0";
const sha = (v) => crypto.createHash("sha256").update(v).digest("hex");

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
  "Access-Control-Allow-Headers": "content-type,x-admin-key",
};
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

// Sites que usam esta API: "coop" (Co-op Local) e "luisin" (portfólio Luisin4343)
const SITES = { coop: "comments", luisin: "comments-luisin" };
const VERSIONS = ["26.2", "1.21.11", "1.21.8", ""];
const PROJECTS = ["", "coop-local", "entresonho", "novos-minerios", "someone-is-watching", "goods-time", "pvp-training", "bounty-hunter", "more-pickaxes", "pode-quebrar", "villagers-customized", "capivaracraft"];
const MAX_LIST = 200;
const COOLDOWN_MS = 45_000;

// Filtro básico de palavrões (pt/en/es). Compara palavras inteiras, sem acento.
const BAD = [
  "caralho","porra","puta","puto","putas","merda","buceta","boceta","viado","arrombado","arrombada","cuzao","fdp","vsf","vtnc","pqp","piranha","retardado","corno","otario","babaca","foder","fodase","punheta",
  "fuck","fucking","fucker","shit","bitch","cunt","nigger","nigga","faggot","fag","retard","whore","slut","dick","pussy","asshole","motherfucker",
  "mierda","pendejo","pendeja","cabron","verga","cono","maricon","joder","gilipollas","culero","chinga","chingada","hijueputa","malparido",
];
const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const hasBad = (s) => {
  const words = norm(s).replace(/[^a-z0-9]+/g, " ").split(" ");
  const joined = norm(s).replace(/[^a-z]/g, "");
  return words.some((w) => BAD.includes(w)) || /nigg|faggot|motherfuck/.test(joined);
};
const hasLink = (s) => /(https?:\/\/|www\.|discord\.gg|\b[a-z0-9-]+\.(com|net|org|gg|xyz|ru|io|br|ly|me)\b)/i.test(s);

const cleanLine = (s, max) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const cleanText = (s, max) =>
  String(s ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);

const pub = (c) => ({ id: c.id, name: c.name, text: c.text, rating: c.rating, version: c.version, project: c.project || "", t: c.t });

export default async (req, context) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const site = new URL(req.url).searchParams.get("site") || "coop";
  if (!SITES[site]) return json({ error: "site" }, 400);
  const store = getStore({ name: SITES[site], consistency: "strong" });

  if (req.method === "GET") {
    const { blobs } = await store.list({ prefix: "c/" });
    const keys = blobs.map((b) => b.key).sort().reverse().slice(0, MAX_LIST);
    const items = (await Promise.all(keys.map((k) => store.get(k, { type: "json" })))).filter(Boolean);
    return json({ comments: items.map(pub) });
  }

  if (req.method === "POST") {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return json({ error: "invalid" }, 400);
    if (body.website) return json({ comment: null }, 201); // robô caiu no honeypot: finge que deu certo

    const name = cleanLine(body.name, 24);
    const text = cleanText(body.text, 600);
    const rating = Math.max(0, Math.min(5, parseInt(body.rating, 10) || 0));
    const version = VERSIONS.includes(body.version) ? body.version : "";
    const project = PROJECTS.includes(body.project) ? body.project : "";

    if (name.length < 2) return json({ error: "name" }, 400);
    if (text.length < 3) return json({ error: "text" }, 400);
    if (hasLink(name) || hasLink(text)) return json({ error: "link" }, 400);
    if (hasBad(name) || hasBad(text)) return json({ error: "bad" }, 400);

    const ip = context?.ip || req.headers.get("x-nf-client-connection-ip") || "0";
    const who = crypto.createHash("sha256").update("cooplocal:" + ip).digest("hex").slice(0, 20);
    const last = await store.get("rl/" + who, { type: "json" });
    if (last && Date.now() - last.t < COOLDOWN_MS) return json({ error: "slow" }, 429);
    await store.setJSON("rl/" + who, { t: Date.now() });

    const t = Date.now();
    const id = `c/${String(t).padStart(15, "0")}-${crypto.randomBytes(4).toString("hex")}`;
    const comment = { id, name, text, rating, version, project, t };
    await store.setJSON(id, comment);
    return json({ comment: pub(comment) }, 201);
  }

  if (req.method === "DELETE") {
    const admin = (process.env.ADMIN_KEY || process.env.LUIS_ADMIN || "").trim();
    const given = (req.headers.get("x-admin-key") || "").trim();
    // cada chave apaga só os comentários do próprio site
    const luisinOk = site === "luisin" && !!given && crypto.timingSafeEqual(Buffer.from(sha(given)), Buffer.from(LUISIN_KEY_SHA256));
    const coopOk = site === "coop" && !!given && crypto.timingSafeEqual(Buffer.from(sha(given)), Buffer.from(COOP_KEY_SHA256));
    const ok =
      luisinOk || coopOk || (admin && given.length === admin.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(admin)));
    if (!ok) return json({ error: "forbidden" }, 403);
    const id = new URL(req.url).searchParams.get("id") || "";
    if (!id.startsWith("c/")) return json({ error: "invalid" }, 400);
    await store.delete(id);
    return json({ deleted: id });
  }

  return json({ error: "method" }, 405);
};

export const config = { path: "/api/comments" };
