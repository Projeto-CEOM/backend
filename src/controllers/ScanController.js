const { handleError } = require("../utils/handleError");
const { toBigInt } = require("../utils/parseQuery");
const ScanState = require("../services/ScanState");

function parseEspId(req, res) {
  const espId = toBigInt(req.params.espId ?? req.params.id);
  if (espId === null) {
    res.status(400).json({ error: "espId inválido" });
    return null;
  }
  return espId;
}

async function request(req, res) {
  try {
    const espId = parseEspId(req, res);
    if (espId === null) return;

    const esp = await req.db.esp.findUnique({ where: { id: espId } });
    if (!esp) return res.status(404).json({ error: "ESP não encontrado" });

    const state = ScanState.get(req.tenant.id, espId);
    const busySensor = await req.db.sensor.findFirst({
      where: { espId, status: "PROCURANDO" },
    });
    if (state?.status === "PEDIDO" || busySensor) {
      return res.status(409).json({ error: "ESP ocupado" });
    }

    ScanState.request(req.tenant.id, espId);
    res.status(202).json({ status: "PEDIDO" });
  } catch (err) {
    return handleError(res, err);
  }
}

async function status(req, res) {
  try {
    const espId = parseEspId(req, res);
    if (espId === null) return;

    const state = ScanState.get(req.tenant.id, espId);
    res.json(state ? { status: state.status, found: state.found } : { status: null, found: [] });
  } catch (err) {
    return handleError(res, err);
  }
}

async function clear(req, res) {
  try {
    const espId = parseEspId(req, res);
    if (espId === null) return;

    ScanState.clear(req.tenant.id, espId);
    res.json({ status: null });
  } catch (err) {
    return handleError(res, err);
  }
}

async function resultado(req, res) {
  try {
    const espId = parseEspId(req, res);
    if (espId === null) return;

    const state = ScanState.get(req.tenant.id, espId);
    if (!state || state.status !== "PEDIDO") {
      return res.status(409).json({ error: "Nenhum scan pedido" });
    }

    const { enderecos } = req.body;
    if (
      !Array.isArray(enderecos) ||
      !enderecos.every((a) => Number.isInteger(a) && a >= 1 && a <= 247)
    ) {
      return res.status(400).json({ error: "enderecos deve ser uma lista de inteiros de 1 a 247" });
    }

    const esp = await req.db.esp.findUnique({ where: { id: espId } });
    if (!esp) return res.status(404).json({ error: "ESP não encontrado" });

    const existing = await req.db.sensor.findMany({
      where: { espId },
      select: { port: true },
    });
    const known = new Set(existing.map((s) => s.port));
    const novos = [...new Set(enderecos)].filter((a) => a >= 2 && !known.has(a));

    if (novos.length > 0) {
      await req.db.sensor.createMany({
        data: novos.map((port) => ({
          espId,
          port,
          roomId: esp.roomId,
          status: "ATIVO",
        })),
        skipDuplicates: true,
      });
      ScanState.finish(req.tenant.id, espId, "CONCLUIDO", novos);
    } else if (enderecos.includes(1) && !known.has(1)) {
      ScanState.finish(req.tenant.id, espId, "ACHOU_1");
    } else {
      ScanState.finish(req.tenant.id, espId, "NADA");
    }

    res.json(ScanState.get(req.tenant.id, espId));
  } catch (err) {
    return handleError(res, err);
  }
}

module.exports = { request, status, clear, resultado };