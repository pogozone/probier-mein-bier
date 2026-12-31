const { SMTPServer } = require("smtp-server");
const http = require("node:http");
const { once } = require("node:events");
const assert = require("node:assert/strict");
async function services(t, clientId = "pmb") {
  const codes = new Map(),
    messages = [],
    deliveries = [];
  const mail = new SMTPServer({
    disabledCommands: ["STARTTLS", "AUTH"],
    authOptional: true,
    onData(stream, session, done) {
      let raw = "";
      stream.on("data", (c) => (raw += c));
      stream.on("end", () => {
        const address = session.envelope.rcptTo[0].address;
        messages.push(address);
        deliveries.push({ address, raw });
        const pin = raw.match(/lautet (\d{6})/);
        if (pin) codes.set(address, pin[1]);
        done();
      });
    },
  });
  await new Promise((resolve) => mail.listen(0, "127.0.0.1", resolve));
  t.after(() => mail.close());
  const { generateKeyPair, SignJWT, exportJWK } = await import("jose");
  const keys = await generateKeyPair("ES256"),
    jwk = await exportJWK(keys.publicKey);
  const person = {
    email: "a@example.org",
    email_verified: true,
    role: "user",
    application: clientId,
    sub: "id-a",
  };
  let params;
  const tickets = new Map(),
    pushed = new Map();
  const crypto = require("node:crypto");
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, issuer);
    const json = (v) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(v));
    };
    if (url.pathname.includes("well-known"))
      return json({
        issuer,
        authorization_endpoint: issuer + "/authorize",
        token_endpoint: issuer + "/token",
        pushed_authorization_request_endpoint: issuer + "/par",
        request_uri_parameter_supported: true,
        jwks_uri: issuer + "/keys",
        userinfo_endpoint: issuer + "/userinfo",
        response_types_supported: ["code"],
        subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: ["ES256"],
      });
    if (url.pathname === "/register") {
      res.end("SeaSpider registration");
      return;
    }
    if (
      url.pathname === "/api/account-conversion/google" ||
      url.pathname === "/api/account-conversion" ||
      url.pathname === "/par"
    ) {
      assert.equal(
        decodeURIComponent(
          Buffer.from(req.headers.authorization.slice(6), "base64").toString(),
        ),
        clientId + ":test",
      );
      let body = "";
      for await (const chunk of req) body += chunk;
      if (url.pathname.endsWith("/google")) {
        const input = JSON.parse(body);
        assert.deepEqual(Object.keys(input).sort(), ["challenge", "state"]);
        const ticket = crypto.randomBytes(32).toString("base64url");
        tickets.set(ticket, input);
        return json({ ticket });
      }
      if (url.pathname === "/api/account-conversion") {
        const input = JSON.parse(body);
        assert.equal(input.email, person.email);
        assert.match(input.username, /^[a-zA-Z0-9._-]{2,64}$/);
        assert.ok(input.password.length >= 15);
        const ticket = crypto.randomBytes(32).toString("base64url");
        tickets.set(ticket, { state: input.state, challenge: input.challenge });
        return json({ ticket });
      }
      const p = new URLSearchParams(body);
      const ticket = p.get("login_hint").replace(/^pmb-(google|convert):/, "");
      assert.deepEqual(tickets.get(ticket), {
        state: p.get("state"),
        challenge: p.get("code_challenge"),
      });
      tickets.delete(ticket);
      const request_uri =
        "urn:ietf:params:oauth:request_uri:" + crypto.randomUUID();
      pushed.set(request_uri, p);
      res.statusCode = 201;
      return json({ request_uri, expires_in: 90 });
    }
    if (url.pathname === "/authorize") {
      params =
        pushed.get(url.searchParams.get("request_uri")) || url.searchParams;
      const next = new URL(params.get("redirect_uri"));
      next.searchParams.set("state", params.get("state"));
      next.searchParams.set("code", "testcode");
      res.writeHead(302, { location: next.href });
      res.end();
      return;
    }
    if (url.pathname === "/keys") return json({ keys: [{ ...jwk, kid: "1" }] });
    if (url.pathname === "/token") {
      let body = "";
      for await (const chunk of req) body += chunk;
      const verifier = new URLSearchParams(body).get("code_verifier");
      assert.equal(
        require("node:crypto")
          .createHash("sha256")
          .update(verifier)
          .digest("base64url"),
        params.get("code_challenge"),
      );
      assert.equal(
        decodeURIComponent(
          Buffer.from(req.headers.authorization.slice(6), "base64").toString(),
        ),
        clientId + ":test",
      );
      const id_token = await new SignJWT({ nonce: params.get("nonce") })
        .setProtectedHeader({ alg: "ES256", kid: "1" })
        .setIssuedAt()
        .setExpirationTime("5m")
        .setSubject(person.sub)
        .setIssuer(issuer)
        .setAudience(clientId)
        .sign(keys.privateKey);
      return json({ access_token: "test", token_type: "Bearer", id_token });
    }
    if (url.pathname === "/userinfo") return json(person);
    res.writeHead(404);
    res.end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const issuer = "http://127.0.0.1:" + server.address().port;
  t.after(() => server.close());
  return {
    codes,
    messages,
    deliveries,
    person,
    env: {
      SMTP_URL: "smtp://127.0.0.1:" + mail.server.address().port,
      MAIL_FROM: "app@example.org",
      SEASPIDER_ISSUER: issuer,
      SEASPIDER_CLIENT_ID: clientId,
      SEASPIDER_CLIENT_SECRET: "test",
    },
  };
}
function browser(base, services) {
  const jar = new Map();
  async function get(url, options = {}) {
    const r = await fetch(url, {
      ...options,
      headers: {
        "X-PMB": "1",
        "Content-Type": "application/json",
        cookie: [...jar].map(([k, v]) => k + "=" + v).join("; "),
      },
      redirect: "manual",
    });
    for (const str of r.headers.getSetCookie()) {
      const [k, v] = str.split(";")[0].split("=");
      jar.set(k, v);
    }
    return r;
  }
  async function api(path, status = 200, body, method = body ? "POST" : "GET") {
    const r = await get(base + "/api/" + path, {
      method,
      body: body ? JSON.stringify(body) : undefined,
    });
    const value = await r.json();
    assert.equal(r.status, status, path + JSON.stringify(value).slice(0, 100));
    return value;
  }
  async function login(email) {
    await api("auth/pin", 200, { email });
    const pin = services.codes.get(email);
    assert.ok(pin);
    await api("auth/verify", 200, { pin });
    await api("auth/verify", 400, { pin });
    return (await api("bootstrap")).currentUserId;
  }
  async function sea(expected = "ok", action = "sea") {
    const { url } = await api("auth/" + action, 200, {});
    const redirect = await fetch(url, { redirect: "manual" });
    const response = await get(redirect.headers.get("location"));
    assert.equal(
      new URL(response.headers.get("location")).searchParams.get("auth"),
      expected,
    );
  }
  return { api, login, sea, get };
}
module.exports = { services, browser };
