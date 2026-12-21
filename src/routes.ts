import { createBeer, createInquiry, createReview } from './submissions';
import { IncomingMessage, ServerResponse } from 'node:http';
import { send, parseBody, HttpError } from './http';
import { actor, auth, notify } from './auth';
import { base } from './config';
import { beers, requests, reviews } from './database';
import { catalog } from './catalog';
import { withBeerLock, deleteBeer } from './beer-lifecycle';
import { readImage } from './uploads';
export async function route(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
) {
  if (req.method !== 'GET') {
    if (req.headers['x-pmb'] !== '1') {
      console.warn('request_rejected: missing_app_header');
      throw new HttpError(
        403,
        'Bitte lade die Seite neu und wiederhole die Anfrage.',
      );
    }
    if (req.headers.origin && req.headers.origin !== base.origin) {
      console.warn('request_rejected: public_origin_mismatch');
      throw new HttpError(
        403,
        'Diese Webadresse passt nicht zur Konfiguration der App. Bitte öffne die offizielle Adresse.',
      );
    }
  }
  const who = await actor(req);
  if (url.pathname.startsWith('/api/auth/')) return auth(req, res, url, who);
  const { bootstrap, card, detail, dashboard } = catalog(who);
  if (req.method !== 'GET' && !who.id)
    throw new HttpError(401, 'Bitte anmelden.');
  if (req.method === 'GET' && url.pathname === '/api/dashboard') {
    if (!who.sea) throw new HttpError(403, 'SeaSpider-Anmeldung erforderlich.');
    return send(res, 200, await dashboard());
  }
  const reviewMatch = url.pathname.match(/^\/api\/reviews\/([^/]+)$/);
  if (reviewMatch && req.method === 'PATCH')
    return createReview(req, res, who, reviewMatch[1]);
  if (reviewMatch && req.method === 'DELETE') {
    const review = await reviews.findOne({
      id: reviewMatch[1],
      reviewerId: who.id,
    });
    if (!review) throw new HttpError(404, 'Eigene Bewertung nicht gefunden.');
    return withBeerLock(review.beerId, async () => {
      if (
        !(await beers.findOne({
          id: review.beerId,
          hidden: { $ne: true },
          deleting: { $ne: true },
        })) ||
        !(await reviews.deleteOne({ id: review.id, reviewerId: who.id }))
          .deletedCount
      )
        throw new HttpError(404, 'Eigene Bewertung nicht gefunden.');
      return send(res, 200, { ok: true });
    });
  }
  if (req.method === 'GET' && url.pathname === '/api/bootstrap') {
    const page = Number(url.searchParams.get('page') ?? 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 1000000)
      throw new HttpError(400, 'Ungültige Seite.');
    return send(res, 200, await bootstrap(page));
  }
  if (req.method === 'POST' && url.pathname === '/api/beers') {
    return createBeer(req, res, who);
  }
  const beerMatch = url.pathname.match(/^\/api\/beers\/([^/]+)$/);
  if (req.method === 'PATCH' && beerMatch)
    return withBeerLock(beerMatch[1], () =>
      createBeer(req, res, who, beerMatch[1]),
    );
  if (req.method === 'DELETE' && beerMatch) {
    await withBeerLock(beerMatch[1], () => deleteBeer(beerMatch[1], who.id));
    return send(res, 200, { ok: true });
  }
  const imageMatch = url.pathname.match(
    /^\/api\/beers\/([^/]+)\/images\/([^/]+)$/,
  );
  if (req.method === 'GET' && imageMatch) {
    const beer = await beers.findOne({
      id: imageMatch[1],
      deleting: { $ne: true },
      $or: [{ hidden: { $ne: true } }, { ownerId: who.id }],
    });
    if (!beer?.images?.includes(imageMatch[2]))
      throw new HttpError(404, 'Bild nicht gefunden.');
    const data = await readImage(imageMatch[2]);
    res.writeHead(200, {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'private, no-store',
      'Content-Length': data.length,
    });
    return res.end(data);
  }
  const visibilityMatch = url.pathname.match(
    /^\/api\/beers\/([^/]+)\/visibility$/,
  );
  if (req.method === 'PATCH' && visibilityMatch) {
    const body = await parseBody(req);
    if (typeof body.hidden !== 'boolean')
      throw new HttpError(400, 'Sichtbarkeit muss true oder false sein.');
    return withBeerLock(visibilityMatch[1], async () => {
      const result = await beers.updateOne(
        { id: visibilityMatch[1], ownerId: who.id, deleting: { $ne: true } },
        { $set: { hidden: body.hidden as boolean } },
      );
      if (!result.matchedCount)
        throw new HttpError(404, 'Eigenes Bier nicht gefunden.');
      return send(res, 200, await card(visibilityMatch[1]));
    });
  }
  if (req.method === 'GET' && beerMatch) {
    const result = await detail(beerMatch[1]);
    if (!result) throw new HttpError(404, 'Bier nicht gefunden.');
    return send(res, 200, result);
  }
  const availabilityMatch = url.pathname.match(
    /^\/api\/beers\/([^/]+)\/availability$/,
  );
  if (req.method === 'PATCH' && availabilityMatch) {
    const body = await parseBody(req);
    if (typeof body.available !== 'boolean')
      throw new HttpError(400, 'Verfügbarkeit muss true oder false sein.');
    const result = await beers.updateOne(
      { id: availabilityMatch[1], ownerId: who.id, deleting: { $ne: true } },
      { $set: { available: Boolean(body.available) } },
    );
    if (!result.matchedCount)
      return send(res, 404, { error: 'Bier nicht gefunden.' });

    return send(res, 200, await card(availabilityMatch[1]));
  }
  if (req.method === 'POST' && url.pathname === '/api/requests') {
    return createInquiry(req, res, who);
  }

  const requestMatch = url.pathname.match(/^\/api\/requests\/([^/]+)$/);
  if (requestMatch && ['PATCH', 'DELETE'].includes(req.method || '')) {
    const body = await parseBody(req);
    const incoming = await requests.findOne({ id: requestMatch[1] });
    if (!incoming) throw new HttpError(404, 'Anfrage nicht gefunden.');
    return withBeerLock(incoming.beerId, async () => {
      const beer = await beers.findOne({
        id: incoming.beerId,
        ownerId: who.id,
        deleting: { $ne: true },
      });
      if (!beer) throw new HttpError(404, 'Anfrage nicht gefunden.');
      if (req.method === 'DELETE') {
        if (
          body.message != null &&
          (typeof body.message !== 'string' || body.message.length > 2000)
        )
          throw new HttpError(
            400,
            'Die Nachricht darf höchstens 2000 Zeichen enthalten.',
          );
        const message =
          String(body.message || '').trim() ||
          'Es tut uns leid, aber das Bier steht nicht mehr zur Verfügung.';
        const result = await requests.deleteOne({
          id: incoming.id,
          status: 'pending',
        });
        if (!result.deletedCount)
          throw new HttpError(
            409,
            'Nur unbeantwortete Anfragen können gelöscht werden.',
          );
        const notified = await notify(incoming.requesterId, message);
        return send(res, 200, { ok: true, notified });
      }
      if (!['accepted', 'declined'].includes(body.status || ''))
        throw new HttpError(400, 'Ungültiger Status.');
      if (beer.hidden && body.status === 'accepted')
        throw new HttpError(409, 'Das Bier ist verborgen.');
      const result = await requests.updateOne(
        { id: incoming.id, status: 'pending' },
        { $set: { status: body.status!, active: body.status === 'accepted' } },
      );
      if (!result.matchedCount)
        throw new HttpError(
          409,
          'Anfrage fehlt oder wurde bereits entschieden.',
        );
      const request = await requests.findOne(
        { id: incoming.id },
        { projection: { _id: 0 } },
      );
      void notify(
        incoming.requesterId,
        body.status === 'accepted'
          ? 'Deine Anfrage wurde angenommen.'
          : 'Deine Anfrage wurde abgelehnt.',
      );
      return send(res, 200, request);
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/reviews') {
    return createReview(req, res, who);
  }
  throw new HttpError(404, 'Nicht gefunden.');
}
