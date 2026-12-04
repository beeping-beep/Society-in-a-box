// POST /api/admin/:action  (header x-admin-key must match the ADMIN_KEY environment variable)
//   list                          -> every society with a short summary
//   create   { name, season, colour }  -> new society + its organiser PIN
//   reset-pin { slug }            -> a fresh organiser PIN
//   history  { slug }             -> saved earlier versions
//   restore  { slug, key }        -> put an earlier version back (current one is kept in history)
//   backup                        -> every society's full data
//   delete   { slug, confirmName } -> remove a society (name must be typed to match; an archive copy is kept)
import {
  db, ensureEU, okSlug, slugify, newPin, hashPin, adminOk, json, sleep,
  saveHistory, pruneHistory, etagOf,
} from "../lib/sib.mjs";

const COLOURS = ["green", "navy", "burgundy", "charcoal", "royal", "teal"];

function summary(slug, d) {
  const outings = Array.isArray(d.outings) ? d.outings : [];
  const played = outings.filter((o) => o && o.scores && Object.keys(o.scores).length).length;
  return {
    slug,
    name: d.name || slug,
    season: d.season || "",
    players: Array.isArray(d.players) ? d.players.length : 0,
    outings: outings.length,
    played,
    updatedAt: d.updatedAt || d.createdAt || null,
  };
}

export default async (req, context) => {
  if (!adminOk(req)) {
    await sleep(800);
    return json({ error: "not_admin" }, 401);
  }
  const action = context.params.action;
  let body = {};
  try { body = (await req.json()) || {}; } catch { /* no body */ }
  await ensureEU();
  const store = db();

  if (action === "list") {
    // Archive copies of deleted societies are kept 30 days in case of a mistake, then removed (as the privacy page says).
    const cutoff = Date.now() - 30 * 864e5;
    const { blobs: gone } = await store.list({ prefix: "deleted/" });
    for (const g of gone) { const t = Date.parse(g.key.split("/").pop()); if (!isNaN(t) && t < cutoff) await store.delete(g.key); }
  }
  if (action === "list" || action === "backup") {
    const { blobs } = await store.list({ prefix: "soc/" });
    const out = action === "list" ? [] : {};
    for (const b of blobs) {
      const slug = b.key.slice(4);
      const d = await store.get(b.key, { type: "json" });
      if (!d) continue;
      if (action === "list") out.push(summary(slug, d));
      else out[slug] = d;
    }
    if (action === "list") out.sort((a, b) => a.name.localeCompare(b.name));
    return json(action === "list" ? { societies: out } : { exportedAt: new Date().toISOString(), societies: out });
  }

  if (action === "create") {
    const name = String(body.name || "").trim().slice(0, 80);
    if (!name) return json({ error: "Give the society a name" }, 400);
    const season = String(body.season || "").trim().slice(0, 20);
    const colour = COLOURS.includes(body.colour) ? body.colour : "green";
    const base = slugify(body.slug || name) || "society";
    let slug = base;
    for (let i = 2; i < 50; i++) {
      if (okSlug(slug) && (await store.getMetadata(`soc/${slug}`)) === null) break;
      slug = `${base.slice(0, 55)}-${i}`;
    }
    if (!okSlug(slug)) return json({ error: "Couldn't make a web address from that name" }, 400);
    const data = {
      name, season, colour, hex: "", players: [], outings: [],
      createdAt: new Date().toISOString(),
    };
    const res = await store.setJSON(`soc/${slug}`, data, { onlyIfNew: true });
    if (!res.modified) return json({ error: "That address was just taken, try again" }, 409);
    const pin = newPin();
    await store.setJSON(`auth/${slug}`, hashPin(pin));
    return json({ slug, pin, society: summary(slug, data) });
  }

  const slug = String(body.slug || "");
  if (!okSlug(slug) || (await store.getMetadata(`soc/${slug}`)) === null) {
    return json({ error: "No society with that address" }, 404);
  }

  if (action === "reset-pin") {
    const pin = newPin();
    await store.setJSON(`auth/${slug}`, hashPin(pin));
    return json({ slug, pin });
  }

  if (action === "history") {
    const { blobs } = await store.list({ prefix: `hist/${slug}/` });
    const keys = blobs.map((b) => b.key).sort().reverse();
    return json({ slug, versions: keys.map((k) => ({ key: k, savedAt: k.split("/").pop() })) });
  }

  if (action === "restore") {
    const key = String(body.key || "");
    if (!key.startsWith(`hist/${slug}/`)) return json({ error: "Not a saved version of this society" }, 400);
    const old = await store.get(key, { type: "json" });
    if (!old) return json({ error: "That version is gone" }, 404);
    const current = await store.get(`soc/${slug}`, { type: "json" });
    if (current) await saveHistory(store, slug, current);
    const restored = { ...old, lastAction: "Restored an earlier version", updatedAt: new Date().toISOString() };
    const res = await store.setJSON(`soc/${slug}`, restored);
    await pruneHistory(store, slug).catch(() => {});
    return json({ ok: true, etag: await etagOf(store, `soc/${slug}`, res) });
  }

  if (action === "delete") {
    // The admin page asks for the society's name to be typed; the server checks it too.
    const current = await store.get(`soc/${slug}`, { type: "json" });
    const typed = String(body.confirmName || "").trim().toLowerCase();
    if (!current || typed !== String(current.name || "").trim().toLowerCase()) {
      return json({ error: "The name typed doesn't match, so nothing was deleted" }, 400);
    }
    // Keep one archived copy (not listed anywhere) in case it was a mistake.
    await store.setJSON(`deleted/${slug}/${new Date().toISOString()}`, current);
    for (const prefix of [`hist/${slug}/`, `sub/${slug}/`, `book/${slug}/`]) {
      const { blobs } = await store.list({ prefix });
      for (const b of blobs) await store.delete(b.key);
    }
    await store.delete(`auth/${slug}`);
    await store.delete(`soc/${slug}`);
    return json({ ok: true, slug });
  }

  return json({ error: "Unknown action" }, 404);
};

export const config = { path: "/api/admin/:action", method: "POST" };
