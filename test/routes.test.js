const test = require('node:test'),
  assert = require('node:assert/strict');
const { fixture } = require('./harness');
const { services, browser } = require('./services');
test('Routing, PIN-Limit, CSRF, konkurrierende Anfragen und erneute Anfrage nach Ablehnung', async (t) => {
  const s = await services(t),
    base = await (await fixture(t)).start(s.env);
  for (const path of [
    '/',
    '/app.js',
    '/account.js',
    '/sensory.js',
    '/styles.css',
    '/health/live',
    '/health/ready',
  ])
    assert.equal((await fetch(base + path)).status, 200);
  const a = browser(base, s);
  await a.api('unknown', 404);
  await a.api('bootstrap?page=0', 400);
  assert.equal(
    (await fetch(base + '/api/auth/logout', { method: 'POST' })).status,
    403,
  );
  await a.api('auth/pin', 200, { email: 'a@example.org' });
  for (let i = 0; i < 5; i++)
    await a.api('auth/verify', 400, { pin: 'invalid' });
  await a.api('auth/verify', 400, { pin: s.codes.get('a@example.org') });
  await a.login('a@example.org');
  await a.api('beers', 400, {});
  await a.api('beers', 413, { description: 'x'.repeat(1000001) });
  const b = browser(base, s);
  await b.login('b@example.org');
  const offer = {
    name: 'Pils',
    style: 'Pils',
    city: 'München',
    postalCode: '80803',
    pickupAvailable: true,
    bottles: 5,
    available: true,
  };
  const { id } = await b.api('beers', 201, offer);
  const post = () => a.api('requests', 201, { beerId: id });
  const results = await Promise.allSettled([post(), post()]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.match(
    String(results.find((r) => r.status === 'rejected').reason),
    /409/,
  );
  const q = results.find((r) => r.status === 'fulfilled').value;
  await b.api('requests/' + q.id, 200, { status: 'declined' }, 'PATCH');
  await post();
  for (let i = 0; i < 50 && s.messages.length < 6; i++)
    await new Promise((r) => setTimeout(r, 50));
  assert.equal(s.messages.length, 6);
});
