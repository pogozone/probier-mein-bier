import { randomUUID } from 'node:crypto';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Actor } from './auth';
import { db, beers, users, requests, audit } from './database';
import { HttpError, parseBody, send } from './http';
import { boundedText, throttle } from './security';

export const blocks = db.collection<{ ownerId: string; blockedId: string; createdAt: Date }>('blocks');
export const reports = db.collection<{ id: string; reporterId?: string; targetType: 'beer' | 'user'; targetId: string; reason?: string; status: 'open' | 'closed'; createdAt: string; resolvedAt?: string }>('reports');
export async function assertNotBlocked(a: string, b: string) {
  if (await blocks.findOne({ $or: [{ ownerId: a, blockedId: b }, { ownerId: b, blockedId: a }] }))
    throw new HttpError(409, 'Diese Anfrage ist nicht möglich.');
}
export async function moderationRoute(req: IncomingMessage, res: ServerResponse, url: URL, who: Actor) {
  if (!who.id) throw new HttpError(401, 'Bitte anmelden.');
  if (url.pathname === '/api/blocks' && req.method === 'GET') {
    const rows = await blocks.find({ ownerId: who.id }, { projection: { _id: 0, blockedId: 1 } }).limit(200).toArray();
    const profiles = await users.find({ id: { $in: rows.map(r => r.blockedId) } }, { projection: { _id: 0, id: 1, name: 1 } }).toArray();
    return send(res, 200, rows.map(r => ({ id: r.blockedId, name: profiles.find(p => p.id === r.blockedId)?.name || 'Ehemaliger Nutzer' })));
  }
  if (url.pathname === '/api/blocks' && req.method === 'POST') {
    const body = await parseBody(req, 2048);
    const id = boundedText(body.userId, 128, 'Nutzer', true);
    if (id === who.id || !(await users.findOne({ id }))) throw new HttpError(400, 'Nutzer nicht verfügbar.');
    if (await blocks.countDocuments({ownerId: who.id}, {limit: 201}) >= 200) throw new HttpError(409, 'Maximal 200 blockierte Nutzer.');
    await blocks.updateOne({ ownerId: who.id, blockedId: id }, { $setOnInsert: { createdAt: new Date() } }, { upsert: true });
    return send(res, 200, { ok: true });
  }
  const unblock = /^\/api\/blocks\/([a-zA-Z0-9_-]{1,128})$/.exec(url.pathname);
  if (unblock && req.method === 'DELETE') {
    await blocks.deleteOne({ ownerId: who.id, blockedId: unblock[1] });
    return send(res, 200, { ok: true });
  }
  if (url.pathname === '/api/reports' && req.method === 'POST') {
    await throttle('report:' + who.id, 5, 3600);
    const body = await parseBody(req, 4096);
    const targetId = boundedText(body.targetId, 128, 'Meldeziel', true);
    const reason = boundedText(body.reason, 1000, 'Grund', true);
    const targetType = body.targetType;
    if (targetType !== 'beer' && targetType !== 'user') throw new HttpError(400, 'Ungültiges Meldeziel.');
    // Only public entries or users in a public entry / own conversation are reportable.
    const visible = targetType === 'beer' ? await beers.findOne({ id: targetId, hidden: { $ne: true }, deleting: { $ne: true } })
      : await beers.findOne({ ownerId: targetId, hidden: { $ne: true }, deleting: { $ne: true } }) ||
        await requests.findOne({ $or: [{ ownerId: who.id, requesterId: targetId }, { requesterId: who.id, ownerId: targetId }] });
    if (!visible || targetId === who.id) throw new HttpError(404, 'Meldeziel nicht verfügbar.');
    await reports.insertOne({ id: randomUUID(), reporterId: who.id, targetType, targetId, reason, status: 'open', createdAt: new Date().toISOString() });
    return send(res, 201, { ok: true });
  }
  throw new HttpError(404, 'Unbekannte Aktion.');
}
export async function adminReports(req: IncomingMessage, res: ServerResponse, url: URL, who: Actor) {
  if (!who.admin) throw new HttpError(403, 'Administratoranmeldung erforderlich.');
  if (req.method === 'GET' && url.pathname === '/api/admin/reports') {
    const rows = await reports.find({ status: 'open' }, { projection: { _id: 0 } }).sort({ createdAt: 1 }).limit(100).maxTimeMS(2000).toArray();
    return send(res, 200, { rows });
  }
  const match = /^\/api\/admin\/reports\/([a-zA-Z0-9_-]{1,128})$/.exec(url.pathname);
  if (match && req.method === 'PATCH') {
    const body = await parseBody(req, 2048);
    const reason = boundedText(body.reason, 500, 'Begründung', true);
    const row = await reports.findOneAndUpdate({ id: match[1], status: 'open' }, { $set: { status: 'closed', resolvedAt: new Date().toISOString() } });
    if (!row) throw new HttpError(404, 'Meldung nicht gefunden.');
    await audit.insertOne({ id: randomUUID(), actorId: who.id, action: 'report_close', targetId: match[1], reason, createdAt: new Date().toISOString(), outcome: 'success' });
    return send(res, 200, { ok: true });
  }
  throw new HttpError(404, 'Unbekannte Aktion.');
}
