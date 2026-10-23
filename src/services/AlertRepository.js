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

function forTenant(tenantId) {
  const tenant = String(tenantId);

  function scope(extra = {}) {
    return { tenantId: tenant, ...extra };
  }

  async function create({
    roomId,
    sensorId,
    roomName,
    sensorIdentifier,
    alertType,
    value,
    message,
    triggeredAt,
  }) {
    const doc = {
      tenantId: tenant,
      roomId: roomId === null || roomId === undefined ? null : String(roomId),
      sensorId: sensorId === null || sensorId === undefined ? null : String(sensorId),
      roomName: roomName ?? null,
      sensorIdentifier: sensorIdentifier ?? null,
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

  async function findLastAlertType({ sensorId, family }) {
    const last = await alertsCollection().findOne(
      scope({ sensorId: String(sensorId), family }),
      { sort: { triggeredAt: -1 }, projection: { alertType: 1 } },
    );

    return last?.alertType ?? null;
  }

  async function findPage({
    roomId,
    sensorId,
    family,
    alertType,
    triggeredAt,
    sort,
    skip,
    limit,
  }) {
    const filter = scope();

    if (roomId) filter.roomId = String(roomId);
    if (sensorId) filter.sensorId = String(sensorId);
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

  function detachSensor(sensorId) {
    return alertsCollection().updateMany(
      scope({ sensorId: String(sensorId) }),
      { $set: { sensorId: null } },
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
    deleteByRoom,
    deleteAll,
    deleteOlderThan,
  };
}

module.exports = { forTenant, familyOf, statusOf };
