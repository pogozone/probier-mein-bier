const test = require("node:test");
const assert = require("node:assert/strict");
const { fixture } = require("./harness");
const { services, browser } = require("./services");

test("Administration: SeaSpider-Rolle, Listen, Filter, Datenschutz, Moderation, Audit und System", async (t) => {
  const s = await services(t);
  const { start, db } = await fixture(t);
  const base = await start(s.env);
  const guest = browser(base, s),
    owner = browser(base, s),
    reviewer = browser(base, s),
    admin = browser(base, s);
  const ownerId = await owner.login("owner@example.org");
  const reviewerId = await reviewer.login("a@example.org");
  const privateProfile = {
    name: "Privater Anzeigename",
    street: "SECRET_PROFILE_ADDRESS",
    houseNumber: "7",
    postalCode: "80000",
    city: "München",
    country: "Deutschland",
  };
  await guest.api("profile", 401, privateProfile, "PATCH");
  await owner.api("profile", 403, privateProfile, "PATCH");
  assert.deepEqual((await owner.api("bootstrap")).myProfile, { linked: false });
  const originalPerson = { ...s.person };
  Object.assign(s.person, { email: "owner@example.org", sub: "owner-id" });
  await owner.sea();
  Object.assign(s.person, originalPerson);
  await owner.api("profile", 200, privateProfile, "PATCH");
  const mailOnly = browser(base, s);
  assert.equal(await mailOnly.login("owner@example.org"), ownerId);
  assert.deepEqual((await mailOnly.api("bootstrap")).myProfile, {
    linked: true,
  });
  assert.ok(
    !JSON.stringify(await mailOnly.api("bootstrap")).includes(
      privateProfile.street,
    ),
  );
  await mailOnly.api(
    "profile",
    403,
    { ...privateProfile, street: "NOT_ALLOWED" },
    "PATCH",
  );
  assert.equal(
    (await owner.api("bootstrap")).myProfile.address.street,
    privateProfile.street,
  );
  await owner.api(
    "profile",
    400,
    { ...privateProfile, email: "bad@example.org" },
    "PATCH",
  );
  assert.equal((await owner.api("bootstrap")).myEmail, "owner@example.org");
  assert.ok(
    !JSON.stringify(await reviewer.api("bootstrap")).includes(
      privateProfile.street,
    ),
  );
  await guest.api("admin/users", 401);
  await owner.api("admin/users", 403);
  await reviewer.sea();
  assert.equal((await reviewer.api("bootstrap")).admin, false);
  await reviewer.api("admin/users", 403);
  s.person.email = "admin@example.org";
  s.person.sub = "admin-id";
  s.person.role = "admin";
  await admin.sea();
  const bootstrap = await admin.api("bootstrap");
  assert.equal(bootstrap.admin, true);
  assert.ok(!JSON.stringify(bootstrap).includes(privateProfile.street));
  assert.ok(
    !JSON.stringify(await admin.api("admin/users")).includes(
      privateProfile.street,
    ),
  );
  const beer = await owner.api("beers", 201, {
    name: "Admin [Test]",
    style: "Pils",
    postalCode: "80803",
    city: "München",
    available: true,
    pickupAvailable: true,
    shippingAvailable: true,
    shippingCost: 0,
    bottles: 5,
  });
  const q = await reviewer.api("requests", 201, {
    beerId: beer.id,
    handover: "shipping",
    shippingName: "Private Name",
    shippingStreet: "Private Street",
    shippingPostalCode: "99999",
    shippingCity: "Private City",
    shippingCountry: "Deutschland",
  });
  // Additional private fields must never leak in the admin API, including unanticipated fields.
  await db.collection("requests").updateOne(
    { id: q.id },
    {
      $set: {
        pickupNote: "SECRET_PICKUP",
        pickupReply: "SECRET_REPLY",
        declineMessage: "SECRET_DECLINE",
        message: "SECRET_MESSAGE",
        futureContactField: "SECRET_FUTURE",
      },
    },
  );
  await owner.api("requests/" + q.id, 200, { status: "shipped" }, "PATCH");
  const review = await reviewer.api("reviews", 201, {
    requestId: q.id,
    appearance: 4,
    aroma: 7,
    flavor: 15,
    mouthfeel: 4,
    overall: 8,
  });
  const list = await admin.api(
    "admin/beers?search=%5BTest%5D&pageSize=1&sort=name&direction=asc",
  );
  assert.equal(list.total, 1);
  assert.equal(list.rows[0].reviewCount, 1);
  assert.equal(list.rows[0].ownerId, ownerId);
  assert.equal(
    (await admin.api("admin/beers?search=%5BTest%5D&pageSize=1&page=2")).rows
      .length,
    0,
  );
  await admin.api("admin/beers?sort=__proto__", 400);
  await admin.api("admin/beers?filter=toString", 400);
  await admin.api("admin/beers?pageSize=101", 400);
  const us = await admin.api("admin/users?search=a%40example.org");
  assert.equal(us.rows[0].reviewCount, 1);
  assert.equal(us.rows[0].requestCount, 1);
  assert.ok(us.rows[0].createdAt && us.rows[0].lastActivityAt);
  assert.equal(
    (await admin.api("admin/users?search=owner%40example.org")).rows[0]
      .beerCount,
    1,
  );
  const r = await admin.api("admin/requests?filter=reviewed");
  assert.ok(r.rows.some((row) => row.id === q.id));
  const serialized = JSON.stringify(r);
  for (const secret of [
    "Private Street",
    "Private Name",
    "Private City",
    "SECRET_",
    "shippingAddress",
    "pickupNote",
    "declineMessage",
    "futureContactField",
  ])
    assert.ok(!serialized.includes(secret), secret);
  assert.ok(
    !(await admin.api("bootstrap")).requests.some((row) => row.id === q.id),
  );
  assert.ok(
    (await admin.api("admin/reviews")).rows.some((row) => row.id === review.id),
  );
  assert.ok((await admin.api("admin/statistics")).reviewCount >= 1);
  const status = await admin.api("admin/system");
  assert.equal(status.database, "ok");
  assert.equal(status.storage.status, "ok");
  assert.equal(status.mailConfigured, true);
  await db.collection("mailEvents").insertOne({
    event: "notification_failed",
    code: "ECONNECTION",
    at: new Date(),
    recipient: "SECRET_RECIPIENT",
  });
  const sys = await admin.api("admin/system");
  assert.equal(sys.failureCount, 1);
  assert.ok(!JSON.stringify(sys).includes("SECRET_RECIPIENT"));
  await reviewer.api(
    "admin/beers/" + beer.id,
    403,
    { hidden: true, reason: "x" },
    "PATCH",
  );
  await admin.api("admin/beers/" + beer.id, 400, { hidden: true }, "PATCH");
  await admin.api(
    "admin/beers/" + beer.id,
    200,
    { hidden: true, reason: "Moderation" },
    "PATCH",
  );
  await guest.api("beers/" + beer.id, 404);
  await owner.api(
    "beers/" + beer.id + "/visibility",
    409,
    { hidden: false },
    "PATCH",
  );
  await admin.api(
    "admin/beers/" + beer.id,
    200,
    { hidden: false, reason: "Freigegeben" },
    "PATCH",
  );
  await guest.api("beers/" + beer.id);
  await admin.api(
    "admin/reviews/" + review.id,
    200,
    { reason: "Testmoderation" },
    "DELETE",
  );
  assert.ok(
    (await admin.api("admin/requests?filter=open")).rows.some(
      (row) => row.id === q.id,
    ),
  );
  await admin.api(
    "admin/users/" + reviewerId,
    200,
    { suspended: true, reason: "Test" },
    "PATCH",
  );
  assert.equal((await reviewer.api("bootstrap")).currentUserId, "");
  await reviewer.api("auth/pin", 200, { email: "a@example.org" });
  await reviewer.api("auth/verify", 403, { pin: s.codes.get("a@example.org") });
  s.person.email = "a@example.org";
  s.person.sub = "id-a";
  s.person.role = "user";
  await reviewer.sea("permission");
  await admin.api(
    "admin/users/" + bootstrap.currentUserId,
    400,
    { suspended: true, reason: "Self" },
    "PATCH",
  );
  await admin.api(
    "admin/users/" + reviewerId,
    200,
    { suspended: false, reason: "Entsperrt" },
    "PATCH",
  );
  await reviewer.login("a@example.org");
  const log = await admin.api("admin/audit?filter=success");
  assert.equal(log.total, 5);
  assert.ok(log.rows.every((row) => row.reason && row.actor && row.createdAt));
  await admin.api("auth/logout", 200, {}, "POST");
  await admin.login("admin@example.org");
  assert.equal((await admin.api("bootstrap")).admin, false);
  await admin.api("admin/audit", 403);
});
