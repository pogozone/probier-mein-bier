import { Actor, notify } from './auth';
import { IncomingMessage, ServerResponse } from 'node:http';
import crypto from 'node:crypto';
import { send, parseBody, HttpError } from './http';
import { beers, requests, reviews, users } from './database';
import { catalog, clean } from './catalog';
import { limits, Scores } from './sensory';
import {
  maxBeerBody,
  normalizedImage,
  storeImage,
  removeImage,
} from './uploads';
import { withBeerLock } from './beer-lifecycle';
function id(prefix: string) {
  return prefix + '_' + crypto.randomBytes(6).toString('hex');
}
export async function createBeer(
  req: IncomingMessage,
  res: ServerResponse,
  actor: Actor,
  edit?: string,
) {
  const body = await parseBody(req, maxBeerBody);
  const fieldsOnly = Object.fromEntries(
    Object.entries(body).filter(([key]) => !['image1', 'image2'].includes(key)),
  );
  if (Buffer.byteLength(JSON.stringify(fieldsOnly)) > 1000000)
    throw new HttpError(413, 'Anfrage zu groß.');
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

  const previous = edit
    ? await beers.findOne({
        id: edit,
        ownerId: actor.id,
        deleting: { $ne: true },
      })
    : null;
  if (edit && !previous)
    throw new HttpError(404, 'Eigenes Bier nicht gefunden.');
  // Two explicit slots: omitted keeps the old image, null removes it.
  if (
    Object.keys(body).some(
      (key) => /^image/i.test(key) && !['image1', 'image2'].includes(key),
    )
  )
    throw new HttpError(400, 'Maximal zwei Bilder sind erlaubt.');
  const images = [previous?.images?.[0] || null, previous?.images?.[1] || null];
  const fresh: string[] = [];
  try {
    for (let i = 0; i < 2; i++) {
      const field = 'image' + (i + 1);
      if (!(field in body)) continue;
      if (body[field] === null) images[i] = null;
      else {
        const name = await storeImage(await normalizedImage(body[field]));
        fresh.push(name);
        images[i] = name;
      }
    }
    if (edit) {
      const { id: unused, createdAt, ...fields } = beer;
      if (
        !(
          await beers.updateOne(
            { id: edit, ownerId: actor.id, deleting: { $ne: true } },
            { $set: { ...fields, images } },
          )
        ).matchedCount
      )
        throw new HttpError(404, 'Eigenes Bier nicht gefunden.');
    } else await beers.insertOne({ ...beer, images });
  } catch (error) {
    await Promise.allSettled(fresh.map(removeImage));
    throw error;
  }
  for (const name of previous?.images || [])
    if (name && !images.includes(name))
      await removeImage(name).catch((error) =>
        console.error('image_cleanup_failed', error.code),
      );
  return send(
    res,
    edit ? 200 : 201,
    await catalog(actor).card(edit || beer.id),
  );
}

export async function createInquiry(
  req: IncomingMessage,
  res: ServerResponse,
  actor: Actor,
) {
  const body = await parseBody(req);
  body.requesterId = actor.id;
  return withBeerLock(body.beerId || '', async () => {
    const beer = await beers.findOne(
      { id: body.beerId ?? '', hidden: { $ne: true }, deleting: { $ne: true } },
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
      handover: handover as 'shipping' | 'pickup',
      offer: String(body.offer || '').trim(),
      message: String(body.message || '').trim(),
      status: 'pending',
      active: true,
      createdAt: new Date().toISOString(),
    };

    await requests.insertOne({ ...request });
    const notified = await notify(
      beer.ownerId,
      [
        `Du hast eine neue Anfrage für „${beer.name}“ erhalten.`,
        `Übergabe: ${handover === 'shipping' ? 'Versand' : 'Abholung'}`,
        request.offer && `Angebot: ${request.offer}`,
        request.message && `Nachricht: ${request.message}`,
        'Du findest die Anfrage in deiner Werkbank unter „Anfragen an mich“.',
      ]
        .filter(Boolean)
        .join('\n'),
    );
    return send(res, 201, { ...request, notified });
  });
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
  const reviewable = ['accepted', 'shipped', 'handed_over']; // accepted: legacy requests
  if (!request || !reviewable.includes(request.status)) {
    return send(res, 400, {
      error: 'Das Bier wurde noch nicht verschickt oder übergeben.',
    });
  }
  return withBeerLock(request.beerId, async () => {
    if (
      !(await beers.findOne({
        id: request.beerId,
        hidden: { $ne: true },
        deleting: { $ne: true },
      })) ||
      !(await requests.findOne({ id: request.id, status: { $in: reviewable } }))
    )
      throw new HttpError(404, 'Bier nicht gefunden.');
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
      void notify(
        beer.ownerId,
        'Für dein Bier wurde eine Bewertung abgegeben.',
      );

    return send(res, 201, {
      ...review,
      reviewer: await users.findOne(
        { id: actor.id },
        { projection: { id: 1, name: 1, _id: 0 } },
      ),
    });
  });
}
