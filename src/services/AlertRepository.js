const { ObjectId } = require("mongodb");
const { alertsCollection } = require("./MongoDB");


function familyOf(alertType) {
  if (!alertType) return null;

  const separator = alertType.lastIndexOf("_");
  return separator === -1 ? alertType : alertType.slice(0, separator);
}

function statusOf(alertType) {
  if (!alertType) return null;

  const separator = alertType.lastIndexOf("_");
  return separator === -1 ? null : alertType.slice(separator + 1);
}

function idOrNull(value) {
  return value === null || value === undefined ? null : String(value);
}

function portOrNull(value) {
  return value === null || value === undefined ? null : Number(value);
}

function forTenant(tenantId) {
  const tenant = String(tenantId);

  function scope(extra = {}) {
    return { tenantId: tenant, ...extra };
  }

  async function create({
    roomId,
    espId,
    sensorPort,
    roomName,
    alertType,
    value,
    message,
    triggeredAt,
  }) {
    const doc = {
      tenantId: tenant,
      roomId: idOrNull(roomId),
      espId: idOrNull(espId),
      sensorPort: portOrNull(sensorPort),
      roomName: roomName ?? null,
      alertType: alertType ?? null,
      family: familyOf(alertType),
      status: statusOf(alertType),
      value: value === null || value === undefined ? null : Number(value),
      message: message ?? null,
      triggeredAt: triggeredAt ?? new Date(),
    };

    const { insertedId } = await alertsCollection().insertOne(doc);

    return { _id: insertedId, ...doc };
  }

  async function findLastAlertType({ espId, sensorPort, family }) {
    const last = await alertsCollection().findOne(
      scope({ espId: String(espId), sensorPort: Number(sensorPort), family }),
      { sort: { triggeredAt: -1 }, projection: { alertType: 1 } },
    );

    return last?.alertType ?? null;
  }

  async function findPage({
    roomId,
    espId,
    sensorPort,
    family,
    alertType,
    triggeredAt,
    sort,
    skip,
    limit,
  }) {
    const filter = scope();

    if (roomId) filter.roomId = String(roomId);
    if (espId) filter.espId = String(espId);
    if (sensorPort !== null && sensorPort !== undefined) {
      filter.sensorPort = Number(sensorPort);
    }
    if (alertType) filter.alertType = alertType;
    else if (family) filter.family = family;
    if (triggeredAt) filter.triggeredAt = triggeredAt;

    const [items, total] = await Promise.all([
      alertsCollection().find(filter).sort(sort).skip(skip).limit(limit).toArray(),
      alertsCollection().countDocuments(filter),
    ]);

    return { items, total };
  }

  async function findById(id) {
    if (!ObjectId.isValid(id)) return null;

    return alertsCollection().findOne(scope({ _id: new ObjectId(id) }));
  }

  function detachSensor({ espId, sensorPort }) {
    return alertsCollection().updateMany(
      scope({ espId: String(espId), sensorPort: Number(sensorPort) }),
      { $set: { espId: null, sensorPort: null } },
    );
  }

  function detachEsp(espId) {
    return alertsCollection().updateMany(
      scope({ espId: String(espId) }),
      { $set: { espId: null, sensorPort: null } },
    );
  }

  function deleteByRoom(roomId) {
    return alertsCollection().deleteMany(scope({ roomId: String(roomId) }));
  }

  function deleteAll() {
    return alertsCollection().deleteMany(scope());
  }

  function deleteOlderThan(date) {
    return alertsCollection().deleteMany(scope({ triggeredAt: { $lt: date } }));
  }

  return {
    create,
    findLastAlertType,
    findPage,
    findById,
    detachSensor,
    detachEsp,
    deleteByRoom,
    deleteAll,
    deleteOlderThan,
  };
}

module.exports = { forTenant, familyOf, statusOf };
