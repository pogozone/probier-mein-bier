import { createBeer, createInquiry, createReview } from './submissions';
import { IncomingMessage, ServerResponse } from 'node:http';
import { send, parseBody, HttpError } from './http';
import { actor, auth, notify } from './auth';
import { base } from './config';
import { beers, requests, reviews } from './database';
import { catalog } from './catalog';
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
    if (
      !(await reviews.deleteOne({ id: reviewMatch[1], reviewerId: who.id }))
        .deletedCount
    )
      throw new HttpError(404, 'Eigene Bewertung nicht gefunden.');
    return send(res, 200, { ok: true });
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
    return createBeer(req, res, who, beerMatch[1]);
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
      { id: availabilityMatch[1], ownerId: who.id },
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
  if (req.method === 'PATCH' && requestMatch) {
    const body = await parseBody(req);
    if (!['accepted', 'declined'].includes(body.status ?? ''))
      return send(res, 400, { error: 'Ungültiger Status.' });

    const incoming = await requests.findOne({ id: requestMatch[1] });
    if (
      !incoming ||
      !(await beers.findOne({ id: incoming.beerId, ownerId: who.id }))
    )
      throw new HttpError(404, 'Anfrage nicht gefunden.');
    const result = await requests.updateOne(
      { id: requestMatch[1], status: 'pending' },
      { $set: { status: body.status, active: body.status === 'accepted' } },
    );
    if (!result.matchedCount)
      throw new HttpError(409, 'Anfrage fehlt oder wurde bereits entschieden.');

    const request = await requests.findOne(
      { id: requestMatch[1] },
      { projection: { _id: 0 } },
    );
    void notify(
      incoming.requesterId,
      body.status === 'accepted'
        ? 'Deine Anfrage wurde angenommen.'
        : 'Deine Anfrage wurde abgelehnt.',
    );
    return send(res, 200, request);
  }

  if (req.method === 'POST' && url.pathname === '/api/reviews') {
    return createReview(req, res, who);
  }
  throw new HttpError(404, 'Nicht gefunden.');
}
