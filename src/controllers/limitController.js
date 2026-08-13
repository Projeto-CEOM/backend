const { prisma } = require("../services/connectDB");

function serialize(limit) {
    return {
        ...limit,
        id: limit.id.toString(),
        roomId: limit.roomId.toString(),
        sensorId: limit.sensorId ? limit.sensorId.toString() : null,
    };
}

async function create(req, res) {
    try {
        const { room_id, sensor_id, type, min_value, max_value } = req.body;

        const limit = await prisma.limit.create({
            data: {
                roomId: BigInt(room_id),
                sensorId: sensor_id ? BigInt(sensor_id) : null,
                type,
                minValue: min_value,
                maxValue: max_value,
            },
        });

        res.status(201).json(serialize(limit));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
}

async function findAll(req, res) {
    try {
        const limits = await prisma.limit.findMany();
        res.json(limits.map(serialize));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
}

async function findById(req, res) {
    try {
        const { id } = req.params;

        const limit = await prisma.limit.findUnique({
            where: { id: BigInt(id) },
        });

        if (!limit) {
            return res.status(404).json({ error: "Limite não encontrado" });
        }

        res.json(serialize(limit));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
}

async function findByRoom(req, res) {
    try {
        const { room_id } = req.params;

        const limits = await prisma.limit.findMany({
            where: { roomId: BigInt(room_id) },
        });

        res.json(limits.map(serialize));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
}

async function update(req, res) {
    try {
        const { id } = req.params;
        const { sensor_id, type, min_value, max_value } = req.body;

        const limit = await prisma.limit.update({
            where: { id: BigInt(id) },
            data: {
                sensorId: sensor_id !== undefined ? (sensor_id ? BigInt(sensor_id) : null) : undefined,
                type,
                minValue: min_value,
                maxValue: max_value,
            },
        });

        res.json(serialize(limit));
    } catch (err) {
        if (err.code === "P2025") {
            return res.status(404).json({ error: "Limite não encontrado" });
        }
        res.status(500).json({ error: err.message });
    }
}

async function remove(req, res) {
    try {
        const { id } = req.params;

        await prisma.limit.delete({ where: { id: BigInt(id) } });

        res.status(204).send();
    } catch (err) {
        if (err.code === "P2025") {
            return res.status(404).json({ error: "Limite não encontrado" });
        }
        res.status(500).json({ error: err.message });
    }
}

module.exports = { create, findAll, findById, findByRoom, update, remove };