import { createBeer, createInquiry, createReview } from './submissions';
import { IncomingMessage, ServerResponse } from 'node:http';
import { send, parseBody, HttpError } from './http';
import { beers, requests } from './database';
import { bootstrap, card, detail, clean } from './catalog';
export async function route(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
) {
  if (req.method === 'GET' && url.pathname === '/api/bootstrap') {
    const page = Number(url.searchParams.get('page') ?? 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 1000000)
      throw new HttpError(400, 'Ungültige Seite.');
    return send(res, 200, await bootstrap(page));
  }
  if (req.method === 'POST' && url.pathname === '/api/beers') {
    return createBeer(req, res);
  }
  const beerMatch = url.pathname.match(/^\/api\/beers\/([^/]+)$/);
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
      { id: availabilityMatch[1] },
      { $set: { available: Boolean(body.available) } },
    );
    if (!result.matchedCount)
      return send(res, 404, { error: 'Bier nicht gefunden.' });

    return send(res, 200, await card(availabilityMatch[1]));
  }
  if (req.method === 'POST' && url.pathname === '/api/requests') {
    return createInquiry(req, res);
  }

  const requestMatch = url.pathname.match(/^\/api\/requests\/([^/]+)$/);
  if (req.method === 'PATCH' && requestMatch) {
    const body = await parseBody(req);
    if (!['accepted', 'declined'].includes(body.status ?? ''))
      return send(res, 400, { error: 'Ungültiger Status.' });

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
    return send(res, 200, request);
  }

  if (req.method === 'POST' && url.pathname === '/api/reviews') {
    return createReview(req, res);
  }
  throw new HttpError(404, 'Nicht gefunden.');
}
