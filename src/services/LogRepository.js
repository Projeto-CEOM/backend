const { logsCollection } = require("./MongoDB");

const VALUE_FIELDS = ["tempValue", "humValue", "co2Value"];

function numberOrNull(value) {
  if (value === null || value === undefined || value === "") return null;

  const parsed = Number(value);
  return Number.isNaN(parsed) ? null : parsed;
}

function countOf(field) {
  return { $sum: { $cond: [{ $ne: [`$${field}`, null] }, 1, 0] } };
}

function statsOf(prefix, field) {
  return {
    [`${prefix}Count`]: countOf(field),
    [`${prefix}Sum`]: { $sum: `$${field}` },
    [`${prefix}SumSq`]: { $sum: { $multiply: [`$${field}`, `$${field}`] } },
    [`${prefix}Min`]: { $min: `$${field}` },
    [`${prefix}Max`]: { $max: `$${field}` },
    [`avg${prefix[0].toUpperCase()}${prefix.slice(1)}`]: { $avg: `$${field}` },
  };
}

function forTenant(tenantId) {
  const tenant = String(tenantId);

  function scope(extra = {}) {
    return { "meta.tenantId": tenant, ...extra };
  }

  function metaFilter({ sensorId, roomId }) {
    const filter = {};

    if (sensorId) filter["meta.sensorId"] = String(sensorId);
    if (roomId) filter["meta.roomId"] = String(roomId);

    return filter;
  }

  async function insert({ sensorId, roomId, recordedAt, ...values }) {
    const doc = {
      recordedAt: recordedAt ?? new Date(),
      meta: {
        tenantId: tenant,
        sensorId: String(sensorId),
        roomId: roomId === null || roomId === undefined ? null : String(roomId),
      },
    };

    for (const field of VALUE_FIELDS) {
      doc[field] = numberOrNull(values[field]);
    }

    const { insertedId } = await logsCollection().insertOne(doc);

    return { _id: insertedId, ...doc };
  }

  async function findPage({ sensorId, roomId, recordedAt, sort, skip, limit }) {
    const filter = scope(metaFilter({ sensorId, roomId }));

    if (recordedAt) filter.recordedAt = recordedAt;

    const [items, total] = await Promise.all([
      logsCollection().find(filter).sort(sort).skip(skip).limit(limit).toArray(),
      logsCollection().countDocuments(filter),
    ]);

    return { items, total };
  }

  async function summary({ from, to, sensorId, roomId, unit, timezone }) {
    const pipeline = [
      {
        $match: scope({
          ...metaFilter({ sensorId, roomId }),
          recordedAt: { $gte: from, $lt: to },
        }),
      },
      {
        $group: {
          _id: {
            sensorId: "$meta.sensorId",
            roomId: "$meta.roomId",
            periodStart: {
              $dateTrunc: { date: "$recordedAt", unit, timezone },
            },
          },
          ...statsOf("temp", "tempValue"),
          ...statsOf("hum", "humValue"),
        },
      },
      { $sort: { "_id.periodStart": 1, "_id.sensorId": 1 } },
    ];

    return logsCollection().aggregate(pipeline).toArray();
  }

  function deleteBySensor(sensorId) {
    return logsCollection().deleteMany(scope({ "meta.sensorId": String(sensorId) }));
  }

  function deleteByRoom(roomId) {
    return logsCollection().deleteMany(scope({ "meta.roomId": String(roomId) }));
  }

  function deleteAll() {
    return logsCollection().deleteMany(scope());
  }

  function deleteOlderThan(date) {
    return logsCollection().deleteMany(scope({ recordedAt: { $lt: date } }));
  }

  return {
    insert,
    findPage,
    summary,
    deleteBySensor,
    deleteByRoom,
    deleteAll,
    deleteOlderThan,
  };
}

module.exports = { forTenant, VALUE_FIELDS };
