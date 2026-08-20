// Retorna o limite aplicável a um sensor: prioriza limite específico
// do sensor; se não existir, cai pro limite geral da sala.
// `db` é o client do schema do tenant da requisição (req.db).
async function getValidLimit(db, sensorId, roomId, type) {
    const limiteSensor = await db.limit.findFirst({
        where: { sensorId: BigInt(sensorId), type },
    });

    if (limiteSensor) return limiteSensor;

    return db.limit.findFirst({
        where: { roomId: BigInt(roomId), sensorId: null, type },
    });
}

// Verifica se um valor de leitura ultrapassa o limite aplicável.
// Retorna o limite violado (ou null se estiver dentro do esperado).
async function verifyLimit(db, sensorId, roomId, type, value) {
    const limite = await getValidLimit(db, sensorId, roomId, type);

    if (!limite) return null;

    const min = limite.minValue !== null ? Number(limite.minValue) : null;
    const max = limite.maxValue !== null ? Number(limite.maxValue) : null;

    const abaixoDoMinimo = min !== null && value < min;
    const acimaDoMaximo = max !== null && value > max;

    return (abaixoDoMinimo || acimaDoMaximo) ? {
        limit: limite,
        situation: abaixoDoMinimo ? "below_min" : "above_max",
        value,
    } : null;
}

module.exports = { getValidLimit, verifyLimit };
