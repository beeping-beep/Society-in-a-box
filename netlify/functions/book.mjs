// Members say whether they're playing the next outing.
//   GET  /api/book/:slug                                  -> { book: { outingId: { playerId: "in" | "out" } } } for upcoming outings
//   POST /api/book/:slug  { outing, player, status }      -> status "in", "out" or null to clear (anyone with the link)
// Each answer is its own key (book/<slug>/<outing>/<player>) so two people booking at once never overwrite each other.
// Who's playing isn't private: the whole society sees it, same as the draw.
import { db, ensureEU, okSlug, json } from "../lib/sib.mjs";

const okId = (s) => typeof s === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(s);
const played = (o) => Object.values(o.scores || {}).some((v) => typeof v === "number");

export default async (req, context) => {
  const slug = context.params.slug;
  if (!okSlug(slug)) return json({ error: "not_found" }, 404);
  await ensureEU();
  const store = db();
  const data = await store.get(`soc/${slug}`, { type: "json" });
  if (!data) return json({ error: "not_found" }, 404);
  const upcoming = new Set((data.outings || []).filter((o) => o && o.id && !played(o)).map((o) => o.id));

  if (req.method === "GET") {
    const book = {};
    for (const oid of upcoming) {
      const { blobs } = await store.list({ prefix: `book/${slug}/${oid}/` });
      for (const b of blobs) {
        const v = await store.get(b.key, { type: "json" });
        const pid = b.key.split("/").pop();
        if (v && (v.s === "in" || v.s === "out")) (book[oid] ||= {})[pid] = v.s;
      }
    }
    return json({ book });
  }

  if (req.method === "POST") {
    let body;
    try { body = await req.json(); } catch { return json({ error: "bad_json" }, 400); }
    const { outing, player, status } = body || {};
    if (!okId(outing) || !okId(player)) return json({ error: "bad_request" }, 400);
    if (!upcoming.has(outing)) return json({ error: "That outing has been played or isn't on the fixture list" }, 400);
    if (!(data.players || []).some((p) => p && p.id === player)) return json({ error: "That player isn't in the society" }, 400);
    const key = `book/${slug}/${outing}/${player}`;
    if (status === null) await store.delete(key);
    else if (status === "in" || status === "out") await store.setJSON(key, { s: status, at: new Date().toISOString() });
    else return json({ error: "bad_request" }, 400);
    return json({ ok: true });
  }

  return json({ error: "method_not_allowed" }, 405);
};

export const config = {
  path: "/api/book/:slug",
  method: ["GET", "POST"],
  rateLimit: { windowLimit: 40, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
