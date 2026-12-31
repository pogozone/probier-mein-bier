import { IncomingMessage, ServerResponse } from "node:http";
import { Filter, ObjectId } from "mongodb";
import { Actor } from "./auth";
import { ideas, Idea, users } from "./database";
import { HttpError, parseBody, send } from "./http";
import { boundedText, throttle } from "./security";

const pageSize = 25;
const fields = ["category", "title", "text"];
export function ideaInput(body: Record<string, unknown>) {
  if (Object.keys(body).some((key) => !fields.includes(key)))
    throw new HttpError(400, "Unzulässiges Feld für die Ideen- und Wunschliste.");
  if (body.category !== "idea" && body.category !== "wish")
    throw new HttpError(400, "Bitte Idee oder Wunsch auswählen.");
  const title = boundedText(body.title, 120, "Titel", true);
  if (/[\r\n\t]/.test(title)) throw new HttpError(400, "Der Titel muss einzeilig sein.");
  const text = boundedText(body.text, 3000, "Beschreibung", true);
  return { category: body.category, title, text } as const;
}

function objectId(value: string) {
  if (!/^[0-9a-f]{24}$/.test(value))
    throw new HttpError(400, "Ungültige Eintrags-ID oder Seitenmarke.");
  return new ObjectId(value);
}

export async function ideasRoute(req: IncomingMessage, res: ServerResponse, url: URL, who: Actor) {
  if (!who.id) throw new HttpError(401, "Bitte melde dich an, um die Ideen- und Wunschliste zu nutzen.");
  const entryMatch = /^\/api\/ideas\/([^/]+)$/.exec(url.pathname);
  if (req.method === "GET" && url.pathname === "/api/ideas") {
    const filter: Filter<Idea> = who.admin ? {} : { ownerId: who.id };
    const after = url.searchParams.get("after");
    if (after !== null) filter._id = { $lt: objectId(after) };
    const records = await ideas.find(filter).sort({ _id: -1 }).limit(pageSize + 1).maxTimeMS(2500).toArray();
    const page = records.slice(0, pageSize);
    const authors = who.admin && page.length
      ? await users.find(
          { id: { $in: [...new Set(page.map(i => i.ownerId))] }, accountDeleting: { $ne: true } },
          { projection: { _id: 0, id: 1, name: 1, email: 1 } },
        ).maxTimeMS(2500).toArray()
      : [];
    const byId = new Map(authors.map(a => [a.id, a]));
    return send(res, 200, {
      entries: page.filter(i => !who.admin || byId.has(i.ownerId)).map(i => {
        const author = byId.get(i.ownerId);
        return {
          id: i._id.toHexString(),
          category: i.category,
          title: i.title,
          text: i.text,
          createdAt: i.createdAt,
          updatedAt: i.updatedAt,
          editable: i.ownerId === who.id,
          ...(who.admin && author ? { author: { name: author.name, email: author.email || "" } } : {}),
        };
      }),
      nextCursor: records.length > pageSize ? page[page.length - 1]._id.toHexString() : null,
      admin: who.admin,
    });
  }
  if (req.method === "POST" && url.pathname === "/api/ideas") {
    const input = ideaInput(await parseBody(req, 32768));
    await throttle("ideas:create:" + who.id, 12, 3600);
    const active = { id: who.id, suspendedAt: { $exists: false }, accountDeleting: { $ne: true } };
    if (!await users.findOne(active, { projection: { _id: 1 } }))
      throw new HttpError(401, "Bitte melde dich erneut an.");
    const now = new Date().toISOString();
    const id = new ObjectId();
    await ideas.insertOne({ _id: id, ownerId: who.id, ...input, createdAt: now, updatedAt: now });
    // Account deletion may have started while this write was in flight.
    // If deletion won the race, remove the newly created entry.
    if (!await users.findOne(active, { projection: { _id: 1 } })) {
      await ideas.deleteOne({ _id: id, ownerId: who.id });
      throw new HttpError(401, "Bitte melde dich erneut an.");
    }
    return send(res, 201, { id: id.toHexString() });
  }
  if (entryMatch && ["PATCH", "DELETE"].includes(req.method || "")) {
    // Admin read access does not grant write access to another person's entries.
    const filter = { _id: objectId(entryMatch[1]), ownerId: who.id };
    if (req.method === "PATCH") {
      const input = ideaInput(await parseBody(req, 32768));
      const result = await ideas.updateOne(filter, { $set: { ...input, updatedAt: new Date().toISOString() } });
      if (!result.matchedCount) throw new HttpError(404, "Eigener Eintrag nicht gefunden.");
    } else {
      const result = await ideas.deleteOne(filter);
      if (!result.deletedCount) throw new HttpError(404, "Eigener Eintrag nicht gefunden.");
    }
    return send(res, 200, { ok: true });
  }
  throw new HttpError(404, "Unbekannte Aktion für die Ideen- und Wunschliste.");
}
