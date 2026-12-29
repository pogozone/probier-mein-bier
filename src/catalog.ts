import { beers, users, requests, reviews, Beer, Inquiry } from "./database";
import { seaEnabled, seaRegistrationUrl, mailEnabled } from "./config";
import { Actor } from "./auth";
import { sensory } from "./sensory";
import { requestHistory } from "./request-lifecycle";
import { contactExpired, contactUnset } from "./privacy";
import { literalSearch } from "./security";
import { Filter } from "mongodb";
import { HttpError } from "./http";

export const clean = { projection: { _id: 0 } };
export const publicBeer = { hidden: { $ne: true }, deleting: { $ne: true } };
export function catalog(actor: Actor) {
  const viewer = actor.id;
  const profiles = (ids: string[]) =>
    users
      .find(
        { id: { $in: [...new Set(ids)] } },
        { projection: { _id: 0, id: 1, name: 1 } },
      )
      .maxTimeMS(2500)
      .toArray();
  async function cards(
    items: Beer[],
    people: Awaited<ReturnType<typeof profiles>>,
  ) {
    const open = actor.sea
      ? await requests
          .find({
            beerId: { $in: items.map((i) => i.id) },
            requesterId: viewer,
            status: { $in: ["pending", "accepted", "shipped", "handed_over"] },
          })
          .maxTimeMS(2500)
      .toArray()
      : [];
    const blocked = new Set(open.map((r) => r.beerId));
    const stats = await reviews
      .aggregate<{ _id: string; count: number; mean: number; own: number }>([
        { $match: { beerId: { $in: items.map((x) => x.id) } } },
        {
          $group: {
            _id: "$beerId",
            count: { $sum: 1 },
            mean: { $avg: "$total" },
            own: { $max: { $cond: [{ $eq: ["$reviewerId", viewer] }, 1, 0] } },
          },
        },
      ], { maxTimeMS: 2500, allowDiskUse: false })
      .toArray();
    const byBeer = new Map(stats.map((s) => [s._id, s]));
    const byUser = new Map(people.map((p) => [p.id, p]));
    return items.map((beer) => {
      const stat = byBeer.get(beer.id);
      const visible =
        !!viewer &&
        (beer.ownerId === viewer ||
          (actor.sea && (!blocked.has(beer.id) || !!stat?.own)));
        const publicFields = Object.fromEntries([
        "id","ownerId","name","style","recipeKey","brewDate","abv","originalGravity",
        "description","location","bottles","pickupAvailable","shippingAvailable","shippingCost",
        "exchangeType","exchangeWanted","available","createdAt","images","hidden","moderatedHidden","stockVersion"
      ].map(key => [key, (beer as unknown as Record<string, unknown>)[key]])) as unknown as Beer;
      return {
        ...publicFields,
        styleTarget: visible ? beer.styleTarget : undefined,
        owner: byUser.get(beer.ownerId),
        reviewCount: visible ? (stat?.count ?? 0) : null,
        averageScore: visible && stat ? Math.round(stat.mean * 10) / 10 : null,
        ratingsHidden: !visible,
      };
    });
  }
  async function card(id: string) {
    const beer = await beers.findOne(
      {
        id,
        deleting: { $ne: true },
        $or: [{ hidden: { $ne: true } }, { ownerId: viewer }],
      },
      clean,
    );
    if (!beer) return null;
    return (await cards([beer], await profiles([beer.ownerId])))[0];
  }
  async function detail(id: string) {
    const beer = await card(id);
    if (!beer) return null;
    const rows = viewer
      ? await reviews
          .find(
            {
              beerId: id,
              ...(beer.ratingsHidden ? { reviewerId: viewer } : {}),
            },
            clean,
          )
          .sort({ createdAt: -1 })
          .maxTimeMS(2500)
          .limit(10001)
          .maxTimeMS(2500)
      .toArray()
      : [];
    if (rows.length > 10000) throw new HttpError(409, "Zu viele Bewertungen für die Detailauswertung.");
    const people = new Map(
      (await profiles(rows.map((r) => r.reviewerId))).map((p) => [p.id, p]),
    );
    const history =
      actor.sea && beer.recipeKey && beer.ownerId === viewer
        ? await batches(beer.recipeKey)
        : [];
    return {
      beer,
      history,
      reviewsHidden: beer.ratingsHidden,
      reviews: rows.map((r) => ({ ...r, reviewer: people.get(r.reviewerId) })),
      sensory: sensory(rows, viewer),
    };
  }
  async function bootstrap(page: number, search = "", availableOnly = false, workPage = 1) {
    const size = 12;
    const marketFilter: Filter<Beer> = { ...publicBeer, ...(availableOnly ? { available: true, bottles: { $gt: 0 } } : {}) };
    if (search) marketFilter.$or = ["name", "style", "location.city"].map(field => ({ [field]: { $regex: literalSearch(search), $options: "i" } }));
    const [market, mine] = await Promise.all([
      beers
        .find(marketFilter, clean)
        .sort({ createdAt: -1, id: -1 })
        .skip((page - 1) * size)
        .limit(size + 1)
        .maxTimeMS(2500)
      .toArray(),
      !viewer
        ? []
        : beers
            .find({ ownerId: viewer, deleting: { $ne: true } }, clean)
            .sort({ createdAt: -1 })
            .limit(200)
            .maxTimeMS(2500)
      .toArray(),
    ]);
    let inquiries = !viewer
      ? []
      : await requests
          .find(
            {
              $or: [
                { requesterId: viewer },
                { ownerId: viewer },
                { beerId: { $in: mine.map((b) => b.id) } },
                { ownerId: viewer, archivedAt: { $exists: true } },
              ],
            },
            clean,
          )
          .sort({ createdAt: -1, id: -1 })
          .skip((workPage - 1) * 100)
          .limit(101)
          .maxTimeMS(2500)
      .toArray();
    const workHasNext = inquiries.length > 100;
    inquiries = inquiries.slice(0, 100);
    const list = market.slice(0, size);
    const all = new Map([...list, ...mine].map((b) => [b.id, b]));
    const missing = inquiries
      .filter((q) => !all.has(q.beerId))
      .map((q) => q.beerId);
    if (missing.length)
      for (const b of await beers
        .find({ id: { $in: missing }, ...publicBeer }, clean)
        .maxTimeMS(2500)
      .toArray())
        all.set(b.id, b);
    inquiries = inquiries.filter((q) => q.archivedAt || all.has(q.beerId));
    const items = [...all.values()];
    const [people, done, ownProfile, completed] = await Promise.all([
      profiles([
        viewer,
        ...items.map((b) => b.ownerId),
        ...inquiries.map((q) => q.requesterId),
        ...inquiries.flatMap((q) => (q.ownerId ? [q.ownerId] : [])),
      ]),
      reviews
        .find(
          {
            reviewerId: viewer,
            requestId: {
              $in: inquiries.filter((q) => !q.archivedAt).map((q) => q.id),
            },
          },
          clean,
        )
        .maxTimeMS(2500)
      .toArray(),
      viewer
        ? users.findOne(
            { id: viewer },
            {
              projection: {
                _id: 0,
                email: 1,
                ...(actor.sea ? { name: 1, address: 1 } : {}),
                identity: 1,
              },
            },
          )
        : null,
      reviews
        .find(
          { requestId: { $in: inquiries.map((q) => q.id) } },
          {
            projection: {
              _id: 0,
              id: 1,
              requestId: 1,
              beerId: 1,
              reviewerId: 1,
              createdAt: 1,
            },
          },
        )
        .maxTimeMS(2500)
      .toArray(),
    ]);
    const reviewByRequest = new Map(completed.map((r) => [r.requestId, r]));
    return {
      myEmail: ownProfile?.email || null,
      myProfile: ownProfile
        ? {
            ...(actor.sea
              ? { name: ownProfile.name, address: ownProfile.address || {} }
              : {}),
            linked: !!ownProfile.identity,
          }
        : null,
      currentUserId: viewer,
      sea: actor.sea,
      admin: actor.admin,
      seaEnabled,
      seaRegistrationUrl,
      mailEnabled,
      users: people,
      beers: await cards(items, people),
      requests: inquiries.map((q) => {
        const review = reviewByRequest.get(q.id);
        const reviewId =
          review &&
          review.beerId === q.beerId &&
          review.reviewerId === q.requesterId
            ? review.id
            : null;
        const visible = Object.fromEntries([
          "id","beerId","requesterId","ownerId","beerName","status","handover","shippingAddress",
          "pickupNote","pickupReply","message","offer","archivedAt","archivedCompleted","cancelledAt",
          "fulfilledAt","declinedAt","declineMessage","createdAt","contactPurgedAt"
        ].map(key => [key, (q as unknown as Record<string, unknown>)[key]])) as unknown as Inquiry;
        if (reviewId || contactExpired(q)) {
          for (const key of Object.keys(contactUnset) as (keyof typeof contactUnset)[]) delete visible[key];
          visible.contactPurgedAt = q.contactPurgedAt || q.archivedAt || q.createdAt;
        }
        const history = requestHistory(q);
        const events =
          reviewId &&
          review?.createdAt &&
          !history.some((e) => e.status === "reviewed")
            ? [...history, { status: "reviewed", at: review.createdAt }]
            : history;
        return {
          ...visible,
          history: events,
          completed: q.archivedAt ? !!q.archivedCompleted : !!reviewId,
          reviewId: q.archivedAt ? null : reviewId,
        };
      }),
      reviews: done,
      page,
      hasNext: market.length > size,
      workPage, workHasNext,
      marketIds: list.map((b) => b.id),
    };
  }

  async function batches(recipeKey: string) {
    const series = await beers
      .find(
        { ownerId: viewer, recipeKey, deleting: { $ne: true } },
        { projection: { id: 1, name: 1, brewDate: 1, createdAt: 1, _id: 0 } },
      )
      .sort({ brewDate: 1, createdAt: 1 })
      .limit(201)
      .maxTimeMS(2500)
      .toArray();
    if (series.length < 2) return [];
    const totals = await reviews
      .aggregate<{ _id: string; avg: number; n: number }>([
        { $match: { beerId: { $in: series.map((b) => b.id) } } },
        { $group: { _id: "$beerId", avg: { $avg: "$total" }, n: { $sum: 1 } } },
      ], { maxTimeMS: 2500, allowDiskUse: false })
      .toArray();
    const byId = new Map(totals.map((a) => [a._id, a]));
    return series.map((b) => ({
      ...b,
      avg: byId.get(b.id)?.avg ?? null,
      n: byId.get(b.id)?.n ?? 0,
    }));
  }

  async function dashboard() {
    const mine = await beers
      .find({ ownerId: viewer, deleting: { $ne: true } }, clean)
      .sort({ brewDate: 1, createdAt: 1 })
      .limit(201)
      .maxTimeMS(2500)
      .toArray();
    if (mine.length > 200) throw new HttpError(409, "Zu viele Sude für die Dashboard-Auswertung.");
    const own = new Set(mine.map((b) => b.id));
    const rows = await reviews
      .find(
        { $or: [{ reviewerId: viewer }, { beerId: { $in: [...own] } }] },
        clean,
      )
      .sort({ createdAt: 1 })
      .limit(10001)
      .maxTimeMS(2500)
      .toArray();
    if (rows.length > 10000) throw new HttpError(409, "Zu viele Bewertungen für die Dashboard-Auswertung.");
    const sent = rows.filter((r) => r.reviewerId === viewer);
    const other = await beers
      .find(
        { id: { $in: sent.map((r) => r.beerId) }, ...publicBeer },
        { projection: { id: 1, name: 1, _id: 0 } },
      )
      .maxTimeMS(2500)
      .toArray();
    return {
      batches: mine.map((b) => {
        const ratings = rows.filter((r) => r.beerId === b.id);
        return {
          id: b.id,
          name: b.name,
          recipeKey: b.recipeKey,
          brewDate: b.brewDate || b.createdAt.slice(0, 10),
          n: ratings.length,
          avg: ratings.length
            ? ratings.reduce((sum, r) => sum + r.total, 0) / ratings.length
            : null,
          profile: sensory(ratings, viewer),
        };
      }),
      given: sent
        .filter((r) => other.some((b) => b.id === r.beerId))
        .map((r) => ({
          ...r,
          name: other.find((b) => b.id === r.beerId)?.name,
        })),
      received: rows.filter((r) => own.has(r.beerId)),
    };
  }
  return { bootstrap, card, detail, dashboard };
}
