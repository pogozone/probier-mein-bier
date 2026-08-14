const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { connectDatabase, closeDatabase, collection, snapshot, config } = require('./database');

const PORT = Number(process.env.PORT || 3411);
const CURRENT_USER_ID = process.env.CURRENT_USER_ID || 'u1';
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        reject(new Error('Body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function id(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function userById(data, userId) {
  return data.users.find(user => user.id === userId) || null;
}

function beerView(data, beer) {
  const reviews = data.reviews.filter(review => review.beerId === beer.id);
  const owner = userById(data, beer.ownerId);
  const viewerHasReviewed = reviews.some(review => review.reviewerId === CURRENT_USER_ID);
  const canSeeRatings = beer.ownerId === CURRENT_USER_ID || viewerHasReviewed;
  const averageScore = canSeeRatings && reviews.length
    ? Math.round((reviews.reduce((sum, review) => sum + review.total, 0) / reviews.length) * 10) / 10
    : null;

  return {
    ...beer,
    owner,
    reviewCount: canSeeRatings ? reviews.length : null,
    averageScore,
    ratingsHidden: !canSeeRatings && reviews.length > 0
  };
}

function reviewView(data, review) {
  return { ...review, reviewer: userById(data, review.reviewerId) };
}

function reviewsVisibleToCurrentUser(data) {
  const ownBeerIds = new Set(data.beers.filter(beer => beer.ownerId === CURRENT_USER_ID).map(beer => beer.id));
  return data.reviews.filter(review => review.reviewerId === CURRENT_USER_ID || ownBeerIds.has(review.beerId));
}

function serveStatic(req, res) {
  const pathname = new URL(req.url, `http://${req.headers.host}`).pathname;
  let file = pathname === '/' ? '/index.html' : pathname;
  file = path.normalize(file).replace(/^([.][.][/\\])+/, '');
  const full = path.join(PUBLIC_DIR, file);

  if (!full.startsWith(PUBLIC_DIR) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) return false;

  const ext = path.extname(full).toLowerCase();
  const types = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg'
  };

  send(res, 200, fs.readFileSync(full), types[ext] || 'application/octet-stream');
  return true;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (req.method === 'GET' && url.pathname === './api/bootstrap') {
      const data = await snapshot();
      return send(res, 200, {
        currentUserId: CURRENT_USER_ID,
        users: data.users,
        beers: data.beers.map(beer => beerView(data, beer)),
        requests: data.requests,
        reviews: reviewsVisibleToCurrentUser(data).map(review => reviewView(data, review))
      });
    }

    if (req.method === 'POST' && url.pathname === './api/beers') {
      const body = await parseBody(req);
      const required = ['ownerId', 'name', 'style', 'postalCode', 'city'];
      if (required.some(key => !String(body[key] || '').trim())) {
        return send(res, 400, { error: 'Pflichtfelder fehlen.' });
      }

      const pickupAvailable = Boolean(body.pickupAvailable);
      const shippingAvailable = Boolean(body.shippingAvailable);
      if (!pickupAvailable && !shippingAvailable) {
        return send(res, 400, { error: 'Mindestens Abholung oder Versand muss möglich sein.' });
      }

      const shippingCost = shippingAvailable ? Number(body.shippingCost) : null;
      if (shippingAvailable && (!Number.isFinite(shippingCost) || shippingCost < 0)) {
        return send(res, 400, { error: 'Bitte gültige Versandkosten angeben.' });
      }

      const exchangeTypes = ['free', 'beer', 'agreement'];
      const exchangeType = exchangeTypes.includes(body.exchangeType) ? body.exchangeType : 'agreement';

      const beer = {
        id: id('beer'),
        ownerId: String(body.ownerId),
        name: String(body.name).trim(),
        style: String(body.style).trim(),
        brewDate: String(body.brewDate || ''),
        abv: String(body.abv || '').trim(),
        originalGravity: String(body.originalGravity || '').trim(),
        description: String(body.description || '').trim(),
        location: {
          postalCode: String(body.postalCode).trim(),
          city: String(body.city).trim()
        },
        bottles: Math.max(0, Number(body.bottles || 0)),
        pickupAvailable,
        shippingAvailable,
        shippingCost,
        exchangeType,
        exchangeWanted: String(body.exchangeWanted || '').trim(),
        available: Boolean(body.available),
        createdAt: new Date().toISOString()
      };

      await collection('beers').insertOne(beer);
      const data = await snapshot();
      return send(res, 201, beerView(data, beer));
    }

    const beerMatch = url.pathname.match(/^\/api\/beers\/([^/]+)$/);
    if (req.method === 'GET' && beerMatch) {
      const data = await snapshot();
      const beer = data.beers.find(item => item.id === beerMatch[1]);
      if (!beer) return send(res, 404, { error: 'Bier nicht gefunden.' });

      const hasReviewed = data.reviews.some(review => review.beerId === beer.id && review.reviewerId === CURRENT_USER_ID);
      const canSeeReviews = beer.ownerId === CURRENT_USER_ID || hasReviewed;
      const reviews = canSeeReviews
        ? data.reviews.filter(review => review.beerId === beer.id).map(review => reviewView(data, review))
        : [];

      return send(res, 200, {
        beer: beerView(data, beer),
        reviews,
        reviewsHidden: !canSeeReviews && data.reviews.some(review => review.beerId === beer.id)
      });
    }

    const availabilityMatch = url.pathname.match(/^\/api\/beers\/([^/]+)\/availability$/);
    if (req.method === 'PATCH' && availabilityMatch) {
      const body = await parseBody(req);
      const result = await collection('beers').updateOne(
        { id: availabilityMatch[1] },
        { $set: { available: Boolean(body.available) } }
      );
      if (!result.matchedCount) return send(res, 404, { error: 'Bier nicht gefunden.' });

      const data = await snapshot();
      const beer = data.beers.find(item => item.id === availabilityMatch[1]);
      return send(res, 200, beerView(data, beer));
    }

    if (req.method === 'POST' && url.pathname === './api/requests') {
      const body = await parseBody(req);
      const beer = await collection('beers').findOne({ id: body.beerId }, { projection: { _id: 0 } });
      if (!beer) return send(res, 404, { error: 'Bier nicht gefunden.' });
      if (!beer.available) return send(res, 409, { error: 'Dieses Bier ist derzeit nicht verfügbar.' });
      if (beer.ownerId === body.requesterId) return send(res, 400, { error: 'Das eigene Bier kannst du nicht anfragen.' });

      const handover = body.handover === 'shipping' ? 'shipping' : 'pickup';
      if (handover === 'shipping' && !beer.shippingAvailable) return send(res, 400, { error: 'Für dieses Bier ist kein Versand angeboten.' });
      if (handover === 'pickup' && !beer.pickupAvailable) return send(res, 400, { error: 'Für dieses Bier ist keine Abholung angeboten.' });

      const existing = await collection('requests').findOne({
        beerId: body.beerId,
        requesterId: body.requesterId,
        status: { $ne: 'declined' }
      });
      if (existing) return send(res, 409, { error: 'Du hast dieses Bier bereits angefragt.' });

      const request = {
        id: id('req'),
        beerId: String(body.beerId),
        requesterId: String(body.requesterId),
        handover,
        offer: String(body.offer || '').trim(),
        message: String(body.message || '').trim(),
        status: 'pending',
        createdAt: new Date().toISOString()
      };

      await collection('requests').insertOne(request);
      return send(res, 201, request);
    }

    const requestMatch = url.pathname.match(/^\/api\/requests\/([^/]+)$/);
    if (req.method === 'PATCH' && requestMatch) {
      const body = await parseBody(req);
      if (!['accepted', 'declined'].includes(body.status)) return send(res, 400, { error: 'Ungültiger Status.' });

      const result = await collection('requests').updateOne(
        { id: requestMatch[1] },
        { $set: { status: body.status } }
      );
      if (!result.matchedCount) return send(res, 404, { error: 'Anfrage nicht gefunden.' });

      const request = await collection('requests').findOne({ id: requestMatch[1] }, { projection: { _id: 0 } });
      return send(res, 200, request);
    }

    if (req.method === 'POST' && url.pathname === './api/reviews') {
      const body = await parseBody(req);
      const request = await collection('requests').findOne({ id: body.requestId }, { projection: { _id: 0 } });
      if (!request || request.status !== 'accepted') {
        return send(res, 400, { error: 'Für dieses Bier gibt es keine angenommene Anfrage.' });
      }
      if (request.requesterId !== body.reviewerId) {
        return send(res, 403, { error: 'Nur der anfragende Brauer darf dieses Bier bewerten.' });
      }
      if (await collection('reviews').findOne({ requestId: request.id })) {
        return send(res, 409, { error: 'Diese Anfrage wurde bereits bewertet.' });
      }

      const limits = { appearance: 5, aroma: 10, flavor: 20, mouthfeel: 5, overall: 10 };
      const scores = {};
      for (const [key, max] of Object.entries(limits)) {
        const value = Number(body[key]);
        if (!Number.isFinite(value) || value < 0 || value > max) {
          return send(res, 400, { error: `Ungültiger Wert für ${key}.` });
        }
        scores[key] = value;
      }

      const review = {
        id: id('review'),
        requestId: request.id,
        beerId: request.beerId,
        reviewerId: String(body.reviewerId),
        ...scores,
        total: Object.values(scores).reduce((sum, value) => sum + value, 0),
        notes: {
          appearance: String(body.notes?.appearance || '').trim(),
          aroma: String(body.notes?.aroma || '').trim(),
          flavor: String(body.notes?.flavor || '').trim(),
          mouthfeel: String(body.notes?.mouthfeel || '').trim(),
          overall: String(body.notes?.overall || '').trim(),
          nextBatch: String(body.notes?.nextBatch || '').trim()
        },
        createdAt: new Date().toISOString()
      };

      await collection('reviews').insertOne(review);
      const data = await snapshot();
      return send(res, 201, reviewView(data, review));
    }

    if (url.pathname.startsWith('./api/')) return send(res, 404, { error: 'Nicht gefunden.' });
    if (req.method === 'GET' && serveStatic(req, res)) return;
    return send(res, 404, 'Nicht gefunden', 'text/plain; charset=utf-8');
  } catch (error) {
    console.error(error);
    return send(res, 500, { error: error.message || 'Interner Fehler.' });
  }
});

server.on('error', error => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} ist bereits belegt. Beispiel: PORT=${PORT + 1} npm start`);
    process.exit(1);
  }
  throw error;
});

async function start() {
  try {
    await connectDatabase();
    server.listen(PORT, () => {
      console.log(`Probier mein Bier läuft auf http://localhost:${PORT}`);
      console.log(`MongoDB: ${config.MONGODB_DB} via ${config.MONGODB_URI}`);
    });
  } catch (error) {
    console.error('MongoDB-Verbindung fehlgeschlagen.');
    console.error(error.message);
    console.error(`Erwartet: ${config.MONGODB_URI}`);
    process.exit(1);
  }
}

async function shutdown() {
  server.close(async () => {
    await closeDatabase();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

start();
