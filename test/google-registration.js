const test = require("node:test");
const assert = require("node:assert/strict");
const { fixture } = require("./harness");
const { services, browser } = require("./services");

test("Google: Kontoumwandlung, E-Mail-Wechsel, alte Sitzungen, Besitz und zweisprachige Willkommensmail", async (t) => {
  const s = await services(t, "probier-mein-bier");
  const { start, db } = await fixture(t);
  const base = await start({ ...s.env, NODE_ENV: "production" });
  const owner = browser(base, s),
    oldSession = browser(base, s),
    oldPin = browser(base, s);
  const old = "old@example.org",
    email = "google@example.org";
  const id = await owner.login(old);
  await oldSession.login(old);
  await oldPin.api("auth/pin", 200, { email: old });
  const pin = s.codes.get(old);
  const beer = await owner.api("beers", 201, {
    name: "Google-Pils",
    style: "Pils",
    postalCode: "80803",
    city: "München",
    available: true,
    pickupAvailable: true,
    bottles: 5,
  });
  Object.assign(s.person, { email, google_account: true });
  await owner.sea("ok", "google-register");
  const data = await owner.api("bootstrap");
  assert.equal(data.currentUserId, id);
  assert.equal(data.myEmail, email);
  assert.equal(data.sea, true);
  assert.equal(data.admin, false);
  assert.ok(data.beers.some((b) => b.id === beer.id && b.ownerId === id));
  assert.equal(await db.collection("users").countDocuments({ email: old }), 0);
  assert.equal((await oldSession.api("bootstrap")).currentUserId, "");
  await oldPin.api("auth/verify", 400, { pin });
  const welcome = () =>
    s.deliveries.filter(
      (d) => d.address === email && /welcome to/i.test(d.raw),
    );
  assert.equal(welcome().length, 1);
  const body = welcome()[0].raw.replace(/=\r?\n/g, "");
  assert.match(body, /Herzlich willkommen/);
  assert.match(body, /google@example.org/);
  assert.match(body, /welcome to/i);
  const repeat = browser(base, s);
  await repeat.sea("ok", "google-register");
  assert.equal((await repeat.api("bootstrap")).currentUserId, id);
  assert.equal(welcome().length, 1);
});

test("Google: direkte Registrierung, E-Mail-Konflikt und unzulässige Claims", async (t) => {
  const s = await services(t, "probier-mein-bier");
  const { start, db } = await fixture(t);
  const base = await start({ ...s.env, NODE_ENV: "production" });
  const client = browser(base, s);
  Object.assign(s.person, {
    email: "new@example.org",
    sub: "new-google",
    google_account: true,
  });
  await client.sea("ok", "google-register");
  assert.equal((await client.api("bootstrap")).myEmail, "new@example.org");
  const old = browser(base, s),
    other = browser(base, s);
  const id = await old.login("old@example.org");
  await other.login("other@example.org");
  Object.assign(s.person, { email: "other@example.org", sub: "other-google" });
  await old.sea("email_conflict", "google-register");
  assert.equal((await old.api("bootstrap")).currentUserId, id);
  assert.equal((await old.api("bootstrap")).myEmail, "old@example.org");
  Object.assign(s.person, {
    email: "safe@example.org",
    sub: "safe-google",
    google_account: false,
  });
  await old.sea("permission", "google-register");
  Object.assign(s.person, { google_account: true, role: "admin" });
  await old.sea("permission", "google-register");
  assert.equal(
    await db.collection("users").countDocuments({ email: "safe@example.org" }),
    0,
  );
});
