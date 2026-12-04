// POST /api/login/:slug  { pin }  -> 200 if it's the organiser PIN, 401 if not.
import { db, ensureEU, okSlug, isOrganiser, json, sleep } from "../lib/sib.mjs";

export default async (req, context) => {
  const slug = context.params.slug;
  if (!okSlug(slug)) return json({ error: "not_found" }, 404);
  let pin = "";
  try { pin = String((await req.json()).pin || ""); } catch { /* empty body */ }
  await ensureEU();
  const store = db();
  if (await isOrganiser(store, slug, pin)) return json({ ok: true });
  await sleep(700);
  return json({ error: "wrong_pin" }, 401);
};

export const config = {
  path: "/api/login/:slug",
  method: "POST",
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
