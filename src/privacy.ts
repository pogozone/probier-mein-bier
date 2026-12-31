import { beers, db, requests, reviews, ideas, users, Inquiry } from './database';
import { HttpError } from './http';
import { withBeerLock, deleteBeer } from './beer-lifecycle';
import { randomUUID } from 'node:crypto';

// Keep a profile address separate from a particular request.
// Free-text contact details can contain personal data as well.
export const contactUnset = { shippingAddress: '', pickupNote: '', pickupReply: '', message: '', offer: '' } as const;
const days = Number(process.env.REQUEST_CONTACT_RETENTION_DAYS || 90);
if (!Number.isInteger(days) || days < 1 || days > 365) throw new Error('REQUEST_CONTACT_RETENTION_DAYS muss zwischen 1 und 365 liegen.');
export const contactCutoff = (date = new Date()) => new Date(date.getTime() - days * 86400000).toISOString();
export function contactExpired(q: Inquiry) {
  return !!q.contactPurgedAt || !!q.archivedAt || ['declined', 'cancelled'].includes(q.status) || q.createdAt <= contactCutoff();
}
export async function purgeContact(id: string) {
  await requests.updateOne({ id }, {
    $unset: contactUnset,
    $set: { contactPurgedAt: new Date().toISOString() },
  });
}
export async function recoverContactPurges() {
  const hasContact = { $or: Object.keys(contactUnset).map(k => ({ [k]: { $exists: true } })) };
  await requests.updateMany({ $and: [hasContact, { $or: [
    { status: { $in: ['declined', 'cancelled'] } }, { archivedAt: { $exists: true } },
    { createdAt: { $lte: contactCutoff() } }, { contactPurgedAt: { $exists: true } },
  ] }] }, { $unset: contactUnset, $set: { contactPurgedAt: new Date().toISOString() } });
  // Recover the rare crash between inserting a review and deleting contacts.
  // Limit each pass to 200 matches; no unbounded in-memory result.
  const rows = await requests.aggregate<{ id: string }>([
    { $match: hasContact },
    { $lookup: { from: 'reviews', localField: 'id', foreignField: 'requestId', as: 'done' } },
    { $match: { 'done.0': { $exists: true } } }, { $project: { _id: 0, id: 1 } }, { $limit: 200 },
  ], { maxTimeMS: 3000 }).toArray();
  if (rows.length) await requests.updateMany({ id: { $in: rows.map(r => r.id) } }, {
    $unset: contactUnset, $set: { contactPurgedAt: new Date().toISOString() },
  });
}
export async function personalExport(id: string) {
  const profile = await users.findOne({ id }, { projection: { _id: 0, id: 1, name: 1, email: 1, address: 1, createdAt: 1, lastActivityAt: 1 } });
  if (!profile) throw new HttpError(404, 'Konto nicht gefunden.');
  const [ownBeers, ownReviews, ownRequests, ownIdeas] = await Promise.all([
    beers.find({ ownerId: id }, { projection: { _id: 0, stockOps: 0 } }).maxTimeMS(3000).limit(10001).toArray(),
    reviews.find({ reviewerId: id }, { projection: { _id: 0 } }).maxTimeMS(3000).limit(10001).toArray(),
    requests.find({ requesterId: id }, { projection: { _id: 0, pickupReply: 0, declineMessage: 0, stockOperation: 0, reminderClaimUntil: 0 } }).maxTimeMS(3000).limit(10001).toArray(),
    ideas.find({ ownerId: id }).maxTimeMS(3000).limit(10001).toArray(),
  ]);
  if ([ownBeers, ownReviews, ownRequests, ownIdeas].some(rows => rows.length > 10000)) throw new HttpError(409, 'Der Export ist zu groß. Bitte fordere ihn über den Betreiber an.');
  return { exportedAt: new Date().toISOString(), profile, beers: ownBeers, reviews: ownReviews, requests: ownRequests, ideas: ownIdeas.map(({ _id, ownerId, ...entry }) => ({ id: _id.toHexString(), ...entry })) };
}
export async function requestAccountDeletion(id: string) {
  // Mark before work; a failed step cannot leave an active partially deleted account.
  const user = await users.findOneAndUpdate({ id, suspendedAt: { $exists: false } }, {
    $set: { accountDeleting: true, suspendedAt: new Date().toISOString() }, $inc: { authVersion: 1 },
  }, { returnDocument: 'after' });
  if (!user) throw new HttpError(404, 'Konto nicht gefunden.');
  await db.collection('sessions').deleteMany({ id });
  await finishAccountDeletion(id);
}
async function finishAccountDeletion(id: string) {
  const user = await users.findOne({ id, accountDeleting: true });
  if (!user) return;
  await db.collection('sessions').deleteMany({ id });
  if (user.email) await db.collection('otp').deleteMany({ email: user.email });
  await db.collection('flows').deleteMany({ ownerId: id });
  for await (const beer of beers.find({ ownerId: id })) await withBeerLock(beer.id, () => deleteBeer(beer.id, id));
  // Remove authored reviews, but preserve counterparty business history without the former account's identifiers.
  await reviews.deleteMany({ reviewerId: id });
  await ideas.deleteMany({ ownerId: id });
  for await (const q of requests.find({ $or: [{ requesterId: id }, { ownerId: id }] })) {
    const set: Record<string, unknown> = { contactPurgedAt: new Date().toISOString(), active: false, archivedAt: q.archivedAt || new Date().toISOString() };
    if (q.requesterId === id) set.requesterId = 'deleted_' + randomUUID();
    if (q.ownerId === id) set.ownerId = 'deleted_' + randomUUID();
    if (['pending', 'accepted'].includes(q.status)) set.status = 'cancelled';
    await requests.updateOne({ id: q.id }, { $set: set, $unset: { ...contactUnset, declineMessage: '', reminderClaimUntil: '' } });
  }
  await db.collection('blocks').deleteMany({ $or: [{ ownerId: id }, { blockedId: id }] });
  await db.collection('reports').updateMany({ reporterId: id }, { $unset: { reporterId: '', reason: '' } });
  await db.collection('reports').deleteMany({ targetId: id });
  // The SeaSpider identity is not touched. Remove all local account attributes last.
  await users.deleteOne({ id, accountDeleting: true });
}
export async function recoverAccountDeletions() {
  for await (const user of users.find({ accountDeleting: true })) {
    try { await finishAccountDeletion(user.id); }
    catch (error) { console.warn('account_delete_recovery_failed', error instanceof Error ? error.name : 'unknown'); }
  }
}
