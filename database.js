const { MongoClient } = require('mongodb');
const seed = require('./data/seed.json');

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017';
const MONGODB_DB = process.env.MONGODB_DB || 'probier_mein_bier';

let client;
let database;

async function connectDatabase() {
  client = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  await client.connect();
  database = client.db(MONGODB_DB);

  await Promise.all([
    database.collection('users').createIndex({ id: 1 }, { unique: true }),
    database.collection('beers').createIndex({ id: 1 }, { unique: true }),
    database.collection('requests').createIndex({ id: 1 }, { unique: true }),
    database.collection('reviews').createIndex({ id: 1 }, { unique: true }),
    database.collection('requests').createIndex({ beerId: 1, requesterId: 1 }),
    database.collection('reviews').createIndex({ requestId: 1 }, { unique: true })
  ]);

  await seedIfEmpty();
  return database;
}

async function seedIfEmpty() {
  const userCount = await database.collection('users').countDocuments();
  if (userCount > 0) return;

  await Promise.all([
    database.collection('users').insertMany(seed.users),
    database.collection('beers').insertMany(seed.beers),
    database.collection('requests').insertMany(seed.requests),
    seed.reviews.length ? database.collection('reviews').insertMany(seed.reviews) : Promise.resolve()
  ]);

  console.log('MongoDB war leer – Demo-Daten wurden angelegt.');
}

function collection(name) {
  if (!database) throw new Error('MongoDB ist noch nicht verbunden.');
  return database.collection(name);
}

async function snapshot() {
  const [users, beers, requests, reviews] = await Promise.all([
    collection('users').find({}, { projection: { _id: 0 } }).toArray(),
    collection('beers').find({}, { projection: { _id: 0 } }).sort({ createdAt: -1 }).toArray(),
    collection('requests').find({}, { projection: { _id: 0 } }).sort({ createdAt: -1 }).toArray(),
    collection('reviews').find({}, { projection: { _id: 0 } }).sort({ createdAt: -1 }).toArray()
  ]);
  return { users, beers, requests, reviews };
}

async function closeDatabase() {
  if (client) await client.close();
}

module.exports = {
  connectDatabase,
  closeDatabase,
  collection,
  snapshot,
  config: { MONGODB_URI, MONGODB_DB }
};
