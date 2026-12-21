const test = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('./harness');
test('Routing und Antwortformate', async (t) => {
  const base = await (await fixture(t)).start();
  for (const path of [
    '/',
    '/app.js',
    '/sensory.js',
    '/styles.css',
    '/health/live',
    '/health/ready',
  ]) {
    const r = await fetch(base + path);
    assert.equal(r.status, 200, path);
    await r.text();
  }
  const data = await fetch(base + '/api/bootstrap').then((r) => r.json());
  for (const key of ['users', 'beers', 'requests', 'reviews'])
    assert.ok(Array.isArray(data[key]));
  for (const [path, status, message] of [
    ['beers', 400, 'Pflichtfelder fehlen.'],
    ['requests', 404, 'Bier nicht gefunden.'],
    ['reviews', 400, 'Für dieses Bier gibt es keine angenommene Anfrage.'],
  ]) {
    const r = await fetch(base + '/api/' + path, {
      method: 'POST',
      body: '{}',
    });
    assert.equal(r.status, status);
    assert.equal((await r.json()).error, message);
  }
});
test('Konkurrierende Anfragen und erneute Anfrage nach Ablehnung', async (t) => {
  const base = await (await fixture(t)).start();
  const submit = () =>
    fetch(base + '/api/requests', {
      method: 'POST',
      body: JSON.stringify({ beerId: 'b1', requesterId: 'u3' }),
    });
  const responses = await Promise.all([submit(), submit()]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [201, 409]);
  const q = await responses.find((r) => r.ok).json();
  const r = await fetch(base + '/api/requests/' + q.id, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'declined' }),
  });
  assert.equal(r.status, 200);
  assert.equal((await submit()).status, 201);
});
