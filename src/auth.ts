import { IncomingMessage, ServerResponse } from "node:http";
import { randomBytes, randomInt, createHash, createHmac, timingSafeEqual } from "node:crypto";
import nodemailer from "nodemailer";
import { db, users, mailEvents } from "./database";
import {
  base,
  issuer,
  clientId,
  secret,
  seaEnabled,
  seaLocalHttp,
  oidcEndpointAllowed,
  callback,
  mail,
} from "./config";
import { send, parseBody, HttpError } from "./http";
import { throttle, clientIp } from "./security";
export type Actor = { id: string; sea: boolean; admin: boolean; recent?: boolean };
const random = () => randomBytes(32).toString("hex");
const hash = (v: string) => createHash("sha256").update(v).digest("hex");
const now = () => new Date();
const later = (seconds: number) => new Date(Date.now() + seconds * 1000);
const sessions = db.collection<{
  _id: string;
  id: string;
  sea: boolean;
  role?: "user" | "admin";
  issuedAt?: Date;
  authVersion?: number;
  expires: Date;
}>("sessions");
const pins = db.collection<{
  _id: string;
  email: string;
  proof: string;
  attempts: number;
  expires: Date;
}>("otp");
const flows = db.collection<{
  _id: string;
  state: string;
  nonce: string;
  verifier: string;
  session: string;
  conversion?: boolean;
  google?: boolean;
  ownerId?: string;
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
  // Old SeaSpider sessions had no issuance timestamp and retained roles for 30 days.
  // Expire these immediately and enforce a bounded reauthentication interval.
  if (session.sea && (!session.issuedAt || Date.now() - session.issuedAt.getTime() >=
      (session.role === "admin" ? 15 : 60) * 60000)) {
    await sessions.deleteOne({ _id: session._id });
    return guest;
  }
  const user = await users.findOne(
    { id: session.id },
    { projection: { suspendedAt: 1, authVersion: 1 } },
  );
  if (
    !user ||
    user.suspendedAt ||
    (user.authVersion ?? 0) !== (session.authVersion ?? 0)
  )
    return guest;
  await users.updateOne(
    { id: session.id, suspendedAt: { $exists: false } },
    { $max: { lastActivityAt: now().toISOString() } },
  );
  return {
    id: session.id,
    sea: session.sea,
    admin: session.sea && session.role === "admin",
    recent: !!session.issuedAt && Date.now() - session.issuedAt.getTime() <= 600000,
  };
}
async function login(
  req: IncomingMessage,
  res: ServerResponse,
  id: string,
  sea: boolean,
  role?: "user" | "admin",
  expectedEmail?: string,
) {
  const current = await users.findOne({
    id,
    suspendedAt: { $exists: false },
    ...(expectedEmail ? { email: expectedEmail } : {}),
  });
  if (!current) throw new HttpError(403, "Dieses Konto ist gesperrt.");
  await users.updateOne(
    { id },
    { $max: { lastActivityAt: now().toISOString() } },
  );
  const ttl = sea ? (role === "admin" ? 15 * 60 : 60 * 60) : 7 * 86400,
    token = random();
  await sessions.deleteOne({ _id: hash(read(req, "sid")) });
  await sessions.insertOne({
    _id: hash(token),
    id,
    sea,
    role,
    issuedAt: now(),
    authVersion: current.authVersion ?? 0,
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
    await throttle("notification:recipient:" + id, 40, 3600);
    await throttle("notification:global", 300, 3600);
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
export function welcomeText(email: string) {
  return `Herzlich willkommen bei "Probier mein Bier". Du hast dich mit deiner Mail Adresse ${email} registriert.

Wir wünschen dir nun viel Spaß beim Entdecken neuer Biere, interessanter Geschmäcker und Aromen.
Wir freuen uns darauf, auch von dir interessante Biere vorgestellt zu bekommen.

Dein Team von "Probier mein Bier"

===

A warm welcome to "Probier mein Bier". You have registered with your email address ${email}.

We hope you enjoy discovering new beers, exciting flavours and aromas.
We look forward to you introducing us to some interesting beers of your own.

Your "Probier mein Bier" team`;
}
async function welcome(id: string) {
  const claimed = await users.findOneAndUpdate(
    {
      id,
      welcomePending: true,
      $or: [
        { welcomeClaimUntil: { $exists: false } },
        { welcomeClaimUntil: { $lte: now() } },
      ],
    },
    { $set: { welcomeClaimUntil: later(300) } },
    { returnDocument: "after" },
  );
  if (!claimed?.email) return;
  try {
    if (!sendMail) throw Object.assign(new Error(), { code: "NOT_CONFIGURED" });
    await sendMail({
      to: claimed.email,
      subject:
        "Willkommen bei Probier mein Bier / Welcome to Probier mein Bier",
      text: welcomeText(claimed.email),
    });
    await users.updateOne(
      { id, welcomePending: true },
      {
        $set: { welcomeSentAt: now().toISOString() },
        $unset: { welcomePending: "", welcomeClaimUntil: "" },
      },
    );
  } catch (error) {
    await logMailFailure("welcome_delivery_failed", error);
    await users.updateOne(
      { id, welcomePending: true },
      { $unset: { welcomeClaimUntil: "" } },
    );
  }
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
  const issuerUrl = new URL(issuer);
  const options: import("openid-client", { with: { "resolution-mode": "import" } }).DiscoveryRequestOptions = {
    execute: seaLocalHttp
      ? [oidc.allowInsecureRequests, oidc.enableNonRepudiationChecks]
      : [oidc.enableNonRepudiationChecks],
  };
  if (seaLocalHttp) {
    // Limit unencrypted requests to the configured local issuer origin.
    options[oidc.customFetch] = (url, init) => {
      if (!oidcEndpointAllowed(url, issuerUrl))
        throw new Error("Unzulässiger OIDC-Endpunkt");
      return fetch(url, { ...init, redirect: "manual" } as RequestInit);
    };
  }
  const cfg = await oidc.discovery(
    new URL(issuer),
    clientId,
    { client_secret: secret, id_token_signed_response_alg: "ES256" },
    oidc.ClientSecretBasic(secret),
    options,
  );
  if (seaLocalHttp) {
    for (const [key, value] of Object.entries(cfg.serverMetadata())) {
      if ((key.endsWith("_endpoint") || key === "jwks_uri") &&
          typeof value === "string" && !oidcEndpointAllowed(value, issuerUrl))
        throw new Error("Unzulässiger OIDC-Endpunkt");
    }
  }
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
      if (
        !flow ||
        flow.session !== hash(read(req, "sid")) ||
        (flow.google && (flow.ownerId || "") !== who.id)
      )
        throw Error();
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
        !claims.email ||
        ((flow.conversion || flow.google) && claims.role !== "user") ||
        (flow.google && claims.google_account !== true)
      )
        throw Error();
      const identity = JSON.stringify([issuer, claims.sub]),
        email = claims.email.trim().toLowerCase();
      let user = await users.findOne({ identity });
      if (
        flow.google &&
        (!/^[a-z0-9._+%-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email) ||
          email.length > 254)
      )
        throw Error();

      phase = "link";
      if (who.id) {
        const own = await users.findOne({
          id: who.id,
          suspendedAt: { $exists: false },
        });
        if (
          !own?.email ||
          (user && user.id !== who.id) ||
          (own.identity && own.identity !== identity) ||
          (!flow.google && own.email !== email)
        )
          throw Error();
        if (flow.google && own.identity) throw Error(); // only mail-only profiles may replace their address
        if (flow.google && own.email !== email) {
          phase = "email_conflict";
          if (await users.findOne({ email, id: { $ne: own.id } }))
            throw Error();
          // Atomic replacement, unique email index enforces collision protection even under concurrency.
          phase = "link";
          user = await users.findOneAndUpdate(
            {
              id: own.id,
              email: own.email,
              identity: { $exists: false },
              suspendedAt: { $exists: false },
            },
            {
              $set: { email, identity, welcomePending: true },
              $inc: { authVersion: 1 },
            },
            { returnDocument: "after" },
          );
          if (!user) throw Error();
          await Promise.all([
            sessions.deleteMany({
              id: own.id,
              authVersion: { $ne: user.authVersion },
            }),
            pins.deleteMany({ email: own.email }),
          ]);
          cookie(res, "pin", "", 0);
        } else {
          user = await users.findOneAndUpdate(
            {
              id: own.id,
              email: own.email,
              suspendedAt: { $exists: false },
              $or: [{ identity: { $exists: false } }, { identity }],
            },
            {
              $set: {
                identity,
                ...(!own.identity && (flow.conversion || flow.google)
                  ? { welcomePending: true }
                  : {}),
              },
            },
            { returnDocument: "after" },
          );
          if (!user) throw Error();
        }
      } else if (!user) {
        phase = flow.google ? "email_conflict" : "link";
        if (await users.findOne({ email })) throw Error();
        phase = "link";
        const entry = {
          id: random(),
          identity,
          email,
          createdAt: now().toISOString(),
          name: flow.google
            ? "Brauer " + random().slice(0, 6)
            : String(claims.preferred_username || "Brauer").slice(0, 60),
          ...(flow.google ? { welcomePending: true } : {}),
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
      // Account creation must survive mail service failure.
      if (user.welcomePending)
        await welcome(user.id).catch((error) =>
          logMailFailure("welcome_delivery_failed", error),
        );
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
  const ip = clientIp(req);
  if (action === "google-register") {
    if (!seaEnabled || clientId !== "probier-mein-bier")
      throw new HttpError(
        503,
        "Die Google-Registrierung ist momentan nicht verfügbar.",
      );
    if (who.sea) throw new HttpError(409, "Du hast bereits ein Konto.");
    if (
      who.id &&
      !(await users.findOne({
        id: who.id,
        email: { $type: "string" },
        identity: { $exists: false },
        suspendedAt: { $exists: false },
      }))
    )
      throw new HttpError(409, "Bitte mit deinem bestehenden Konto anmelden.");
    await throttle("google-registration:" + (who.id || ip), 10, 600);
    try {
      const { oidc, cfg } = await provider();
      const verifier = oidc.randomPKCECodeVerifier(),
        nonce = oidc.randomNonce(),
        state = oidc.randomState(),
        token = random();
      const challenge = await oidc.calculatePKCECodeChallenge(verifier);
      const response = await fetch(
        issuer.replace(/\/+$/, "") + "/api/account-conversion/google",
        {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(10000),
          headers: {
            "Content-Type": "application/json",
            Authorization:
              "Basic " +
              Buffer.from(clientId + ":" + secret).toString("base64"),
          },
          body: JSON.stringify({ state, challenge }),
        },
      );
      const result = await response.json().catch(() => ({}));
      if (
        !response.ok ||
        typeof result.ticket !== "string" ||
        !/^[a-zA-Z0-9_-]{43}$/.test(result.ticket)
      )
        throw new HttpError(
          503,
          "Die Google-Registrierung ist momentan nicht verfügbar.",
        );
      const target = await oidc.buildAuthorizationUrlWithPAR(cfg, {
        redirect_uri: callback,
        scope: "openid profile email seaspider",
        state,
        nonce,
        code_challenge_method: "S256",
        code_challenge: challenge,
        prompt: "login",
        login_hint: "pmb-google:" + result.ticket,
      });
      await flows.insertOne({
        _id: hash(token),
        state,
        nonce,
        verifier,
        session: hash(read(req, "sid")),
        google: true,
        ownerId: who.id,
        expires: later(600),
      });
      cookie(res, "flow", token, 600);
      return send(res, 200, { url: target.href });
    } catch (error) {
      if (error instanceof HttpError) throw error;
      logSeaFailure("google_registration", error);
      throw new HttpError(
        503,
        "Die Google-Registrierung konnte nicht gestartet werden. Bitte erneut versuchen.",
      );
    }
  }
  if (action === "convert") {
    if (!who.id) throw new HttpError(401, "Bitte anmelden.");
    if (!seaEnabled || clientId !== "probier-mein-bier")
      throw new HttpError(
        503,
        "Die Kontoumwandlung ist momentan nicht verfügbar.",
      );
    if (who.sea) throw new HttpError(409, "Du hast bereits ein Konto.");
    await throttle("convert:" + who.id, 5, 600);
    const own = await users.findOne({
      id: who.id,
      suspendedAt: { $exists: false },
    });
    if (!own?.email || own.identity)
      throw new HttpError(
        409,
        "Für diese E-Mail-Adresse besteht bereits ein Konto. Bitte mit dem bestehenden Konto anmelden.",
      );
    const body = await parseBody(req, 4096);
    const username =
      typeof body.username === "string" ? body.username.trim() : "";
    const password = body.password;
    if (!/^[a-zA-Z0-9._-]{2,64}$/.test(username))
      throw new HttpError(
        400,
        "Der Benutzername muss 2 bis 64 Buchstaben, Ziffern, Punkte, Unterstriche oder Bindestriche enthalten.",
      );
    if (
      typeof password !== "string" ||
      [...password].length < 15 ||
      [...password].length > 128 ||
      password !== body.confirmation
    )
      throw new HttpError(
        400,
        "Das Kennwort muss 15 bis 128 Zeichen enthalten und die Bestätigung muss übereinstimmen.",
      );
    try {
      const { oidc, cfg } = await provider();
      if (!cfg.serverMetadata().pushed_authorization_request_endpoint)
        throw new HttpError(
          503,
          "Die Kontoumwandlung ist momentan nicht verfügbar.",
        );
      const verifier = oidc.randomPKCECodeVerifier(),
        nonce = oidc.randomNonce(),
        state = oidc.randomState(),
        token = random();
      const challenge = await oidc.calculatePKCECodeChallenge(verifier);
      const response = await fetch(
        issuer.replace(/\/+$/, "") + "/api/account-conversion",
        {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(10000),
          headers: {
            "Content-Type": "application/json",
            Authorization:
              "Basic " +
              Buffer.from(clientId + ":" + secret).toString("base64"),
          },
          body: JSON.stringify({
            email: own.email,
            username,
            password,
            state,
            challenge,
          }),
        },
      );
      const result = await response.json().catch(() => ({}));
      if (response.status === 409)
        throw new HttpError(
          409,
          "E-Mail-Adresse oder Benutzername ist bereits registriert. Vermutlich besteht bereits ein Konto. Melde dich mit diesem an oder wähle einen anderen Benutzernamen.",
        );
      if (response.status === 400)
        throw new HttpError(
          400,
          "Das Kennwort ist zu leicht zu erraten oder die Eingaben sind ungültig. Bitte wähle eine lange, einzigartige Passphrase.",
        );
      if (
        !response.ok ||
        typeof result.ticket !== "string" ||
        !/^[a-zA-Z0-9_-]{43}$/.test(result.ticket)
      )
        throw new HttpError(
          503,
          "Die Kontoumwandlung konnte nicht abgeschlossen werden. Bitte erneut versuchen.",
        );
      const target = await oidc.buildAuthorizationUrlWithPAR(cfg, {
        redirect_uri: callback,
        scope: "openid profile email seaspider",
        state,
        nonce,
        code_challenge_method: "S256",
        code_challenge: challenge,
        prompt: "login",
        login_hint: "pmb-convert:" + result.ticket,
      });
      await flows.insertOne({
        _id: hash(token),
        state,
        nonce,
        verifier,
        session: hash(read(req, "sid")),
        conversion: true,
        expires: later(600),
      });
      cookie(res, "flow", token, 600);
      return send(res, 200, { url: target.href });
    } catch (error) {
      if (error instanceof HttpError) throw error;
      logSeaFailure("conversion", error);
      throw new HttpError(
        503,
        "Die Kontoumwandlung konnte nicht abgeschlossen werden. Bitte erneut versuchen.",
      );
    }
  }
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
    await throttle("mail:" + ip, 30, 600);
    await throttle("mail:global", 150, 3600);
    await throttle("address:" + email, 4, 900);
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
    await throttle("verify:" + ip, 100, 600);
    await throttle("verify:global", 1000, 3600);
    const token = read(req, "pin"),
      body = await parseBody(req, 4096);
    const entry = await pins.findOneAndUpdate(
      { _id: hash(token), expires: { $gt: now() }, attempts: { $lt: 5 } },
      { $inc: { attempts: 1 } },
    );
    if (entry) await throttle("verify:address:" + entry.email, 15, 900);
    if (
      !entry ||
      !/^\d{6}$/.test(String(body.pin)) ||
      !timingSafeEqual(Buffer.from(entry.proof, "hex"), Buffer.from(proof(token, String(body.pin)), "hex")) ||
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
    await login(req, res, user!.id, false, undefined, entry.email);
    return send(res, 200, { ok: true });
  }
  throw new HttpError(404, "Unbekannte Aktion.");
}
