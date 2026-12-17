import { beers, users, requests, reviews, Beer } from './database';
import { config } from './config';
import { sensory } from './sensory';
const viewer = config.user;
export const clean = { projection: { _id: 0 } };
const profiles = (ids: string[]) =>
  users.find({ id: { $in: [...new Set(ids)] } }, clean).toArray();
async function cards(
  items: Beer[],
  people: Awaited<ReturnType<typeof profiles>>,
) {
  const stats = await reviews
    .aggregate<{ _id: string; count: number; mean: number; own: number }>([
      { $match: { beerId: { $in: items.map((x) => x.id) } } },
      {
        $group: {
          _id: '$beerId',
          count: { $sum: 1 },
          mean: { $avg: '$total' },
          own: { $max: { $cond: [{ $eq: ['$reviewerId', viewer] }, 1, 0] } },
        },
      },
    ])
    .toArray();
  const byBeer = new Map(stats.map((s) => [s._id, s]));
  const byUser = new Map(people.map((p) => [p.id, p]));
  return items.map((beer) => {
    const stat = byBeer.get(beer.id);
    const visible = beer.ownerId === viewer || !!stat?.own;
    return {
      ...beer,
      styleTarget: visible ? beer.styleTarget : undefined,
      owner: byUser.get(beer.ownerId),
      reviewCount: visible ? (stat?.count ?? 0) : null,
      averageScore: visible && stat ? Math.round(stat.mean * 10) / 10 : null,
      ratingsHidden: !visible && !!stat,
    };
  });
}
export async function card(id: string) {
  const beer = await beers.findOne({ id }, clean);
  if (!beer) return null;
  return (await cards([beer], await profiles([beer.ownerId])))[0];
}
export async function detail(id: string) {
  const beer = await card(id);
  if (!beer) return null;
  const rows = beer.reviewCount
    ? await reviews
        .find({ beerId: id }, clean)
        .sort({ createdAt: -1 })
        .toArray()
    : [];
  const people = new Map(
    (await profiles(rows.map((r) => r.reviewerId))).map((p) => [p.id, p]),
  );
  const history =
    beer.recipeKey && beer.ownerId === viewer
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
export async function bootstrap(page: number) {
  const size = 12;
  const [market, mine] = await Promise.all([
    beers
      .find({}, clean)
      .sort({ createdAt: -1, id: -1 })
      .skip((page - 1) * size)
      .limit(size + 1)
      .toArray(),
    beers.find({ ownerId: viewer }, clean).sort({ createdAt: -1 }).toArray(),
  ]);
  const inquiries = await requests
    .find(
      {
        $or: [
          { requesterId: viewer },
          { beerId: { $in: mine.map((b) => b.id) } },
        ],
      },
      clean,
    )
    .sort({ createdAt: -1 })
    .toArray();
  const list = market.slice(0, size);
  const all = new Map([...list, ...mine].map((b) => [b.id, b]));
  const missing = inquiries
    .filter((q) => q.status === 'accepted' && !all.has(q.beerId))
    .map((q) => q.beerId);
  if (missing.length)
    for (const b of await beers.find({ id: { $in: missing } }, clean).toArray())
      all.set(b.id, b);
  const items = [...all.values()];
  const [people, done] = await Promise.all([
    profiles([
      viewer,
      ...items.map((b) => b.ownerId),
      ...inquiries.map((q) => q.requesterId),
    ]),
    reviews
      .find(
        { reviewerId: viewer, requestId: { $in: inquiries.map((q) => q.id) } },
        { projection: { _id: 0, requestId: 1 } },
      )
      .toArray(),
  ]);
  return {
    currentUserId: viewer,
    users: people,
    beers: await cards(items, people),
    requests: inquiries,
    reviews: done,
    page,
    hasNext: market.length > size,
    marketIds: list.map((b) => b.id),
  };
}

async function batches(recipeKey: string) {
  const series = await beers
    .find(
      { ownerId: viewer, recipeKey },
      { projection: { id: 1, name: 1, brewDate: 1, createdAt: 1, _id: 0 } },
    )
    .sort({ brewDate: 1, createdAt: 1 })
    .toArray();
  if (series.length < 2) return [];
  const totals = await reviews
    .aggregate<{ _id: string; avg: number; n: number }>([
      { $match: { beerId: { $in: series.map((b) => b.id) } } },
      { $group: { _id: '$beerId', avg: { $avg: '$total' }, n: { $sum: 1 } } },
    ])
    .toArray();
  const byId = new Map(totals.map((a) => [a._id, a]));
  return series.map((b) => ({
    ...b,
    avg: byId.get(b.id)?.avg ?? null,
    n: byId.get(b.id)?.n ?? 0,
  }));
}
