import { beers, requests, reviews, Beer } from './database';
import { removeImage } from './uploads';
import { HttpError } from './http';
import { requestHistory } from './request-lifecycle';
import { contactUnset } from './privacy';

// All writes related to one beer are serialized within its app instance.
// Platform provisions a separate database per instance.
const pending = new Map<string, Promise<void>>();
export async function withBeerLock<T>(
  id: string,
  operation: () => Promise<T>,
): Promise<T> {
  const previous = pending.get(id) || Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  pending.set(id, next);
  await previous;
  try {
    return await operation();
  } finally {
    release();
    if (pending.get(id) === next) pending.delete(id);
  }
}
async function finishDeletion(beer: Beer) {
  for (const name of beer.images || []) if (name) {
    try { await removeImage(name); } catch {
      throw new HttpError(503, 'Bild konnte nicht entfernt werden. Das Bier bleibt verborgen; die Löschung wird erneut versucht.');
    }
  }
  // Archive request history before deleting reviews and the beer.
  for await (const q of requests.find({
    beerId: beer.id,
    archivedAt: { $exists: false },
  })) {
    const now = new Date().toISOString();
    const archivedCompleted = !!(await reviews.findOne({
      requestId: q.id,
      reviewerId: q.requesterId,
    }));
    await requests.updateOne(
      { id: q.id, archivedAt: { $exists: false } },
      {
        $set: {
          ownerId: beer.ownerId,
          beerName: beer.name,
          archivedAt: now,
          contactPurgedAt: now,
          archivedCompleted,
          active: false,
          history: [...requestHistory(q), { status: 'archived', at: now }],
        },
        $unset: { ...contactUnset, stockOperation: '', reminderClaimUntil: '' },
      },
    );
  }
  await reviews.deleteMany({ beerId: beer.id });
  await beers.deleteOne({ id: beer.id, deleting: true });
}
export async function deleteBeer(id: string, ownerId: string) {
  const beer = await beers.findOneAndUpdate(
    { id, ownerId },
    { $set: { deleting: true, hidden: true } },
    { returnDocument: 'after' },
  );
  if (!beer) throw new HttpError(404, 'Eigenes Bier nicht gefunden.');
  await finishDeletion(beer);
}
export async function recoverDeletions() {
  for await (const beer of beers.find({ deleting: true })) {
    try { await withBeerLock(beer.id, () => finishDeletion(beer)); }
    catch (error) { console.error('beer_deletion_pending', error instanceof Error ? error.name : 'error'); }
  }
}
