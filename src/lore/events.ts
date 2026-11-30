// Lore Online's signed app events (contract v1.5 §13.5, plan §5.7): POST /api/lore-events, body = a JWT.
// - app.data_delete / account.deleted → delete all Coach data for sub, answer 2xx only when it is done.
// - account.signed_out → raise the account's sva and end its sessions started before it.
// Repeated eid → 2xx at once (idempotent). Seen jti kept 15 minutes → a replay is refused.
import { Hono } from "hono";
import { deleteCoachData } from "../data";
import type { AppEnv } from "../http";
import { loreOnline } from "./client";
import { TokenError, verifyEvent, type KeySource } from "./tokens";

// A token is accepted until exp + 60 s, and exp is at most 600 s after an iat that may be 60 s ahead of our clock:
// keep seen jtis 15 minutes, longer than any token can live after we first see it (§13.5 asks for at least 10).
export const JTI_KEEP_MS = 15 * 60_000;
export const EID_KEEP_MS = 30 * 24 * 3600_000;
const MAX_BODY = 8192;

export type EventResult = { status: 200 | 400 | 401 | 409 | 500; body: { ok: boolean; error?: string } };

export async function processLoreEvent(
  db: D1Database,
  token: string,
  keys: KeySource,
  issuer: string,
  nowMs = Date.now(),
): Promise<EventResult> {
  let ev;
  try {
    ev = await verifyEvent(token, keys, nowMs, issuer);
  } catch (e) {
    console.warn("lore event rejected", e instanceof TokenError ? e.reason : "error");
    return { status: 401, body: { ok: false, error: "invalid_token" } };
  }

  // Replay guard: the same signed attempt twice. Retries are signed afresh (§13.5), so they have new jtis.
  const jtiKey = `jti:${ev.jti}`;
  const seenJti = await db.prepare("SELECT received_at FROM lore_events WHERE id = ?").bind(jtiKey).first<{ received_at: number }>();
  if (seenJti && nowMs - seenJti.received_at < JTI_KEEP_MS) return { status: 409, body: { ok: false, error: "replay" } };

  const eidKey = `eid:${ev.eid}`;
  const seenEid = await db.prepare("SELECT 1 AS x FROM lore_events WHERE id = ?").bind(eidKey).first();
  const markSeen = [
    db.prepare("INSERT OR REPLACE INTO lore_events (id, received_at) VALUES (?, ?)").bind(jtiKey, nowMs),
    db.prepare("INSERT OR IGNORE INTO lore_events (id, received_at) VALUES (?, ?)").bind(eidKey, nowMs),
  ];
  if (seenEid) {
    await db.batch(markSeen);
    return { status: 200, body: { ok: true } };
  }

  try {
    if (ev.event === "app.data_delete" || ev.event === "account.deleted") {
      await deleteCoachData(db, ev.sub); // throws unless every row is gone
    } else {
      // account.signed_out: sva should come with it. Without one, the event's own iat is used; a retry has a newer
      // iat and may end a few more sessions than needed, which errs on the safe side.
      const sva = ev.sva ?? ev.iat;
      await db.batch([
        db.prepare("UPDATE accounts SET sva_s = MAX(sva_s, ?) WHERE account_id = ?").bind(sva, ev.sub),
        db.prepare("DELETE FROM sessions WHERE account_id = ? AND created_at < ?").bind(ev.sub, sva * 1000),
      ]);
    }
  } catch {
    console.error("lore event failed", ev.event);
    return { status: 500, body: { ok: false, error: "server_error" } }; // Lore Online retries
  }
  await db.batch(markSeen);
  return { status: 200, body: { ok: true } };
}

export const loreEvents = new Hono<AppEnv>();

loreEvents.post("/", async (c) => {
  const type = (c.req.header("Content-Type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (type !== "application/jwt") return c.json({ ok: false, error: "unsupported_media_type" }, 415);
  // The length must be known before reading (a chunked body could be any size), and the body is read as bytes.
  const lenHeader = c.req.header("Content-Length");
  if (!lenHeader || !/^\d{1,9}$/.test(lenHeader)) return c.json({ ok: false, error: "length_required" }, 411);
  if (Number(lenHeader) > MAX_BODY) return c.json({ ok: false, error: "too_large" }, 413);
  const bytes = await c.req.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_BODY) return c.json({ ok: false, error: "invalid_request" }, 400);
  let token: string;
  try {
    token = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes).trim();
  } catch {
    return c.json({ ok: false, error: "invalid_request" }, 400);
  }
  const lo = loreOnline(c);
  const r = await processLoreEvent(c.env.DB, token, lo.keys, lo.issuer);
  return c.json(r.body, r.status);
});
