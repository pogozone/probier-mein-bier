import { IncomingMessage, ServerResponse } from "node:http";
import { randomBytes, randomInt, createHash, createHmac } from "node:crypto";
import nodemailer from "nodemailer";
import { db, users, mailEvents } from "./database";
import {
  base,
  issuer,
  clientId,
  secret,
  seaEnabled,
  callback,
  mail,
} from "./config";
import { send, parseBody, HttpError } from "./http";
export type Actor = { id: string; sea: boolean; admin: boolean };
const random = () => randomBytes(32).toString("hex");
const hash = (v: string) => createHash("sha256").update(v).digest("hex");
const now = () => new Date();
const later = (seconds: number) => new Date(Date.now() + seconds * 1000);
const sessions = db.collection<{
  _id: string;
  id: string;
  sea: boolean;
  role?: "user" | "admin";
  expires: Date;
}>("sessions");
const pins = db.collection<{
  _id: string;
  email: string;
  proof: string;
  attempts: number;
  expires: Date;
}>("otp");
const limits = db.collection<{ _id: string; n: number; expires: Date }>(
  "limits",
);
const flows = db.collection<{
  _id: string;
  state: string;
  nonce: string;
  verifier: string;
  session: string;
  expires: Date;
}>("flows");
const prefix = "pmb_" + hash(base.href).slice(0, 12) + "_";
function read(req: IncomingMessage, key: string) {
  return (
    (req.headers.cookie || "")
      .split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith(prefix + key + "="))
      ?.split("=")[1] || ""
  );
}
function cookie(res: ServerResponse, key: string, value: string, ttl: number) {
  res.appendHeader(
    "Set-Cookie",
    prefix +
      key +
      "=" +
      value +
      "; Path=" +
      base.pathname +
      "; HttpOnly; SameSite=Lax; Max-Age=" +
      ttl +
      (base.protocol === "https:" ? "; Secure" : ""),
  );
}
export async function actor(req: IncomingMessage): Promise<Actor> {
  const token = read(req, "sid");
  const session =
    token &&
    (await sessions.findOne({ _id: hash(token), expires: { $gt: now() } }));
  const guest = { id: "", sea: false, admin: false };
  if (!session) return guest;
  const user = await users.findOne(
    { id: session.id },
    { projection: { suspendedAt: 1 } },
  );
  if (!user || user.suspendedAt) return guest;
  await users.updateOne(
    { id: session.id, suspendedAt: { $exists: false } },
    { $max: { lastActivityAt: now().toISOString() } },
  );
  return {
    id: session.id,
    sea: session.sea,
    admin: session.sea && session.role === "admin",
  };
}
async function login(
  req: IncomingMessage,
  res: ServerResponse,
  id: string,
  sea: boolean,
  role?: "user" | "admin",
) {
  if (!(await users.findOne({ id, suspendedAt: { $exists: false } })))
    throw new HttpError(403, "Dieses Konto ist gesperrt.");
  await users.updateOne(
    { id },
    { $max: { lastActivityAt: now().toISOString() } },
  );
  const ttl = 30 * 86400,
    token = random();
  await sessions.deleteOne({ _id: hash(read(req, "sid")) });
  await sessions.insertOne({
    _id: hash(token),
    id,
    sea,
    role,
    expires: later(ttl),
  });
  cookie(res, "sid", token, ttl);
}
const transport = mail
  ? nodemailer.createTransport(mail.url, {
      disableFileAccess: true,
      disableUrlAccess: true,
    })
  : null;
const sender = mail?.from;
const sendMail =
  transport && sender
    ? async (message: { to: string; subject: string; text: string }) => {
        await transport.sendMail({ from: sender, ...message });
      }
    : null;
async function logMailFailure(event: string, error: unknown) {
  const e = error as { code?: string; responseCode?: number };
  const code = /^[A-Z_]{2,30}$/.test(e?.code || "") ? e.code! : "smtp_error";
  console.error(
    event,
    code,
    Number.isInteger(e?.responseCode) ? e.responseCode : "",
  );
  await mailEvents
    .insertOne({ event, code, at: now() })
    .catch(() => console.error("mail_event_not_saved"));
}
export async function notify(id: string, message: string) {
  if (!sendMail) {
    await logMailFailure("notification_failed", { code: "NOT_CONFIGURED" });
    return false;
  }
  try {
    const user = await users.findOne({ id });
    if (!user?.email) {
      await logMailFailure("notification_failed", { code: "NO_RECIPIENT" });
      return false;
    }
    await sendMail({
      to: user.email,
      subject: "Probier mein Bier · Werkbank",
      text: message + "\n" + base.href,
    });
    return true;
  } catch (error) {
    await logMailFailure("notification_failed", error);
    return false;
  }
}
async function throttle(key: string, max: number, seconds: number) {
  const result = await limits.findOneAndUpdate(
    { _id: hash(key + ":" + Math.floor(Date.now() / 1000 / seconds)) },
    { $inc: { n: 1 }, $setOnInsert: { expires: later(seconds * 2) } },
    { upsert: true, returnDocument: "after" },
  );
  if (!result || result.n > max)
    throw new HttpError(
      429,
      "Zu viele Versuche. Bitte später erneut versuchen.",
    );
}
const proof = (token: string, pin: string) =>
  createHmac("sha256", token).update(pin).digest("hex");
function logSeaFailure(phase: string, error: unknown) {
  const e = error as {
    code?: string;
    error?: string;
    cause?: { code?: string };
  };
  const safe = (value: unknown) =>
    typeof value === "string" && /^[a-zA-Z0-9_]{1,60}$/.test(value)
      ? value
      : "";
  console.error(
    "seaspider_" + phase,
    safe(e?.code),
    safe(e?.error),
    safe(e?.cause?.code),
  );
}
async function provider() {
  const oidc = await import("openid-client");
  const options =
    process.env.NODE_ENV === "test" && issuer.startsWith("http://127.0.0.1:")
      ? {
          execute: [
            oidc.allowInsecureRequests,
            oidc.enableNonRepudiationChecks,
          ],
        }
      : { execute: [oidc.enableNonRepudiationChecks] };
  const cfg = await oidc.discovery(
    new URL(issuer),
    clientId,
    { client_secret: secret, id_token_signed_response_alg: "ES256" },
    oidc.ClientSecretBasic(secret),
    options,
  );
  return { oidc, cfg };
}
export async function auth(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  who: Actor,
) {
  const action = url.pathname.slice("/api/auth/".length);
  if (action === "callback" && req.method === "GET" && seaEnabled) {
    let phase = "state";
    try {
      const flow = await flows.findOneAndDelete({
        _id: hash(read(req, "flow")),
        state: url.searchParams.get("state") || "",
        expires: { $gt: now() },
      });
      cookie(res, "flow", "", 0);
      if (!flow || flow.session !== hash(read(req, "sid"))) throw Error();
      phase = "discovery";
      const { oidc, cfg } = await provider();
      phase = "token";
      const tokens = await oidc.authorizationCodeGrant(
        cfg,
        new URL(callback + url.search),
        {
          expectedState: flow.state,
          expectedNonce: flow.nonce,
          pkceCodeVerifier: flow.verifier,
          idTokenExpected: true,
        },
      );
      phase = "userinfo";
      const claims = await oidc.fetchUserInfo(
        cfg,
        tokens.access_token,
        tokens.claims()!.sub,
      );
      phase = "permission";
      if (
        claims.application !== clientId ||
        !["admin", "user"].includes(String(claims.role)) ||
        claims.email_verified !== true ||
        !claims.email
      )
        throw Error();
      const identity = JSON.stringify([issuer, claims.sub]),
        email = claims.email.trim().toLowerCase();
      let user = await users.findOne({ identity });
      phase = "link";
      if (who.id) {
        const own = await users.findOne({ id: who.id });
        if (
          own?.email !== email ||
          (user && user.id !== who.id) ||
          (own.identity && own.identity !== identity)
        )
          throw Error();
        user = await users.findOneAndUpdate(
          { id: who.id, $or: [{ identity: { $exists: false } }, { identity }] },
          { $set: { identity } },
          { returnDocument: "after" },
        );
        if (!user) throw Error();
      } else if (!user) {
        if (await users.findOne({ email })) throw Error();
        const entry = {
          id: random(),
          identity,
          email,
          createdAt: now().toISOString(),
          name: String(claims.preferred_username || "Brauer").slice(0, 60),
        };
        await users.insertOne(entry);
        user = await users.findOne({ identity });
      }
      if (!user || user.email !== email) throw Error();
      phase = "permission";
      await login(
        req,
        res,
        user.id,
        true,
        claims.role === "admin" ? "admin" : "user",
      );
      phase = "ok";
    } catch (error) {
      logSeaFailure(phase, error);
    }
    res.writeHead(303, {
      Location: base.href + "?auth=" + phase,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    });
    res.end();
    return;
  }
  if (req.method !== "POST") throw new HttpError(404, "Unbekannte Aktion.");
  if (action === "logout") {
    await sessions.deleteOne({ _id: hash(read(req, "sid")) });
    for (const k of ["sid", "flow", "pin"]) cookie(res, k, "", 0);
    return send(res, 200, { ok: true });
  }
  const ip = req.socket.remoteAddress || "unknown";
  if (action === "sea" && seaEnabled) {
    await throttle("oidc" + ip, 60, 600);
    try {
      const { oidc, cfg } = await provider();
      const verifier = oidc.randomPKCECodeVerifier(),
        nonce = oidc.randomNonce(),
        state = oidc.randomState(),
        token = random();
      const target = oidc.buildAuthorizationUrl(cfg, {
        redirect_uri: callback,
        scope: "openid profile email seaspider",
        state,
        nonce,
        code_challenge_method: "S256",
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      });
      await flows.insertOne({
        _id: hash(token),
        state,
        nonce,
        verifier,
        session: hash(read(req, "sid")),
        expires: later(600),
      });
      cookie(res, "flow", token, 600);
      return send(res, 200, { url: target.href });
    } catch (error) {
      logSeaFailure("discovery", error);
      throw new HttpError(
        503,
        "Die SeaSpider-Anmeldung konnte nicht gestartet werden. Bitte versuche es erneut oder melde dich per E-Mail an.",
      );
    }
  }
  if (action === "pin") {
    if (!sendMail)
      throw new HttpError(503, "E-Mail-Versand ist noch nicht eingerichtet.");
    const body = await parseBody(req);
    const email = String(body.email || "")
      .trim()
      .toLowerCase();
    if (
      email.length > 254 ||
      !/^[a-z0-9._+%-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)
    )
      throw new HttpError(400, "Bitte gültige E-Mail-Adresse eingeben.");
    await throttle("mail" + ip, 40, 600);
    await throttle("address" + email, 4, 900);
    const token = random(),
      pin = String(randomInt(1000000)).padStart(6, "0");
    await pins.deleteOne({ _id: hash(read(req, "pin")) });
    await pins.insertOne({
      _id: hash(token),
      email,
      proof: proof(token, pin),
      attempts: 0,
      expires: later(600),
    });
    try {
      await sendMail({
        to: email,
        subject: "Probier mein Bier · Anmeldecode",
        text:
          "Dein Code lautet " +
          pin +
          ". Er gilt 10 Minuten. Gib ihn nur im anfordernden Browser ein.",
      });
    } catch (error) {
      await logMailFailure("pin_delivery_failed", error);
      await pins.deleteOne({ _id: hash(token) });
      throw new HttpError(
        503,
        "Code konnte nicht zugestellt werden. Maildienst und Serverprotokoll prüfen.",
      );
    }
    cookie(res, "pin", token, 600);
    return send(res, 200, { ok: true });
  }
  if (action === "verify") {
    await throttle("verify" + ip, 120, 600);
    const token = read(req, "pin"),
      body = await parseBody(req);
    const entry = await pins.findOneAndUpdate(
      { _id: hash(token), expires: { $gt: now() }, attempts: { $lt: 5 } },
      { $inc: { attempts: 1 } },
    );
    if (
      !entry ||
      entry.proof !== proof(token, String(body.pin)) ||
      !(await pins.deleteOne({ _id: entry._id })).deletedCount
    )
      throw new HttpError(
        400,
        "Code ungültig oder abgelaufen. Nach fünf Versuchen neuen Code anfordern.",
      );
    const id = random();
    const user = await users.findOneAndUpdate(
      { email: entry.email },
      {
        $setOnInsert: {
          id,
          name: "Brauer " + id.slice(0, 6),
          createdAt: now().toISOString(),
        },
      },
      { upsert: true, returnDocument: "after" },
    );
    cookie(res, "pin", "", 0);
    await login(req, res, user!.id, false);
    return send(res, 200, { ok: true });
  }
  throw new HttpError(404, "Unbekannte Aktion.");
}
