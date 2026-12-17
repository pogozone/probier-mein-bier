const test = require('node:test');
const assert = require('node:assert/strict');

// Run against the local demo server with node --test
const base = 'http://127.0.0.1:3411/api/';
test('Bootstrap liefert die erwarteten Listen', async () => {
  const response = await fetch(base + 'bootstrap');
  assert.equal(response.status, 200);
  const data = await response.json();
  for (const key of ['users', 'beers', 'requests', 'reviews']) {
    assert.ok(Array.isArray(data[key]), key);
  }
});

for (const [route, status, message] of [
  ['beers', 400, 'Pflichtfelder fehlen.'],
  ['requests', 404, 'Bier nicht gefunden.'],
  ['reviews', 400, 'Für dieses Bier gibt es keine angenommene Anfrage.']
]) {
  test('POST ' + route + ' erreicht die Validierung', async () => {
    const response = await fetch(base + route, { method: 'POST', body: '{}' });
    assert.equal(response.status, status);
    assert.equal((await response.json()).error, message);
  });
}

test('Unbekannte API-Route liefert JSON', async () => {
  const response = await fetch(base + 'unknown');
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error, 'Nicht gefunden.');
});
