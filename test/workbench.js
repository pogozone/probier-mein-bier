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
    bottles: 5,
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
  await third.api('requests/' + q.id, 405, { message: 'fremd' }, 'DELETE');
  await owner.api('requests/' + q.id, 200, { status: 'handed_over' }, 'PATCH');
  await owner.api('requests/' + q.id, 405, {}, 'DELETE');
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
        { status: 'declined', message: 'Eigene Nachricht' },
        'PATCH',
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
  assert.equal(
    (await db.collection('requests').findOne({ id: q2.id })).status,
    'declined',
  );
  const again = await third.api('requests', 201, { beerId: item.id });
  assert.equal(
    (
      await owner.api(
        'requests/' + again.id,
        200,
        { status: 'declined' },
        'PATCH',
      )
    ).notified,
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
  assert.equal(
    await db.collection('reviews').countDocuments({ beerId: item.id }),
    0,
  );
  assert.equal(
    await db.collection('requests').countDocuments({ beerId: item.id }),
    4,
  );
  const archived = (await owner.api('bootstrap')).requests.filter(
    (q) => q.beerId === item.id,
  );
  assert.equal(archived.length, 4);
  assert.ok(
    (await reviewer.api('bootstrap')).requests.find((x) => x.id === q.id)
      ?.archivedAt,
  );
  assert.ok(
    !(await third.api('bootstrap')).requests.some((x) => x.id === q.id),
  );
  assert.ok(
    !(await guest.api('bootstrap')).requests.some((x) => x.beerId === item.id),
  );
  assert.ok(
    archived.every((q) => q.archivedAt && q.beerName && q.ownerId === ownerId),
  );
  assert.equal(
    archived.find((x) => x.id === q.id && x.completed)?.reviewId,
    null,
  );
  assert.deepEqual(await readdir(uploads), []);
  assert.equal(await db.collection('users').countDocuments({ id: ownerId }), 1);
});

test('Anfrage-Lebenszyklus: Versand, Übergabe, Ablehnung, Datum, Abschluss und Berechtigungen', async (t) => {
  const s = await services(t);
  const { start, db } = await fixture(t);
  const base = await start(s.env);
  const owner = browser(base, s),
    requester = browser(base, s),
    stranger = browser(base, s);
  await owner.login('owner@example.org');
  await requester.login('a@example.org');
  await stranger.login('stranger@example.org');
  const offer = {
    name: 'Lebenszyklus',
    style: 'Pils',
    postalCode: '80803',
    city: 'München',
    available: true,
    pickupAvailable: true,
    bottles: 5,
    shippingAvailable: true,
    shippingCost: 0,
  };
  const item = await owner.api('beers', 201, offer);
  await requester.api('requests', 400, {
    beerId: item.id,
    handover: 'shipping',
  });
  const q = await requester.api('requests', 201, {
    beerId: item.id,
    handover: 'shipping',
    shippingName: 'Privat Person',
    shippingStreet: 'Geheimstraße 12',
    shippingPostalCode: '12345',
    shippingCity: 'Teststadt',
    shippingCountry: 'Deutschland',
    message: 'Bitte per Post',
  });
  assert.equal(q.notified, true);
  assert.equal(q.shippingAddress.street, 'Geheimstraße 12');
  for (const client of [owner, requester]) {
    const own = (await client.api('bootstrap')).requests.find(
      (x) => x.id === q.id,
    );
    assert.equal(own.shippingAddress.street, 'Geheimstraße 12');
  }
  assert.ok(
    !JSON.stringify(await stranger.api('bootstrap')).includes('Geheimstraße'),
  );
  assert.ok(
    !JSON.stringify(await stranger.api('beers/' + item.id)).includes(
      'Geheimstraße',
    ),
  );
  assert.ok(!s.deliveries.some((d) => d.raw.includes('Geheimstra')));

  assert.ok(
    s.deliveries.some(
      (d) =>
        d.address === 'owner@example.org' && d.raw.includes('Bitte per Post'),
    ),
  );
  const path = 'requests/' + q.id;
  const scores = {
    appearance: 4,
    aroma: 7,
    flavor: 15,
    mouthfeel: 4,
    overall: 8,
    requestId: q.id,
  };
  await requester.api('reviews', 400, scores);
  await requester.api(path, 404, { status: 'shipped' }, 'PATCH');
  await stranger.api(path, 404, { status: 'declined' }, 'PATCH');
  await owner.api(path, 405, {}, 'DELETE');
  await owner.api(path, 400, { status: 'accepted' }, 'PATCH');
  await owner.api(path, 409, { status: 'handed_over' }, 'PATCH');
  const results = await Promise.allSettled([
    owner.api(path, 200, { status: 'shipped' }, 'PATCH'),
    owner.api(path, 200, { status: 'shipped' }, 'PATCH'),
  ]);
  const success = results.filter((x) => x.status === 'fulfilled');
  assert.equal(success.length, 1);
  assert.equal((await owner.api('beers/' + item.id)).beer.bottles, 4);
  await owner.api(
    'beers/' + item.id,
    409,
    { ...offer, stockVersion: 0 },
    'PATCH',
  );
  assert.equal((await owner.api('beers/' + item.id)).beer.bottles, 4);
  assert.equal(success[0].value.notified, true);
  assert.ok(Number.isFinite(Date.parse(success[0].value.fulfilledAt)));
  assert.equal(
    (await db.collection('requests').findOne({ id: q.id })).fulfilledAt,
    success[0].value.fulfilledAt,
  );
  assert.equal(
    s.deliveries.filter(
      (d) => d.address === 'a@example.org' && d.raw.includes('verschickt'),
    ).length,
    1,
  );
  await owner.api(path, 409, { status: 'declined' }, 'PATCH');
  let incoming = (await owner.api('bootstrap')).requests.find(
    (x) => x.id === q.id,
  );
  assert.equal(incoming.completed, false);
  assert.equal(incoming.status, 'shipped');
  const r = await requester.api('reviews', 201, scores);
  const completedRow = await db.collection('requests').findOne({ id: q.id });
  assert.equal(completedRow.shippingAddress, undefined);
  assert.equal(completedRow.message, undefined);
  assert.ok(completedRow.contactPurgedAt);
  for (const client of [owner, requester]) {
    const current = (await client.api('bootstrap')).requests.find(
      (x) => x.id === q.id,
    );
    assert.equal(current.completed, true);
    assert.equal(current.reviewId, r.id);
    assert.equal(current.fulfilledAt, success[0].value.fulfilledAt);
  }
  assert.ok(
    !(await stranger.api('bootstrap')).requests.some((x) => x.id === q.id),
  );
  await owner.api(path, 409, { status: 'undo' }, 'PATCH');
  await requester.api('reviews/' + r.id, 200, null, 'DELETE');
  assert.equal(
    (await owner.api('bootstrap')).requests.find((x) => x.id === q.id)
      .completed,
    false,
  );
  await owner.api(path, 200, { status: 'undo' }, 'PATCH');
  assert.equal((await owner.api('beers/' + item.id)).beer.bottles, 5);
  await owner.api(path, 409, { status: 'undo' }, 'PATCH');
  await requester.api(path, 200, { status: 'cancelled' }, 'PATCH');
  assert.equal(
    (await owner.api('bootstrap')).requests.find((x) => x.id === q.id).status,
    'cancelled',
  );
  await requester.api('requests', 201, { beerId: item.id, handover: 'pickup' });
  const p = await stranger.api('requests', 201, {
    beerId: item.id,
    handover: 'pickup',
    pickupNote: 'Samstags bitte',
  });
  assert.equal(p.pickupNote, 'Samstags bitte');
  await stranger.api(
    'requests/' + p.id,
    404,
    { status: 'pickup_reply', message: 'fremd' },
    'PATCH',
  );
  await owner.api(
    'requests/' + p.id,
    200,
    { status: 'pickup_reply', message: 'Samstag 18 Uhr, private Adresse' },
    'PATCH',
  );
  assert.equal(
    (await stranger.api('bootstrap')).requests.find((x) => x.id === p.id)
      .pickupReply,
    'Samstag 18 Uhr, private Adresse',
  );
  assert.ok(
    !JSON.stringify(await requester.api('bootstrap')).includes(
      'private Adresse',
    ),
  );
  const handed = await owner.api(
    'requests/' + p.id,
    200,
    { status: 'handed_over' },
    'PATCH',
  );
  assert.equal(handed.notified, true);
  assert.ok(handed.fulfilledAt);
  assert.ok(
    s.deliveries.some(
      (d) =>
        d.address === 'stranger@example.org' &&
        d.raw.replace(/=C3=BC/gi, 'ü').includes('übergeben'),
    ),
  );
});

test('Bestand bei letzter Flasche, Wiederanlauf und einmalige Erinnerung nach 14 Tagen', async (t) => {
  const s = await services(t);
  const { start, db } = await fixture(t);
  const base = await start(s.env);
  const owner = browser(base, s),
    a = browser(base, s),
    b = browser(base, s);
  await owner.login('owner@example.org');
  await a.login('a@example.org');
  await b.login('b@example.org');
  const item = await owner.api('beers', 201, {
    name: 'Letzte Flasche',
    style: 'Pils',
    postalCode: '12345',
    city: 'Test',
    available: true,
    pickupAvailable: true,
    bottles: 1,
  });
  const qa = await a.api('requests', 201, { beerId: item.id });
  const qb = await b.api('requests', 201, { beerId: item.id });
  await owner.api('requests/' + qa.id, 200, { status: 'handed_over' }, 'PATCH');
  await owner.api('requests/' + qb.id, 409, { status: 'handed_over' }, 'PATCH');
  assert.equal((await owner.api('beers/' + item.id)).beer.bottles, 0);
  await owner.api('requests/' + qa.id, 200, { status: 'undo' }, 'PATCH');
  assert.equal((await owner.api('beers/' + item.id)).beer.bottles, 1);
  // Simulate process termination after applying stock but before committing request.
  const at = new Date(Date.now() - 15 * 86400000).toISOString();
  const op = {
    id: 'recovery-test',
    delta: -1,
    status: 'handed_over',
    at,
    previousStatus: 'pending',
  };
  await db
    .collection('requests')
    .updateOne({ id: qb.id }, { $set: { stockOperation: op } });
  await db
    .collection('beers')
    .updateOne(
      { id: item.id },
      { $inc: { bottles: -1 }, $addToSet: { stockOps: op.id } },
    );
  await start({ ...s.env, TEST_REMINDERS: '1' });
  const recovered = await db.collection('requests').findOne({ id: qb.id });
  assert.equal(recovered.status, 'handed_over');
  assert.equal(recovered.stockOperation, undefined);
  assert.equal(
    (await db.collection('beers').findOne({ id: item.id })).bottles,
    0,
  );
  for (let i = 0; i < 60; i++) {
    if ((await db.collection('requests').findOne({ id: qb.id })).reminderSentAt)
      break;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.ok(
    (await db.collection('requests').findOne({ id: qb.id })).reminderSentAt,
  );
  await new Promise((r) => setTimeout(r, 350));
  assert.equal(
    s.deliveries.filter(
      (d) => d.address === 'b@example.org' && d.raw.includes('schon probiert'),
    ).length,
    1,
  );
});
