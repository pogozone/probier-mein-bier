const test = require('node:test');
const assert = require('node:assert/strict');
const { readdir, stat } = require('node:fs/promises');
const { join } = require('node:path');
const sharp = require('sharp');
const { fixture } = require('./harness');
const { services, browser } = require('./services');

test('Werkbank: Fotos, Persistenz, Besitzerrechte, Sichtbarkeit, Mail und Kaskaden', async (t) => {
  const s = await services(t);
  const { start, db, uploads } = await fixture(t);
  const base = await start(s.env);
  const owner = browser(base, s),
    reviewer = browser(base, s),
    third = browser(base, s),
    guest = browser(base, s);
  const ownerId = await owner.login('owner@example.org');
  await reviewer.login('a@example.org');
  await third.login('third@example.org');
  const photo =
    'data:image/png;base64,' +
    (
      await sharp({
        create: { width: 12, height: 10, channels: 3, background: 'red' },
      })
        .png()
        .toBuffer()
    ).toString('base64');
  const offer = {
    name: 'Werkbank-Pils',
    style: 'Pils',
    postalCode: '80803',
    city: 'München',
    available: true,
    pickupAvailable: true,
  };
  await owner.api('beers', 400, { ...offer, image3: photo });
  await owner.api('beers', 400, {
    ...offer,
    image1: photo,
    image2: 'data:image/jpeg;base64,AAAA',
  });
  assert.deepEqual(await readdir(uploads), []);
  await owner.api('beers', 400, {
    ...offer,
    image1: photo.replace('png', 'jpeg'),
  });
  const item = await owner.api('beers', 201, {
    ...offer,
    image1: photo,
    image2: photo,
  });
  const path = 'beers/' + item.id;
  const [first, second] = item.images;
  assert.equal((await readdir(uploads)).length, 2);
  assert.equal((await stat(join(uploads, first))).mode & 0o777, 0o640);
  const imageURL = base + '/api/' + path + '/images/' + first;
  const response = await guest.get(imageURL);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/jpeg');
  assert.equal(
    (await sharp(Buffer.from(await response.arrayBuffer())).metadata()).format,
    'jpeg',
  );
  assert.equal(
    (await guest.get(base + '/api/' + path + '/images/not-a-file')).status,
    404,
  );
  const mounted = await start(s.env);
  assert.equal(
    (await fetch(mounted + '/api/' + path + '/images/' + first)).status,
    200,
  );
  await third.api(path, 404, { ...offer, image1: photo }, 'PATCH');
  await third.api(path, 404, null, 'DELETE');
  await third.api(path + '/visibility', 404, { hidden: true }, 'PATCH');
  await owner.api(path, 200, { ...offer, name: 'Geändert' }, 'PATCH');
  assert.deepEqual((await owner.api(path)).beer.images, [first, second]);
  const edited = await owner.api(
    path,
    200,
    { ...offer, image1: null, image2: photo },
    'PATCH',
  );
  assert.equal(edited.images[0], null);
  const ref = edited.images[1];
  assert.deepEqual(await readdir(uploads), [ref]);
  const q = await reviewer.api('requests', 201, { beerId: item.id });
  const q2 = await third.api('requests', 201, { beerId: item.id });
  await third.api('requests/' + q.id, 404, { message: 'fremd' }, 'DELETE');
  await owner.api('requests/' + q.id, 200, { status: 'accepted' }, 'PATCH');
  await owner.api('requests/' + q.id, 409, {}, 'DELETE');
  const scores = {
    appearance: 4,
    aroma: 7,
    flavor: 15,
    mouthfeel: 4,
    overall: 8,
  };
  const r = await reviewer.api('reviews', 201, { requestId: q.id, ...scores });
  assert.equal((await reviewer.api('bootstrap')).reviews[0].total, 38);
  assert.equal((await reviewer.api('bootstrap')).myEmail, 'a@example.org');
  assert.equal((await guest.api('bootstrap')).myEmail, null);
  assert.ok(
    !JSON.stringify(await reviewer.api('bootstrap')).includes(
      'owner@example.org',
    ),
  );
  await reviewer.api(
    'reviews/' + r.id,
    200,
    { ...scores, flavor: 16 },
    'PATCH',
  );
  assert.equal((await owner.api(path)).reviews[0].total, 39);
  assert.deepEqual((await third.api(path)).reviews, []);
  await reviewer.sea();
  assert.equal((await reviewer.api('dashboard')).given.length, 1);
  await owner.api(path + '/visibility', 200, { hidden: true }, 'PATCH');
  const own = await owner.api('bootstrap');
  assert.ok(own.beers.find((b) => b.id === item.id).hidden);
  assert.ok(!own.marketIds.includes(item.id));
  assert.equal((await owner.api(path)).reviews.length, 1);
  assert.equal(
    (await owner.get(base + '/api/' + path + '/images/' + ref)).status,
    200,
  );
  for (const client of [guest, reviewer, third]) {
    await client.api(path, 404);
    assert.ok(
      !(await client.api('bootstrap')).beers.some((b) => b.id === item.id),
    );
    assert.equal(
      (await client.get(base + '/api/' + path + '/images/' + ref)).status,
      404,
    );
  }
  assert.equal((await reviewer.api('dashboard')).given.length, 0);
  await reviewer.api('reviews/' + r.id, 404, scores, 'PATCH');
  await reviewer.api('reviews/' + r.id, 404, null, 'DELETE');
  await owner.api(path + '/visibility', 200, { hidden: false }, 'PATCH');
  assert.equal((await reviewer.api('bootstrap')).reviews[0].id, r.id);
  assert.equal(
    (
      await owner.api(
        'requests/' + q2.id,
        200,
        { message: 'Eigene Nachricht' },
        'DELETE',
      )
    ).notified,
    true,
  );
  assert.ok(
    s.deliveries.some(
      (d) =>
        d.address === 'third@example.org' && d.raw.includes('Eigene Nachricht'),
    ),
  );
  const again = await third.api('requests', 201, { beerId: item.id });
  assert.equal(
    (await owner.api('requests/' + again.id, 200, {}, 'DELETE')).notified,
    true,
  );
  assert.ok(
    s.deliveries.some(
      (d) =>
        d.address === 'third@example.org' &&
        d.raw
          .replace(/=\r?\n/g, '')
          .replace(/=C3=BC/gi, 'ü')
          .includes(
            'Es tut uns leid, aber das Bier steht nicht mehr zur Verfügung.',
          ),
    ),
  );
  await third.api('requests', 201, { beerId: item.id });
  await owner.api(path, 200, null, 'DELETE');
  assert.equal(await db.collection('beers').countDocuments({ id: item.id }), 0);
  for (const collection of ['reviews', 'requests'])
    assert.equal(
      await db.collection(collection).countDocuments({ beerId: item.id }),
      0,
    );
  assert.deepEqual(await readdir(uploads), []);
  assert.equal(await db.collection('users').countDocuments({ id: ownerId }), 1);
});
