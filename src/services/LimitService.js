// Retorna o limite aplicável a um sensor: prioriza o limite do sensor
// (espId + sensorPort); sem ele, cai no limite do ESP (sensorPort nulo) e,
// por último, no limite geral da sala (espId nulo).
// `db` é o client do schema do tenant da requisição (req.db).
async function getValidLimit(db, sensor, type) {
    const limiteSensor = await db.limit.findFirst({
        where: { espId: sensor.espId, sensorPort: sensor.port, type },
    });

    if (limiteSensor) return limiteSensor;

    const limiteEsp = await db.limit.findFirst({
        where: { espId: sensor.espId, sensorPort: null, type },
    });

    if (limiteEsp) return limiteEsp;

    if (!sensor.roomId) return null;

    return db.limit.findFirst({
        where: { roomId: BigInt(sensor.roomId), espId: null, type },
    });
}

// Verifica se um valor de leitura ultrapassa o limite aplicável.
// Retorna o limite violado (ou null se estiver dentro do esperado).
async function verifyLimit(db, sensor, type, value) {
    const limite = await getValidLimit(db, sensor, type);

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
