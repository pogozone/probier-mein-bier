import { IncomingMessage, ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { Document } from "mongodb";
import { access, readdir, stat, statfs } from "node:fs/promises";
import { constants } from "node:fs";
import { join } from "node:path";
import { Actor } from "./auth";
import {
  audit,
  beers,
  db,
  mailEvents,
  ping,
  requests,
  reviews,
  users,
} from "./database";
import { HttpError, parseBody, send } from "./http";
import { throttle, literalSearch } from "./security";
import { mailEnabled } from "./config";
import { uploadDir } from "./uploads";
import { withBeerLock } from "./beer-lifecycle";
import { appendRequestEvent } from "./request-lifecycle";

const project = (...keys: string[]): Document => ({
  $project: Object.assign(
    { _id: 0 },
    Object.fromEntries(keys.map((k) => [k, 1])),
  ),
});
// MongoDB 4.4: a correlated pipeline uses let/$expr, not localField + pipeline.
const lookup = (
  from: string,
  localField: string,
  as: string,
  foreignField = "id",
  fields = ["name"],
): Document => ({
  $lookup: {
    from,
    let: { localId: "$" + localField },
    as,
    pipeline: [
      { $match: { $expr: { $eq: ["$" + foreignField, "$$localId"] } } },
      project(...fields),
    ],
  },
});
const name = (field: string) => ({
  $ifNull: [{ $arrayElemAt: ["$" + field + ".name", 0] }, "Nicht erfasst"],
});
const count = (from: string, foreignField: string, as: string): Document[] => [
  {
    $lookup: {
      from,
      let: { localId: "$id" },
      as,
      pipeline: [
        { $match: { $expr: { $eq: ["$" + foreignField, "$$localId"] } } },
        { $count: "n" },
      ],
    },
  },
  { $set: { [as]: { $ifNull: [{ $arrayElemAt: ["$" + as + ".n", 0] }, 0] } } },
];
const plans: Record<
  string,
  {
    collection: string;
    pipeline: Document[];
    fields: string[];
    search: string[];
    filters?: Record<string, Document>;
    defaultSort: string;
  }
> = {
  beers: {
    collection: "beers",
    pipeline: [
      project(
        "id",
        "name",
        "style",
        "createdAt",
        "ownerId",
        "bottles",
        "available",
        "hidden",
        "moderatedHidden",
        "deleting",
      ),
      lookup("users", "ownerId", "owner"),
      ...count("reviews", "beerId", "reviewCount"),
      {
        $set: {
          owner: name("owner"),
          visibility: {
            $switch: {
              branches: [
                { case: "$deleting", then: "deleting" },
                { case: "$moderatedHidden", then: "moderated" },
                { case: "$hidden", then: "hidden" },
              ],
              default: "visible",
            },
          },
        },
      },
    ],
    fields: [
      "id",
      "name",
      "style",
      "createdAt",
      "owner",
      "ownerId",
      "bottles",
      "available",
      "visibility",
      "reviewCount",
    ],
    search: ["name", "style", "owner", "ownerId"],
    defaultSort: "createdAt",
    filters: {
      visible: { visibility: "visible" },
      hidden: { visibility: "hidden" },
      moderated: { visibility: "moderated" },
      deleting: { visibility: "deleting" },
    },
  },
  users: {
    collection: "users",
    pipeline: [
      project(
        "id",
        "name",
        "email",
        "createdAt",
        "lastActivityAt",
        "suspendedAt",
      ),
      ...count("beers", "ownerId", "beerCount"),
      ...count("reviews", "reviewerId", "reviewCount"),
      ...count("requests", "requesterId", "requestCount"),
      { $set: { status: { $cond: ["$suspendedAt", "suspended", "active"] } } },
    ],
    fields: [
      "id",
      "name",
      "email",
      "createdAt",
      "lastActivityAt",
      "beerCount",
      "reviewCount",
      "requestCount",
      "status",
    ],
    search: ["name", "email", "id"],
    defaultSort: "createdAt",
    filters: {
      active: { status: "active" },
      suspended: { status: "suspended" },
    },
  },
  requests: {
    collection: "requests",
    pipeline: [
      project(
        "id",
        "beerId",
        "beerName",
        "requesterId",
        "ownerId",
        "status",
        "handover",
        "createdAt",
        "fulfilledAt",
        "declinedAt",
        "cancelledAt",
        "archivedAt",
        "archivedCompleted",
      ),
      lookup("beers", "beerId", "beer", "id", ["name", "ownerId"]),
      {
        $set: {
          ownerId: {
            $ifNull: ["$ownerId", { $arrayElemAt: ["$beer.ownerId", 0] }],
          },
          beer: { $ifNull: ["$beerName", name("beer")] },
        },
      },
      lookup("users", "ownerId", "owner"),
      lookup("users", "requesterId", "requester"),
      lookup("reviews", "id", "review", "requestId", ["createdAt"]),
      {
        $set: {
          owner: name("owner"),
          requester: name("requester"),
          completedAt: { $arrayElemAt: ["$review.createdAt", 0] },
          category: {
            $switch: {
              branches: [
                {
                  case: {
                    $or: [
                      { $gt: [{ $size: "$review" }, 0] },
                      "$archivedCompleted",
                    ],
                  },
                  then: "reviewed",
                },
                {
                  case: { $in: ["$status", ["declined", "cancelled"]] },
                  then: "$status",
                },
                {
                  case: { $ne: [{ $ifNull: ["$archivedAt", null] }, null] },
                  then: "archived",
                },
                {
                  case: { $in: ["$status", ["shipped", "handed_over"]] },
                  then: "open",
                },
              ],
              default: "new",
            },
          },
        },
      },
      {
        $set: {
          durationDays: {
            $let: {
              vars: {
                start: {
                  $convert: {
                    input: "$createdAt",
                    to: "date",
                    onError: null,
                    onNull: null,
                  },
                },
                end: {
                  $convert: {
                    input: {
                      $ifNull: [
                        "$completedAt",
                        {
                          $ifNull: [
                            "$declinedAt",
                            {
                              $ifNull: [
                                "$cancelledAt",
                                { $ifNull: ["$archivedAt", "$$NOW"] },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                    to: "date",
                    onError: null,
                    onNull: null,
                  },
                },
              },
              in: {
                $max: [
                  0,
                  {
                    $floor: {
                      $divide: [{ $subtract: ["$$end", "$$start"] }, 86400000],
                    },
                  },
                ],
              },
            },
          },
        },
      },
    ],
    fields: [
      "id",
      "beer",
      "owner",
      "requester",
      "status",
      "category",
      "handover",
      "createdAt",
      "fulfilledAt",
      "completedAt",
      "durationDays",
    ],
    search: ["beer", "owner", "requester", "id"],
    defaultSort: "createdAt",
    filters: Object.fromEntries(
      ["new", "open", "reviewed", "declined", "cancelled", "archived"].map(
        (v) => [v, { category: v }],
      ),
    ),
  },
  reviews: {
    collection: "reviews",
    pipeline: [
      project(
        "id",
        "beerId",
        "reviewerId",
        "createdAt",
        "total",
        "appearance",
        "aroma",
        "flavor",
        "mouthfeel",
        "overall",
      ),
      lookup("beers", "beerId", "beer"),
      lookup("users", "reviewerId", "reviewer"),
      { $set: { beer: name("beer"), reviewer: name("reviewer") } },
    ],
    fields: [
      "id",
      "beer",
      "reviewer",
      "createdAt",
      "total",
      "appearance",
      "aroma",
      "flavor",
      "mouthfeel",
      "overall",
    ],
    search: ["beer", "reviewer", "id"],
    defaultSort: "createdAt",
  },
  audit: {
    collection: "adminAudit",
    pipeline: [
      lookup("users", "actorId", "actor"),
      { $set: { actor: name("actor") } },
    ],
    fields: [
      "id",
      "actor",
      "action",
      "targetId",
      "reason",
      "createdAt",
      "outcome",
    ],
    search: ["actor", "action", "targetId", "reason"],
    defaultSort: "createdAt",
    filters: {
      success: { outcome: "success" },
      failed: { outcome: "failed" },
      pending: { outcome: "pending" },
    },
  },
};
export function listQuery(url: URL, plan: (typeof plans)[string]) {
  const num = (key: string, fallback: number, max: number) => {
    const n = Number(url.searchParams.get(key) ?? fallback);
    if (!Number.isSafeInteger(n) || n < 1 || n > max)
      throw new HttpError(400, "Ungültige Seitengröße oder Seite.");
    return n;
  };
  const page = num("page", 1, 500),
    pageSize = num("pageSize", 20, 100);
  const sort = url.searchParams.get("sort") || plan.defaultSort;
  const direction = url.searchParams.get("direction") || "desc";
  const search = (url.searchParams.get("search") || "").trim();
  const filter = url.searchParams.get("filter") || "";
  if (
    !plan.fields.includes(sort) ||
    !["asc", "desc"].includes(direction) ||
    search.length > 80 ||
    (filter && !Object.hasOwn(plan.filters || {}, filter))
  )
    throw new HttpError(
      400,
      "Ungültiger Such-, Filter- oder Sortierparameter.",
    );
  const regex = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pipeline: Document[] = [...plan.pipeline, project(...plan.fields)];
  if (search)
    pipeline.push({
      $match: {
        $or: plan.search.map((field) => ({
          [field]: { $regex: regex, $options: "i" },
        })),
      },
    });
  if (filter) pipeline.push({ $match: plan.filters![filter] });
  pipeline.push({
    $facet: {
      rows: [
        {
          $sort: {
            [sort]: direction === "asc" ? 1 : -1,
            ...(sort === "id" ? {} : { id: 1 }),
          },
        },
        { $skip: (page - 1) * pageSize },
        { $limit: pageSize },
      ],
      total: [{ $count: "n" }],
    },
  });
  return { pipeline, page, pageSize };
}
async function list(url: URL, plan: (typeof plans)[string]) {
  const { pipeline, page, pageSize } = listQuery(url, plan);
  const [result] = await db
    .collection(plan.collection)
    .aggregate(pipeline, { maxTimeMS: 2500, allowDiskUse: false })
    .toArray();
  return { rows: result?.rows || [], total: result?.total[0]?.n || 0, page, pageSize };
}
async function statistics() {
  const monthly = (collection: string) =>
    db
      .collection(collection)
      .aggregate([
        {
          $match: {
            createdAt: {
              $gte: new Date(Date.now() - 365 * 86400000).toISOString(),
            },
          },
        },
        {
          $group: {
            _id: { $substrBytes: ["$createdAt", 0, 7] },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ], { maxTimeMS: 2500, allowDiskUse: false })
      .toArray();
  const [
    userCount,
    beerCount,
    requestCount,
    reviewCount,
    activeUsers,
    registrations,
    reviewActivity,
    styles,
  ] = await Promise.all([
    users.countDocuments({}, { maxTimeMS: 2500 }),
    beers.countDocuments({}, { maxTimeMS: 2500 }),
    requests.countDocuments({}, { maxTimeMS: 2500 }),
    reviews.countDocuments({}, { maxTimeMS: 2500 }),
    users.countDocuments({
      lastActivityAt: {
        $gte: new Date(Date.now() - 30 * 86400000).toISOString(),
      },
    }, { maxTimeMS: 2500 }),
    monthly("users"),
    monthly("reviews"),
    beers
      .aggregate([
        {
          $group: {
            _id: { $ifNull: ["$style", "Nicht erfasst"] },
            count: { $sum: 1 },
          },
        },
        { $sort: { count: -1, _id: 1 } },
        { $limit: 30 },
      ], { maxTimeMS: 2500, allowDiskUse: false })
      .toArray(),
  ]);
  return {
    userCount,
    beerCount,
    requestCount,
    reviewCount,
    activeUsers,
    registrations,
    reviewActivity,
    styles,
  };
}
async function system() {
  const database = await ping().then(
    () => "ok",
    () => "error",
  );
  let storage: Document = { status: "error" };
  try {
    await access(uploadDir, constants.R_OK | constants.W_OK | constants.X_OK);
    const files = (await readdir(uploadDir, { withFileTypes: true })).filter(
      (f) => f.isFile() && /^[a-f0-9-]{36}\.jpg$/.test(f.name),
    );
    let bytes = 0;
    for (const f of files)
      bytes += await stat(join(uploadDir, f.name)).then(
        (s) => s.size,
        () => 0,
      );
    const disk = await statfs(uploadDir);
    storage = {
      status: "ok",
      files: files.length,
      bytes,
      freeBytes: disk.bavail * disk.bsize,
    };
  } catch {
    /* No filesystem paths in response. */
  }
  const since = new Date(Date.now() - 30 * 86400000);
  const failureCount = await mailEvents.countDocuments({ at: { $gte: since } });
  const failures = await mailEvents
    .find(
      { at: { $gte: since } },
      { projection: { _id: 0, event: 1, code: 1, at: 1 } },
    )
    .sort({ at: -1 })
    .limit(20)
    .maxTimeMS(2500)
    .toArray();
  return {
    database,
    storage,
    mailConfigured: mailEnabled,
    failureCount,
    failures,
  };
}
async function moderate(
  actor: Actor,
  action: string,
  id: string,
  reason: string,
  operation: () => Promise<void>,
) {
  const entry = {
    id: randomUUID(),
    actorId: actor.id,
    action,
    targetId: id,
    reason,
    createdAt: new Date().toISOString(),
    outcome: "pending" as const,
  };
  await audit.insertOne(entry);
  try {
    await operation();
  } catch (error) {
    await audit.updateOne({ id: entry.id }, { $set: { outcome: "failed" } });
    throw error;
  }
  await audit.updateOne({ id: entry.id }, { $set: { outcome: "success" } });
}
let adminReads = 0;
export async function adminRoute(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  actor: Actor,
) {
  if (!actor.admin)
    throw new HttpError(
      actor.id ? 403 : 401,
      "SeaSpider-Administratoranmeldung erforderlich.",
    );
  const key = url.pathname.slice("/api/admin/".length);
  if (req.method === "GET") {
    await throttle("admin:read:" + actor.id, 60, 60);
    if (adminReads >= 3) throw new HttpError(429, "Zu viele gleichzeitige Admin-Abfragen. Bitte erneut versuchen.", 2);
    adminReads++;
    try {
      if (Object.hasOwn(plans, key)) return send(res, 200, await list(url, plans[key]));
      if (key === "statistics") return send(res, 200, await statistics());
      if (key === "system") return send(res, 200, await system());
    } finally { adminReads--; }
  }
  const match = /^(beers|users|reviews)\/([a-zA-Z0-9_-]{1,128})$/.exec(key);
  if (
    !match ||
    (match[1] === "reviews" ? req.method !== "DELETE" : req.method !== "PATCH")
  )
    throw new HttpError(404, "Unbekannte Admin-Aktion.");
  const [, type, id] = match;
  const body = await parseBody(req);
  if (
    typeof body.reason !== "string" ||
    !body.reason.trim() ||
    body.reason.length > 500
  )
    throw new HttpError(
      400,
      "Bitte eine Begründung (maximal 500 Zeichen) angeben.",
    );
  const reason = body.reason.trim();
  if (type === "beers") {
    if (typeof body.hidden !== "boolean")
      throw new HttpError(400, "Ungültige Sichtbarkeit.");
    const hide = body.hidden;
    await moderate(actor, hide ? "beer_hide" : "beer_restore", id, reason, () =>
      withBeerLock(id, async () => {
        const beer = await beers.findOne({ id, deleting: { $ne: true } });
        if (!beer) throw new HttpError(404, "Bier nicht gefunden.");
        if (hide === !!beer.moderatedHidden)
          throw new HttpError(409, "Sichtbarkeit wurde bereits geändert.");
        await beers.updateOne(
          { id },
          hide
            ? {
                $set: {
                  hidden: true,
                  moderatedHidden: true,
                  hiddenBeforeModeration: !!beer.hidden,
                },
              }
            : {
                $set: { hidden: !!beer.hiddenBeforeModeration },
                $unset: { moderatedHidden: "", hiddenBeforeModeration: "" },
              },
        );
      }),
    );
  } else if (type === "reviews") {
    const review = await reviews.findOne({ id });
    if (!review) throw new HttpError(404, "Bewertung nicht gefunden.");
    await moderate(actor, "review_remove", id, reason, () =>
      withBeerLock(review.beerId, async () => {
        if (!(await reviews.deleteOne({ id })).deletedCount)
          throw new HttpError(404, "Bewertung nicht gefunden.");
        await appendRequestEvent(review.requestId, "review_removed");
      }),
    );
  } else {
    if (typeof body.suspended !== "boolean" || actor.id === id)
      throw new HttpError(
        400,
        "Ungültige Kontosperre (eigenes Konto ausgeschlossen).",
      );
    const suspended = body.suspended;
    await moderate(
      actor,
      suspended ? "user_suspend" : "user_restore",
      id,
      reason,
      async () => {
        const result = await users.updateOne(
          { id, accountDeleting: { $ne: true } },
          suspended
            ? { $set: { suspendedAt: new Date().toISOString() }, $inc: { authVersion: 1 } }
            : { $unset: { suspendedAt: "" } },
        );
        if (!result.matchedCount)
          throw new HttpError(404, "Konto nicht gefunden.");
        if (suspended) await db.collection("sessions").deleteMany({ id });
      },
    );
  }
  return send(res, 200, { ok: true });
}
