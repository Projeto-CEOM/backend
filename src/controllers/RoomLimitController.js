const { prisma } = require("../services/connectDB");

async function create(req, res) {
    try {
        const { name, description, limits } = req.body;


        const room = await prisma.room.create({
            data: {
                name,
                description,
                limits: {
                    create: (limits ?? []).map((l) => ({
                        sensorId: l.sensor_id ? BigInt(l.sensor_id) : null,
                        type: l.type,
                        minValue: l.min_value,
                        maxValue: l.max_value,
                    })),
                },
            },
            include: { limits: true },
        });

        res.status(201).json({
            ...room,
            id: room.id.toString(),
            limits: room.limits.map((l) => ({
                ...l,
                id: l.id.toString(),
                roomId: l.roomId.toString(),
                sensorId: l.sensorId ? l.sensorId.toString() : null,
            })),
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
}

module.exports = { create };