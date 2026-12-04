// GET  /api/society/:slug  -> the society's table (fees only with a valid organiser PIN)
// PUT  /api/society/:slug  -> save changes (organiser PIN required, refuses stale saves)
import {
  db, ensureEU, okSlug, isOrganiser, publicView, validData, json, sleep,
  saveHistory, pruneHistory, etagOf, MAX_BYTES,
} from "../lib/sib.mjs";

export default async (req, context) => {
  const slug = context.params.slug;
  if (!okSlug(slug)) return json({ error: "not_found" }, 404);
  await ensureEU();
  const store = db();
  const key = `soc/${slug}`;
  const pin = req.headers.get("x-pin") || "";

  if (req.method === "GET") {
    const entry = await store.getWithMetadata(key, { type: "json" });
    if (entry === null) return json({ error: "not_found" }, 404);
    const organiser = pin ? await isOrganiser(store, slug, pin) : false;
    if (pin && !organiser) await sleep(400);
    return json({
      data: organiser ? entry.data : publicView(entry.data),
      etag: entry.etag,
      organiser,
    });
  }

  if (req.method === "PUT") {
    if (!(await isOrganiser(store, slug, pin))) {
      await sleep(600);
      return json({ error: "not_organiser" }, 401);
    }
    const text = await req.text();
    if (text.length > MAX_BYTES) return json({ error: "too_big" }, 413);
    let body;
    try { body = JSON.parse(text); } catch { return json({ error: "bad_json" }, 400); }
    if (!validData(body && body.data)) return json({ error: "bad_data" }, 400);

    const current = await store.getWithMetadata(key, { type: "json" });
    if (current === null) return json({ error: "not_found" }, 404);
    if (!body.etag || body.etag !== current.etag) return json({ error: "conflict" }, 409);

    const res = await store.setJSON(key, body.data, { onlyIfMatch: current.etag });
    if (!res.modified) return json({ error: "conflict" }, 409);
    await saveHistory(store, slug, current.data);
    const pruning = pruneHistory(store, slug).catch(() => {});
    if (context.waitUntil) context.waitUntil(pruning); else await pruning;
    return json({ ok: true, etag: await etagOf(store, key, res) });
  }

  return json({ error: "method_not_allowed" }, 405);
};

export const config = { path: "/api/society/:slug", method: ["GET", "PUT"] };
