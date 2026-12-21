import { Actor, notify } from './auth';
import { IncomingMessage, ServerResponse } from 'node:http';
import crypto from 'node:crypto';
import { send, parseBody, HttpError } from './http';
import { beers, requests, reviews, users } from './database';
import { catalog, clean } from './catalog';
import { limits, Scores } from './sensory';
function id(prefix: string) {
  return prefix + '_' + crypto.randomBytes(6).toString('hex');
}
export async function createBeer(
  req: IncomingMessage,
  res: ServerResponse,
  actor: Actor,
  edit?: string,
) {
  const body = await parseBody(req);
  body.ownerId = actor.id;
  const required = ['ownerId', 'name', 'style', 'postalCode', 'city'];
  if (required.some((key) => !String(body[key] || '').trim())) {
    return send(res, 400, { error: 'Pflichtfelder fehlen.' });
  }

  const pickupAvailable = Boolean(body.pickupAvailable);
  const shippingAvailable = Boolean(body.shippingAvailable);
  if (!pickupAvailable && !shippingAvailable) {
    return send(res, 400, {
      error: 'Mindestens Abholung oder Versand muss möglich sein.',
    });
  }

  const shippingCost = shippingAvailable ? Number(body.shippingCost) : null;
  if (
    shippingAvailable &&
    (!Number.isFinite(shippingCost) ||
      shippingCost === null ||
      shippingCost < 0)
  ) {
    return send(res, 400, { error: 'Bitte gültige Versandkosten angeben.' });
  }

  if (
    shippingAvailable &&
    (body.shippingCost == null || String(body.shippingCost).trim() === '')
  )
    throw new HttpError(400, 'Versandkosten fehlen.');
  const exchangeTypes = ['free', 'beer', 'agreement'];
  const exchangeType = exchangeTypes.includes(body.exchangeType ?? '')
    ? body.exchangeType
    : 'agreement';

  if (
    !Number.isSafeInteger(Number(body.bottles || 0)) ||
    Number(body.bottles) < 0
  )
    throw new HttpError(400, 'Ungültige Flaschenzahl.');
  const beer = {
    id: id('beer'),
    ownerId: String(body.ownerId),
    name: String(body.name).trim(),
    style: String(body.style).trim(),
    recipeKey: String(body.recipeKey || '')
      .trim()
      .toLowerCase(),
    styleTarget: String(body.styleTarget || '').trim(),
    brewDate: String(body.brewDate || ''),
    abv: String(body.abv || '').trim(),
    originalGravity: String(body.originalGravity || '').trim(),
    description: String(body.description || '').trim(),
    location: {
      postalCode: String(body.postalCode).trim(),
      city: String(body.city).trim(),
    },
    bottles: Math.max(0, Number(body.bottles || 0)),
    pickupAvailable,
    shippingAvailable,
    shippingCost,
    exchangeType,
    exchangeWanted: String(body.exchangeWanted || '').trim(),
    available: Boolean(body.available),
    createdAt: new Date().toISOString(),
  };

  if (edit) {
    const { id: unused, createdAt, ...fields } = beer;
    if (
      !(
        await beers.updateOne({ id: edit, ownerId: actor.id }, { $set: fields })
      ).matchedCount
    )
      throw new HttpError(404, 'Eigenes Bier nicht gefunden.');
    return send(res, 200, await catalog(actor).card(edit));
  }
  await beers.insertOne(beer);
  return send(res, 201, await catalog(actor).card(beer.id));
}

export async function createInquiry(
  req: IncomingMessage,
  res: ServerResponse,
  actor: Actor,
) {
  const body = await parseBody(req);
  body.requesterId = actor.id;
  const beer = await beers.findOne(
    { id: body.beerId ?? '' },
    { projection: { _id: 0 } },
  );
  if (!beer) return send(res, 404, { error: 'Bier nicht gefunden.' });
  if (!beer.available)
    return send(res, 409, {
      error: 'Dieses Bier ist derzeit nicht verfügbar.',
    });
  if (beer.ownerId === body.requesterId)
    return send(res, 400, {
      error: 'Das eigene Bier kannst du nicht anfragen.',
    });

  const handover = body.handover === 'shipping' ? 'shipping' : 'pickup';
  if (handover === 'shipping' && !beer.shippingAvailable)
    return send(res, 400, {
      error: 'Für dieses Bier ist kein Versand angeboten.',
    });
  if (handover === 'pickup' && !beer.pickupAvailable)
    return send(res, 400, {
      error: 'Für dieses Bier ist keine Abholung angeboten.',
    });

  if (!body.requesterId?.trim())
    throw new HttpError(400, 'Anfragender Brauer fehlt.');
  const existing = await requests.findOne({
    beerId: body.beerId,
    requesterId: body.requesterId,
    status: { $ne: 'declined' },
  });
  if (existing)
    return send(res, 409, {
      error: 'Du hast dieses Bier bereits angefragt.',
    });

  const request = {
    id: id('req'),
    beerId: String(body.beerId),
    requesterId: String(body.requesterId),
    handover,
    offer: String(body.offer || '').trim(),
    message: String(body.message || '').trim(),
    status: 'pending',
    active: true,
    createdAt: new Date().toISOString(),
  };

  await requests.insertOne({ ...request });
  void notify(beer.ownerId, 'Du hast eine neue Bieranfrage erhalten.');
  return send(res, 201, request);
}

export async function createReview(
  req: IncomingMessage,
  res: ServerResponse,
  actor: Actor,
  edit?: string,
) {
  const body = await parseBody(req);
  body.reviewerId = actor.id;
  if (edit) {
    const previous = await reviews.findOne({ id: edit, reviewerId: actor.id });
    if (!previous) throw new HttpError(404, 'Eigene Bewertung nicht gefunden.');
    body.requestId = previous.requestId;
  }
  const request = await requests.findOne(
    { id: body.requestId ?? '' },
    { projection: { _id: 0 } },
  );
  if (!request || request.status !== 'accepted') {
    return send(res, 400, {
      error: 'Für dieses Bier gibt es keine angenommene Anfrage.',
    });
  }
  if (request.requesterId !== body.reviewerId) {
    return send(res, 403, {
      error: 'Nur der anfragende Brauer darf dieses Bier bewerten.',
    });
  }
  if (!edit && (await reviews.findOne({ requestId: request.id }))) {
    return send(res, 409, { error: 'Diese Anfrage wurde bereits bewertet.' });
  }

  const scores = {} as Scores;
  for (const key of Object.keys(limits) as (keyof Scores)[]) {
    const raw = body[key];
    const value = Number(raw);
    if (
      (typeof raw !== 'number' && (typeof raw !== 'string' || !raw.trim())) ||
      !Number.isInteger(value) ||
      value < 0 ||
      value > limits[key]
    )
      throw new HttpError(
        400,
        'Ungültige Punktzahl für ' + key + ' (0–' + limits[key] + ').',
      );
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
      descriptors: String(body.notes?.descriptors || '').trim(),
      faults: String(body.notes?.faults || '').trim(),
      appearance: String(body.notes?.appearance || '').trim(),
      aroma: String(body.notes?.aroma || '').trim(),
      flavor: String(body.notes?.flavor || '').trim(),
      mouthfeel: String(body.notes?.mouthfeel || '').trim(),
      overall: String(body.notes?.overall || '').trim(),
      nextBatch: String(body.notes?.nextBatch || '').trim(),
    },
    createdAt: new Date().toISOString(),
  };

  if (edit) {
    const { total, notes } = review;
    if (
      !(
        await reviews.updateOne(
          { id: edit, reviewerId: actor.id },
          { $set: { total, notes, ...scores } },
        )
      ).matchedCount
    )
      throw new HttpError(404, 'Bewertung fehlt.');
    return send(res, 200, { ok: true });
  }
  await reviews.insertOne({ ...review });
  const beer = await beers.findOne({ id: request.beerId });
  if (beer)
    void notify(beer.ownerId, 'Für dein Bier wurde eine Bewertung abgegeben.');

  return send(res, 201, {
    ...review,
    reviewer: await users.findOne(
      { id: actor.id },
      { projection: { id: 1, name: 1, _id: 0 } },
    ),
  });
}
