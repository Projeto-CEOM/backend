const { MongoClient } = require("mongodb");

const DEFAULT_DB = "ceom";
const LOGS = "logs";
const ALERTS = "alerts";

let client = null;
let db = null;

function timeseriesEnabled() {
  return String(process.env.MONGO_TIMESERIES ?? "true").toLowerCase() !== "false";
}

function ttlSeconds() {
  const days = Number(process.env.MONGO_LOGS_TTL_DAYS);

  if (!Number.isFinite(days) || days <= 0) return null;

  return Math.floor(days * 86400);
}

function getDb() {
  if (!db) {
    throw new Error("Mongo não conectado: chame connectMongo() no boot");
  }

  return db;
}

function logsCollection() {
  return getDb().collection(LOGS);
}

function alertsCollection() {
  return getDb().collection(ALERTS);
}

const MAX_CONNECT_ATTEMPTS = 3;
const RETRY_DELAY_MS = 3000;

async function connectMongo(attempt = 1) {
  const url = process.env.MONGODB_URL;

  if (!url) {
    console.error("MONGODB_URL não definida no .env");
    process.exit(1);
  }

  try {
    client = new MongoClient(url, {
      maxPoolSize: Number(process.env.MONGO_POOL_MAX) || 10,
    });

    await client.connect();
    db = client.db(process.env.MONGODB_DB || DEFAULT_DB);

    await db.command({ ping: 1 });

    console.log(`Conectado ao Mongo (${db.databaseName})`);
    return db;
  } catch (err) {
    console.error(
      `Erro ao conectar no Mongo (tentativa ${attempt}/${MAX_CONNECT_ATTEMPTS}):`,
      err.message,
    );

    if (attempt >= MAX_CONNECT_ATTEMPTS) {
      process.exit(1);
    }

    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    return connectMongo(attempt + 1);
  }
}

async function collectionExists(name) {
  const found = await getDb().listCollections({ name }, { nameOnly: true }).toArray();

  return found.length > 0;
}

async function ensureLogs() {
  if (await collectionExists(LOGS)) return;

  const ttl = ttlSeconds();

  const options = timeseriesEnabled()
    ? {
        timeseries: {
          timeField: "recordedAt",
          metaField: "meta",
          granularity: "minutes",
        },
        ...(ttl && { expireAfterSeconds: ttl }),
      }
    : {};

  await getDb().createCollection(LOGS, options);
  console.log(
    `Collection "${LOGS}" criada${timeseriesEnabled() ? " (time series)" : ""}` +
      `${ttl ? ` com TTL de ${process.env.MONGO_LOGS_TTL_DAYS} dias` : ""}`,
  );
}

async function ensureAlerts() {
  if (await collectionExists(ALERTS)) return;

  await getDb().createCollection(ALERTS);
  console.log(`Collection "${ALERTS}" criada`);
}

async function ensureIndexes() {
  await logsCollection().createIndexes([
    {
      key: {
        "meta.tenantId": 1,
        "meta.espId": 1,
        "meta.sensorPort": 1,
        recordedAt: -1,
      },
      name: "logs_tenant_esp_port_time",
    },
    {
      key: { "meta.tenantId": 1, "meta.roomId": 1, recordedAt: -1 },
      name: "logs_tenant_room_time",
    },
  ]);

  await alertsCollection().createIndexes([
    { key: { tenantId: 1, triggeredAt: -1 }, name: "alerts_tenant_time" },
    {
      // Serve o findLastAlertType do AlertService (sensor + família, mais recente).
      key: { tenantId: 1, espId: 1, sensorPort: 1, family: 1, triggeredAt: -1 },
      name: "alerts_tenant_esp_port_family_time",
    },
    {
      key: { tenantId: 1, roomId: 1, triggeredAt: -1 },
      name: "alerts_tenant_room_time",
    },
    {
      key: { tenantId: 1, alertType: 1, triggeredAt: -1 },
      name: "alerts_tenant_type_time",
    },
  ]);
}

async function ensureCollections() {
  await ensureLogs();
  await ensureAlerts();
  await ensureIndexes();
}

async function disconnectMongo() {
  if (!client) return;

  await client.close();
  client = null;
  db = null;
}

module.exports = {
  connectMongo,
  disconnectMongo,
  ensureCollections,
  getDb,
  logsCollection,
  alertsCollection,
  LOGS,
  ALERTS,
};
