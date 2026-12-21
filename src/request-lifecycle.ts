import { randomUUID } from 'node:crypto';
import { beers, requests, reviews, Inquiry, StockOperation } from './database';
import { withBeerLock } from './beer-lifecycle';
import { HttpError } from './http';
import { notify } from './auth';
export const fulfilledStatuses = ['shipped', 'handed_over'];
export const terminalStatuses = ['declined', 'cancelled'];
export function requestHistory(q: Inquiry) {
  if (q.history) return q.history;
  const result = [{ status: 'pending', at: q.createdAt }];
  if (q.fulfilledAt) result.push({ status: q.status, at: q.fulfilledAt });
  if (q.declinedAt) result.push({ status: 'declined', at: q.declinedAt });
  if (q.cancelledAt) result.push({ status: 'cancelled', at: q.cancelledAt });
  if (q.archivedAt) result.push({ status: 'archived', at: q.archivedAt });
  return result;
}
export async function appendRequestEvent(
  id: string,
  status: string,
  at = new Date().toISOString(),
) {
  const q = await requests.findOne({ id });
  if (q)
    await requests.updateOne(
      { id },
      { $set: { history: [...requestHistory(q), { status, at }] } },
    );
}
// A persisted intent and an idempotency key on the beer bridge standalone MongoDB
// writes. Recovery completes unfinished stock adjustments before serving traffic.
async function finishStockOperation(q: Inquiry, op: StockOperation) {
  if (!(await requests.findOne({ id: q.id, 'stockOperation.id': op.id })))
    return;
  const beer = await beers.findOne({ id: q.beerId });
  if (!beer) throw new HttpError(404, 'Bier nicht gefunden.');
  if (op.delta !== 0 && !beer.stockOps?.includes(op.id)) {
    const changed = await beers.updateOne(
      {
        id: q.beerId,
        stockOps: { $ne: op.id },
        ...(op.delta < 0 ? { bottles: { $gte: 1 } } : {}),
      },
      {
        $inc: { bottles: op.delta, stockVersion: 1 },
        $addToSet: { stockOps: op.id },
      },
    );
    if (
      !changed.matchedCount &&
      !(await beers.findOne({ id: q.beerId, stockOps: op.id }))
    ) {
      await requests.updateOne(
        { id: q.id, 'stockOperation.id': op.id },
        { $unset: { stockOperation: '' } },
      );
      throw new HttpError(
        409,
        'Keine Flasche mehr verfügbar. Bitte Bestand prüfen.',
      );
    }
  }
  const done = fulfilledStatuses.includes(op.status);
  const fields = {
    status: op.status,
    active: true,
    stockDebited: done,
    history: [
      ...requestHistory(q),
      { status: done ? op.status : 'undone', at: op.at },
    ],
  };
  await requests.updateOne(
    { id: q.id, 'stockOperation.id': op.id },
    {
      $set: done
        ? { ...fields, fulfilledAt: op.at, previousStatus: op.previousStatus }
        : fields,
      $unset: done
        ? {
            stockOperation: '',
            reminderSentAt: '',
            reminderClaimUntil: '',
            reminderAttemptAt: '',
          }
        : {
            stockOperation: '',
            fulfilledAt: '',
            previousStatus: '',
            reminderSentAt: '',
            reminderClaimUntil: '',
            reminderAttemptAt: '',
          },
    },
  );
  // Once the request has been committed the idempotency key is no longer needed.
  if (op.delta !== 0)
    await beers.updateOne({ id: q.beerId }, { $pull: { stockOps: op.id } });
}
export async function changeFulfillment(
  q: Inquiry,
  status: string,
  now: string,
) {
  const undo = status === 'undo';
  const op: StockOperation = {
    id: randomUUID(),
    delta: undo ? (q.stockDebited ? 1 : 0) : -1,
    status: undo
      ? q.previousStatus === 'accepted'
        ? 'accepted'
        : 'pending'
      : status,
    at: now,
    previousStatus: q.status,
  };
  const changed = await requests.updateOne(
    { id: q.id, status: q.status, stockOperation: { $exists: false } },
    { $set: { stockOperation: op } },
  );
  if (!changed.matchedCount)
    throw new HttpError(409, 'Die Anfrage wird bereits bearbeitet.');
  await finishStockOperation(q, op);
}
export async function recoverStockOperations() {
  for await (const q of requests.find({
    stockOperation: { $exists: true },
    archivedAt: { $exists: false },
  })) {
    if (!q.stockOperation) continue;
    try {
      await withBeerLock(q.beerId, () =>
        finishStockOperation(q, q.stockOperation!),
      );
    } catch (e) {
      if (!(e instanceof HttpError && e.status === 409)) throw e;
    }
  }
}
export async function sendDueReminders(now = new Date()) {
  const cutoff = new Date(now.getTime() - 14 * 86400000).toISOString();
  const iso = now.toISOString();
  const retryCutoff = new Date(now.getTime() - 3600000).toISOString();
  for await (const q of requests
    .find({
      status: { $in: fulfilledStatuses },
      fulfilledAt: { $lte: cutoff },
      archivedAt: { $exists: false },
      reminderSentAt: { $exists: false },
      $and: [
        {
          $or: [
            { reminderClaimUntil: { $exists: false } },
            { reminderClaimUntil: { $lte: iso } },
          ],
        },
        {
          $or: [
            { reminderAttemptAt: { $exists: false } },
            { reminderAttemptAt: { $lte: retryCutoff } },
          ],
        },
      ],
    })
    .batchSize(50)) {
    await withBeerLock(q.beerId, async () => {
      const current = await requests.findOne({
        id: q.id,
        status: { $in: fulfilledStatuses },
        fulfilledAt: q.fulfilledAt,
        archivedAt: { $exists: false },
        reminderSentAt: { $exists: false },
      });
      if (!current || (await reviews.findOne({ requestId: q.id }))) return;
      const beer = await beers.findOne({
        id: q.beerId,
        hidden: { $ne: true },
        deleting: { $ne: true },
      });
      if (!beer) return;
      const claim = await requests.updateOne(
        {
          id: q.id,
          status: { $in: fulfilledStatuses },
          fulfilledAt: q.fulfilledAt,
          archivedAt: { $exists: false },
          reminderSentAt: { $exists: false },
          $and: [
            {
              $or: [
                { reminderClaimUntil: { $exists: false } },
                { reminderClaimUntil: { $lte: iso } },
              ],
            },
            {
              $or: [
                { reminderAttemptAt: { $exists: false } },
                { reminderAttemptAt: { $lte: retryCutoff } },
              ],
            },
          ],
        },
        {
          $set: {
            reminderClaimUntil: new Date(now.getTime() + 600000).toISOString(),
            reminderAttemptAt: iso,
          },
        },
      );
      if (!claim.matchedCount) return;
      const sent = await notify(
        q.requesterId,
        `Hast du das Bier „${beer.name}“ schon probiert? Über eine Bewertung in deiner Werkbank freut sich der Brauer.`,
      );
      await requests.updateOne(
        { id: q.id },
        {
          $unset: { reminderClaimUntil: '' },
          ...(sent
            ? { $set: { reminderSentAt: new Date().toISOString() } }
            : {}),
        },
      );
    });
  }
}
