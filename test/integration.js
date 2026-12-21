const test = require('node:test'),
  assert = require('node:assert/strict');
const { fixture } = require('./harness');
test('Live auch ohne Datenbank, Readiness und API melden 503', async (t) => {
  const base = await (await fixture(t, true)).start();
  for (const path of ['/health/ready', '/api/bootstrap'])
    assert.equal((await fetch(base + path)).status, 503);
});
test('Angebot bis Bewertung, Blindheit und Seitenwechsel', async (t) => {
  const { start, db } = await fixture(t);
  const base = await start();
  async function call(
    path,
    status = 200,
    body,
    method = body ? 'POST' : 'GET',
  ) {
    const r = await fetch(base + '/api/' + path, {
      method,
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    const data = await r.json();
    assert.equal(r.status, status, path + JSON.stringify(data).slice(0, 100));
    return data;
  }
  await call('unknown', 404);
  await call('bootstrap?page=-1', 400);
  await call('beers', 400, '{');
  await call('beers', 400, {});
  await call('beers', 413, 'x'.repeat(1000001));
  await call('requests', 404, {});
  await call('reviews', 400, {});
  const offer = {
    recipeKey: 'Pils A',
    styleTarget: 'Melone',
    ownerId: 'u2',
    name: 'Melonaut',
    style: 'Pils',
    postalCode: '80803',
    city: 'München',
    pickupAvailable: true,
    available: true,
  };
  const { id } = await call('beers', 201, offer);
  await call(
    'beers/' + id + '/availability',
    200,
    { available: false },
    'PATCH',
  );
  await call('requests', 409, { beerId: id, requesterId: 'u1' });
  await call(
    'beers/' + id + '/availability',
    200,
    { available: true },
    'PATCH',
  );
  for (const user of ['u3', 'u1']) {
    const request = { beerId: id, requesterId: user };
    const q = await call('requests', 201, request);
    await call('requests', 409, request);
    const accept = () =>
      call('requests/' + q.id, 200, { status: 'accepted' }, 'PATCH');
    await accept();
    await call('requests/' + q.id, 409, { status: 'declined' }, 'PATCH');
    const review = {
      requestId: q.id,
      reviewerId: user,
      appearance: 4,
      aroma: 8,
      flavor: 16,
      mouthfeel: 4,
      overall: 8,
    };
    await call('reviews', 400, { ...review, aroma: 11 });
    await call('reviews', 201, review);
    await call('reviews', 409, review);
    const result = await call('beers/' + id);
    if (user === 'u3') {
      assert.equal(result.beer.styleTarget, undefined);
      assert.equal(result.sensory, null);
      assert.deepEqual(result.reviews, []);
      assert.equal(result.beer.averageScore, null);
    } else {
      assert.equal(result.sensory.count, 2);
      assert.equal(result.beer.averageScore, 40);
    }
  }
  await db
    .collection('beers')
    .insertMany(
      Array.from({ length: 15 }, (_, i) => ({
        ...offer,
        recipeKey: 'pils a',
        id: 'extra' + i,
        createdAt: '2099',
      })),
    );
  const owner = await start('u2');
  const owned = await fetch(owner + '/api/beers/' + id).then((r) => r.json());
  assert.equal(owned.history.length, 16);
  const first = await call('bootstrap'),
    second = await call('bootstrap?page=2');
  assert.equal(first.marketIds.length, 12);
  assert.ok(first.hasNext);
  assert.ok(second.marketIds.includes(id));
  assert.ok(first.beers.some((b) => b.id === id));
  assert.ok(!second.marketIds.some((id) => first.marketIds.includes(id)));
});
