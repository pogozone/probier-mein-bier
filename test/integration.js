const test = require('node:test'),
  assert = require('node:assert/strict');
const { fixture } = require('./harness');
const { services, browser } = require('./services');
test('Live auch ohne Datenbank, Readiness und API melden 503', async (t) => {
  const base = await (await fixture(t, true)).start();
  for (const path of ['/health/ready', '/api/bootstrap'])
    assert.equal((await fetch(base + path)).status, 503);
});
const offer = {
  name: 'Melonaut',
  style: 'Pils',
  recipeKey: 'melon',
  postalCode: '80803',
  city: 'München',
  pickupAvailable: true,
  bottles: 5,
  available: true,
};
const score = { appearance: 4, aroma: 8, flavor: 16, mouthfeel: 4, overall: 8 };
test('Anonyme Ansicht, drei Konten, Eigentum, Blindheit, E-Mail, SeaSpider, Export, Löschung', async (t) => {
  const s = await services(t),
    { start, db } = await fixture(t),
    base = await start({ ...s.env, NODE_ENV: "production" });
  const a = browser(base, s),
    b = browser(base, s),
    c = browser(base, s);
  const uid = await a.login('a@example.org');
  const owner = await b.login('b@example.org');
  await c.login('c@example.org');
  const { id } = await b.api('beers', 201, { ...offer, ownerId: uid });
  const path = 'beers/' + id;
  assert.equal((await a.api(path)).beer.ownerId, owner);
  await a.api(path, 404, offer, 'PATCH');
  await a.api(path + '/availability', 404, { available: false }, 'PATCH');
  await b.api(path, 200, { ...offer, name: 'Melonaut II' }, 'PATCH');
  const guest = browser(base, s);
  await guest.api('beers', 401, offer);
  await guest.api('dashboard', 403);
  for (const client of [c, a]) {
    const q = await client.api('requests', 201, {
      beerId: id,
      requesterId: owner,
    });
    await client.api(
      'requests/' + q.id,
      404,
      { status: 'handed_over' },
      'PATCH',
    );
    await b.api('requests/' + q.id, 200, { status: 'handed_over' }, 'PATCH');
    await b.api('requests/' + q.id, 409, { status: 'declined' }, 'PATCH');
    if (client === a) {
      await a.sea();
      assert.deepEqual((await a.api(path)).reviews, []);
      await a.api('auth/logout', 200, {});
      assert.equal(await a.login('a@example.org'), uid);
    }
    await client.api('reviews', 400, { ...score, requestId: q.id, aroma: 11 });
    const review = await client.api('reviews', 201, {
      ...score,
      requestId: q.id,
      reviewerId: owner,
    });
    await client.api('reviews', 409, { ...score, requestId: q.id });
    await b.api('reviews/' + review.id, 404, null, 'DELETE');
    if (client === a) {
      const result = await a.api(path);
      assert.equal(result.reviews.length, 1);
      assert.equal(result.reviews[0].reviewerId, uid);
      assert.equal(result.beer.averageScore, null);
      assert.equal(result.sensory.count, 1);
      await a.api(
        'reviews/' + review.id,
        200,
        { ...score, flavor: 20 },
        'PATCH',
      );
      assert.equal((await a.api(path)).reviews[0].total, 44);
      await a.api('dashboard', 403);
      assert.equal((await b.api(path)).reviews.length, 2);
      assert.equal((await guest.api(path)).reviews.length, 0);
      assert.ok(
        !JSON.stringify(await guest.api('bootstrap')).includes('@example'),
      );
      await a.sea();
      assert.equal((await a.api(path)).reviews.length, 2);
      assert.equal((await a.api('dashboard')).given.length, 1);
      await a.api('reviews/' + review.id, 200, null, 'DELETE');
      assert.equal((await a.api(path)).reviews.length, 0);
      assert.equal((await b.api(path)).reviews.length, 1);
      await a.api('auth/logout', 200, {});
      await a.sea();
      assert.equal((await a.api('bootstrap')).currentUserId, uid);
    }
  }
  await db.collection('beers').insertMany(
    Array.from({ length: 15 }, (_, i) => ({
      ...offer,
      id: 'extra' + i,
      ownerId: owner,
      createdAt: '2099',
    })),
  );
  const first = await a.api('bootstrap'),
    second = await a.api('bootstrap?page=2');
  assert.equal(first.marketIds.length, 12);
  assert.ok(first.hasNext);
  assert.ok(second.marketIds.includes(id));
  assert.ok(!second.marketIds.some((id) => first.marketIds.includes(id)));
  assert.ok(s.messages.filter((x) => x === 'b@example.org').length > 1);
});
test('Verknüpfung nur bei gleichem Konto, Rolle und App prüfen', async (t) => {
  const s = await services(t),
    base = await (await fixture(t)).start(s.env);
  const a = browser(base, s),
    b = browser(base, s);
  await a.login('a@example.org');
  await b.sea('link');
  await b.login('b@example.org');
  await b.sea('link');
  s.person.role = 'denied';
  await a.sea('permission');
  s.person.role = 'admin';
  s.person.application = 'other';
  await a.sea('permission');
  await a.api('dashboard', 403);
});
test('Optionales Altprofil wird vor dem ersten Login übernommen', async (t) => {
  const s = await services(t),
    { start, db } = await fixture(t);
  await db.collection('users').insertOne({ id: 'u1', name: 'Altprofil' });
  const base = await start({ ...s.env, LEGACY_U1_EMAIL: 'alt@example.org' });
  const a = browser(base, s);
  assert.equal(await a.login('alt@example.org'), 'u1');
  assert.ok((await a.api('bootstrap')).myEmail === 'alt@example.org');
});

test('SeaSpider-Erstanmeldung, Wiederanmeldung und Mail-Stufe bleiben getrennt', async (t) => {
  const s = await services(t),
    { start, db } = await fixture(t);
  const base = await start(s.env);
  const a = browser(base, s);
  const guest = await a.api('bootstrap');
  assert.equal(guest.seaRegistrationUrl, s.env.SEASPIDER_ISSUER + '/register');
  assert.equal((await fetch(guest.seaRegistrationUrl)).status, 200);
  assert.equal(guest.seaEnabled, true);
  await a.sea();
  const first = await a.api('bootstrap');
  assert.ok(first.currentUserId);
  assert.equal(first.sea, true);
  await a.api('dashboard');
  await a.api('auth/logout', 200, {});
  await a.sea();
  assert.equal((await a.api('bootstrap')).currentUserId, first.currentUserId);
  assert.equal(
    await db.collection('users').countDocuments({ email: s.person.email }),
    1,
  );
  await a.api('auth/logout', 200, {});
  assert.equal(await a.login(s.person.email), first.currentUserId);
  assert.equal((await a.api('bootstrap')).sea, false);
  await a.api('dashboard', 403);
});
