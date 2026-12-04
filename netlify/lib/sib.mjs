// Shared helpers for the Society in a Box functions.
import { getStore } from "@netlify/blobs";
import { scryptSync, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

// One site-wide store. Keys:
//   soc/<slug>          the society's data (players, outings, fees...)
//   auth/<slug>         { salt, hash } for the organiser PIN
//   hist/<slug>/<time>  earlier versions, newest 40 kept
// Kept in the EU (Frankfurt). Netlify's default is us-east-2 (Ohio) unless a region is given on every call.
export const REGION = "eu-central-1";
export const db = () => getStore({ name: "societies", consistency: "strong", region: REGION });

// One-off move from the old default region. The first request after this deploy copies every entry
// that isn't already in the EU store, checks it, marks the move done, then deletes the old copy.
// Copies use onlyIfNew, so anything already written in the EU is never overwritten.
let moving = null;
export function ensureEU() {
  if (!moving) {
    moving = (async () => {
      const eu = db();
      if (await eu.get("meta/region-moved")) return;
      const old = getStore({ name: "societies", consistency: "strong" });
      const { blobs } = await old.list();
      for (const b of blobs) {
        const v = await old.get(b.key);
        if (v === null) continue;
        await eu.set(b.key, v, { onlyIfNew: true });
        if ((await eu.get(b.key)) === null) throw new Error("copy failed: " + b.key);
      }
      await eu.setJSON("meta/region-moved", { at: new Date().toISOString(), count: blobs.length, from: "us-east-2" });
      for (const b of blobs) await old.delete(b.key);
    })().catch((e) => { moving = null; throw e; });
  }
  return moving;
}

export const HISTORY_KEEP = 40;
export const MAX_BYTES = 3_000_000;

export const okSlug = (s) =>
  typeof s === "string" && /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/.test(s);

export const slugify = (name) =>
  String(name || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");

export const newPin = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

export function hashPin(pin) {
  const salt = randomBytes(16).toString("hex");
  return { salt, hash: scryptSync(String(pin), salt, 32).toString("hex") };
}

export function pinMatches(pin, auth) {
  if (!auth || !auth.salt || !auth.hash) return false;
  if (!/^\d{6}$/.test(String(pin || ""))) return false;
  const got = scryptSync(String(pin), auth.salt, 32);
  const want = Buffer.from(auth.hash, "hex");
  return want.length === got.length && timingSafeEqual(got, want);
}

export async function isOrganiser(store, slug, pin) {
  if (!pin) return false;
  const auth = await store.get(`auth/${slug}`, { type: "json" });
  return pinMatches(pin, auth);
}

// What members (no PIN) are allowed to see: no fees, no undo copy, no 2s club payments.
export function publicView(data) {
  const { fees, prev, ...rest } = data || {};
  if (Array.isArray(rest.outings)) {
    rest.outings = rest.outings.map((o) => {
      if (!o || !o.twos) return o;
      const { paid, ...twos } = o.twos;
      return { ...o, twos };
    });
  }
  return rest;
}

export function validData(d) {
  return (
    d && typeof d === "object" && !Array.isArray(d) &&
    Array.isArray(d.players) && Array.isArray(d.outings)
  );
}

export const json = (body, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function adminOk(req) {
  const want = Netlify.env.get("ADMIN_KEY") || "";
  const got = req.headers.get("x-admin-key") || "";
  if (want.length < 16) return false;
  const a = Buffer.from(want);
  const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function saveHistory(store, slug, data) {
  await store.setJSON(`hist/${slug}/${new Date().toISOString()}`, data);
}

export async function pruneHistory(store, slug) {
  const { blobs } = await store.list({ prefix: `hist/${slug}/` });
  const keys = blobs.map((b) => b.key).sort();
  for (const key of keys.slice(0, Math.max(0, keys.length - HISTORY_KEEP))) {
    await store.delete(key);
  }
}

// setJSON can leave out the etag when nothing new was written; read it back if so.
export async function etagOf(store, key, res) {
  if (res && res.etag) return res.etag;
  const meta = await store.getMetadata(key);
  return meta ? meta.etag : null;
}
