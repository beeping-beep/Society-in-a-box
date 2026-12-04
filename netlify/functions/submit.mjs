// Golfers send in their own hole-by-hole cards; the organiser checks and approves them.
//   POST   /api/submit/:slug   { outing, player, marker, gross[18], claimed }   (anyone with the link)
//   GET    /api/submit/:slug?outing=ID                                      (organiser PIN)
//   DELETE /api/submit/:slug?outing=ID&player=ID                            (organiser PIN)
// Cards wait in their own keys (sub/<slug>/<outing>/<player>) and never touch the table
// until the organiser uses them, so a sent card can't change results on its own.
import { db, ensureEU, okSlug, isOrganiser, json, sleep } from "../lib/sib.mjs";

const okId = (s) => typeof s === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(s);

function cleanGross(g) {
  if (!Array.isArray(g) || g.length !== 18) return null;
  const out = [];
  for (const v of g) {
    if (v === "NR") out.push("NR");
    else if (Number.isInteger(v) && v >= 1 && v <= 20) out.push(v);
    else return null;
  }
  return out;
}

export default async (req, context) => {
  const slug = context.params.slug;
  if (!okSlug(slug)) return json({ error: "not_found" }, 404);
  await ensureEU();
  const store = db();
  const url = new URL(req.url);

  if (req.method === "POST") {
    let body;
    try { body = await req.json(); } catch { return json({ error: "bad_json" }, 400); }
    const { outing, player } = body || {};
    if (!okId(outing) || !okId(player)) return json({ error: "bad_request" }, 400);
    const gross = cleanGross(body.gross);
    if (!gross) return json({ error: "Every hole needs a score (or P for a pick-up)" }, 400);
    const data = await store.get(`soc/${slug}`, { type: "json" });
    if (!data) return json({ error: "not_found" }, 404);
    const o = (data.outings || []).find((x) => x && x.id === outing);
    if (!o) return json({ error: "That outing isn't on the fixture list" }, 400);
    if (!(data.players || []).some((p) => p && p.id === player)) return json({ error: "That player isn't in the society" }, 400);
    const marker = okId(body.marker) && (data.players || []).some((p) => p.id === body.marker) ? body.marker : null;
    const claimed = Number.isInteger(body.claimed) && body.claimed >= 0 && body.claimed <= 80 ? body.claimed : null;
    await store.setJSON(`sub/${slug}/${outing}/${player}`, {
      outing, player, marker, gross, claimed, at: new Date().toISOString(),
    });
    return json({ ok: true });
  }

  const pin = req.headers.get("x-pin") || "";
  if (!(await isOrganiser(store, slug, pin))) {
    await sleep(500);
    return json({ error: "not_organiser" }, 401);
  }
  const outing = url.searchParams.get("outing") || "";
  if (!okId(outing)) return json({ error: "bad_request" }, 400);

  if (req.method === "GET") {
    const { blobs } = await store.list({ prefix: `sub/${slug}/${outing}/` });
    const cards = [];
    for (const b of blobs) {
      const c = await store.get(b.key, { type: "json" });
      if (c) cards.push(c);
    }
    cards.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    return json({ cards });
  }

  if (req.method === "DELETE") {
    const player = url.searchParams.get("player") || "";
    if (!okId(player)) return json({ error: "bad_request" }, 400);
    await store.delete(`sub/${slug}/${outing}/${player}`);
    return json({ ok: true });
  }

  return json({ error: "method_not_allowed" }, 405);
};

export const config = {
  path: "/api/submit/:slug",
  method: ["GET", "POST", "DELETE"],
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
