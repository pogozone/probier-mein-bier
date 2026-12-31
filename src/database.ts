import { MongoClient, ObjectId } from "mongodb";
import { config, root } from "./config";
import { Review } from "./sensory";
import { readFileSync } from "node:fs";
import { join } from "node:path";
export interface Beer {
  hidden?: boolean;
  moderatedHidden?: boolean;
  hiddenBeforeModeration?: boolean;
  deleting?: boolean;
  images?: (string | null)[];
  recipeKey?: string;
  brewDate?: string;
  styleTarget?: string;
  id: string;
  name: string;
  ownerId: string;
  available: boolean;
  bottles?: number;
  stockOps?: string[];
  stockVersion?: number;
  pickupAvailable: boolean;
  shippingAvailable: boolean;
  createdAt: string;
}
interface User {
  authVersion?: number;
  accountDeleting?: boolean;
  welcomePending?: boolean;
  welcomeClaimUntil?: Date;
  welcomeSentAt?: string;
  address?: {
    street: string;
    houseNumber: string;
    postalCode: string;
    city: string;
    country: string;
  };
  createdAt?: string;
  lastActivityAt?: string;
  suspendedAt?: string;
  email?: string;
  identity?: string;
  id: string;
  name: string;
}
export interface RequestEvent {
  status: string;
  at: string;
}
export interface StockOperation {
  id: string;
  delta: number;
  status: string;
  at: string;
  previousStatus: string;
}
export interface Inquiry {
  id: string;
  beerId: string;
  requesterId: string;
  status: string;
  handover?: "shipping" | "pickup";
  ownerId?: string;
  beerName?: string;
  shippingAddress?: {
    name: string;
    street: string;
    postalCode: string;
    city: string;
    country: string;
  };
  pickupNote?: string;
  pickupReply?: string;
  contactPurgedAt?: string;
  message?: string;
  offer?: string;
  archivedAt?: string;
  archivedCompleted?: boolean;
  cancelledAt?: string;
  stockDebited?: boolean;
  stockOperation?: StockOperation;
  previousStatus?: string;
  history?: RequestEvent[];
  reminderSentAt?: string;
  reminderClaimUntil?: string;
  reminderAttemptAt?: string;
  fulfilledAt?: string;
  declinedAt?: string;
  declineMessage?: string;
  active?: boolean;
  createdAt: string;
}
export interface Idea {
  _id: ObjectId;
  ownerId: string;
  category: "idea" | "wish";
  title: string;
  text: string;
  createdAt: string;
  updatedAt: string;
}
export const client = new MongoClient(config.uri, {
  serverSelectionTimeoutMS: 2200,
  connectTimeoutMS: 2200,
  maxPoolSize: 20,
  socketTimeoutMS: 4000,
  waitQueueTimeoutMS: 4000,
});
export const db = client.db(config.db);
export const users = db.collection<User>("users"),
  beers = db.collection<Beer>("beers"),
  requests = db.collection<Inquiry>("requests"),
  reviews = db.collection<Review>("reviews");
export const ideas = db.collection<Idea>("ideas");
export const audit = db.collection<{
  id: string;
  actorId: string;
  action: string;
  targetId: string;
  reason: string;
  createdAt: string;
  outcome: "pending" | "success" | "failed";
}>("adminAudit");
export const mailEvents = db.collection<{
  event: string;
  code: string;
  at: Date;
}>("mailEvents");
export const ping = () => db.command({ ping: 1 });
export async function initialize() {
  await client.connect();
  await users.createIndex(
    { email: 1 },
    { unique: true, partialFilterExpression: { email: { $type: "string" } } },
  );
  await users.createIndex(
    { identity: 1 },
    {
      unique: true,
      partialFilterExpression: { identity: { $type: "string" } },
    },
  );
  for (const name of ["sessions", "otp", "limits", "flows"])
    await db
      .collection(name)
      .createIndex({ expires: 1 }, { expireAfterSeconds: 0 });
  for (const name of ["users", "beers", "requests", "reviews"])
    await db.collection(name).createIndex({ id: 1 }, { unique: true });
  await Promise.all([
    ideas.createIndex({ ownerId: 1, _id: -1 }),
    db.collection("blocks").createIndex({ownerId:1,blockedId:1},{unique:true}),
    db.collection("blocks").createIndex({blockedId:1}),
    db.collection("reports").createIndex({id:1},{unique:true}),
    db.collection("reports").createIndex({status:1,createdAt:1}),
    audit.createIndex({ createdAt: -1 }),
    audit.createIndex({ id: 1 }, { unique: true }),
    mailEvents.createIndex({ at: 1 }, { expireAfterSeconds: 30 * 86400 }),
    users.createIndex({ createdAt: -1 }),
    users.createIndex({ lastActivityAt: -1 }),
    db.collection("sessions").createIndex({ id: 1 }),
    beers.createIndex({ ownerId: 1, recipeKey: 1, brewDate: 1 }),
    requests.createIndex(
      { beerId: 1, requesterId: 1, active: 1 },
      { unique: true, partialFilterExpression: { active: true } },
    ),
    beers.createIndex({ createdAt: -1, id: -1 }),
    beers.createIndex({ ownerId: 1, createdAt: -1 }),
    requests.createIndex({ beerId: 1, requesterId: 1 }),
    requests.createIndex({ requesterId: 1, createdAt: -1 }),
    requests.createIndex({ createdAt: 1 }),
    requests.createIndex({ ownerId: 1, createdAt: -1 }),
    requests.createIndex({ status: 1, fulfilledAt: 1, reminderSentAt: 1 }),
    reviews.createIndex({ requestId: 1 }, { unique: true }),
    reviews.createIndex({ beerId: 1, createdAt: -1 }),
    reviews.createIndex({ reviewerId: 1, requestId: 1 }),
  ]);
  const legacy = process.env.LEGACY_U1_EMAIL?.trim().toLowerCase();
  if (legacy) {
    const old = await users.findOne({
      id: "u1",
      email: { $exists: false },
      identity: { $exists: false },
    });
    if (old) {
      if (
        !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(legacy) ||
        (await users.findOne({ email: legacy }))
      ) {
        console.error("legacy_u1_email_invalid_or_in_use");
      } else
        await users.updateOne(
          {
            _id: old._id,
            email: { $exists: false },
            identity: { $exists: false },
          },
          { $set: { email: legacy } },
        );
    }
  }
  if (config.seed) {
    const seed: Record<string, { id: string }[]> = JSON.parse(
      readFileSync(join(root, "data/seed.json"), "utf8"),
    );
    for (const name of ["users", "beers", "requests", "reviews"])
      if (await db.collection(name).findOne({})) return;
    for (const name of ["beers", "requests", "reviews", "users"])
      for (const row of seed[name])
        await db
          .collection(name)
          .updateOne({ id: row.id }, { $setOnInsert: row }, { upsert: true });
  }
}
