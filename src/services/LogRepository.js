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

  function metaFilter({ espId, sensorPort, roomId }) {
    const filter = {};

    if (espId) filter["meta.espId"] = String(espId);
    if (sensorPort !== null && sensorPort !== undefined) {
      filter["meta.sensorPort"] = Number(sensorPort);
    }
    if (roomId) filter["meta.roomId"] = String(roomId);

    return filter;
  }

  async function insert({ espId, sensorPort, roomId, recordedAt, ...values }) {
    const doc = {
      recordedAt: recordedAt ?? new Date(),
      meta: {
        tenantId: tenant,
        espId: String(espId),
        sensorPort: Number(sensorPort),
        roomId: roomId === null || roomId === undefined ? null : String(roomId),
      },
    };

    for (const field of VALUE_FIELDS) {
      doc[field] = numberOrNull(values[field]);
    }

    const { insertedId } = await logsCollection().insertOne(doc);

    return { _id: insertedId, ...doc };
  }

  async function findPage({
    espId,
    sensorPort,
    roomId,
    recordedAt,
    sort,
    skip,
    limit,
  }) {
    const filter = scope(metaFilter({ espId, sensorPort, roomId }));

    if (recordedAt) filter.recordedAt = recordedAt;

    const [items, total] = await Promise.all([
      logsCollection().find(filter).sort(sort).skip(skip).limit(limit).toArray(),
      logsCollection().countDocuments(filter),
    ]);

    return { items, total };
  }

  async function summary({
    from,
    to,
    espId,
    sensorPort,
    roomId,
    unit,
    timezone,
  }) {
    const pipeline = [
      {
        $match: scope({
          ...metaFilter({ espId, sensorPort, roomId }),
          recordedAt: { $gte: from, $lt: to },
        }),
      },
      {
        $group: {
          _id: {
            espId: "$meta.espId",
            sensorPort: "$meta.sensorPort",
            roomId: "$meta.roomId",
            periodStart: {
              $dateTrunc: { date: "$recordedAt", unit, timezone },
            },
          },
          ...statsOf("temp", "tempValue"),
          ...statsOf("hum", "humValue"),
        },
      },
      {
        $sort: {
          "_id.periodStart": 1,
          "_id.espId": 1,
          "_id.sensorPort": 1,
        },
      },
    ];

    return logsCollection().aggregate(pipeline).toArray();
  }

  function deleteBySensor({ espId, sensorPort }) {
    return logsCollection().deleteMany(
      scope({ "meta.espId": String(espId), "meta.sensorPort": Number(sensorPort) }),
    );
  }

  function deleteByEsp(espId) {
    return logsCollection().deleteMany(scope({ "meta.espId": String(espId) }));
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
    deleteByEsp,
    deleteByRoom,
    deleteAll,
    deleteOlderThan,
  };
}

module.exports = { forTenant, VALUE_FIELDS };
