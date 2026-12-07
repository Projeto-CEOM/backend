const { handleError } = require("../utils/handleError");
const ScanState = require("../services/ScanState");
const { pedidoPendente } = require("./ChangeController");
const { toBigInt, toPort } = require("../utils/parseQuery");


async function config(req, res) {
  try {
    const espId = toBigInt(req.params.espId);
    if (espId === null) return res.status(400).json({ error: "espId inválido" });

    const esp = await req.db.esp.findUnique({ where: { id: espId } });
    if (!esp) return res.status(404).json({ error: "ESP não encontrado" });

    const sensors = await req.db.sensor.findMany({
      where: { espId },
      select: { port: true, enabled: true, status: true },
      orderBy: { port: "asc" },
    });
    res.json({ sensores: sensors });
  } catch (err) {
    return handleError(res, err);
  }
}

async function pendentes(req, res) {
  try {
    const espId = toBigInt(req.params.espId);
    if (espId === null) return res.status(400).json({ error: "espId inválido" });

    const rows = await req.db.sensor.findMany({
      where: { espId, status: "PROCURANDO" },
      select: { port: true },
      orderBy: { port: "asc" },
    });
    res.json({
      pendentes: rows.map((s) => s.port),
      scan: ScanState.get(req.tenant.id, espId)?.status === "PEDIDO",
      troca: pedidoPendente(req.tenant.id, espId),
    });
  } catch (err) {
    return handleError(res, err);
  }
}

async function resultado(req, res) {
  try {
    const espId = toBigInt(req.params.espId);
    if (espId === null) return res.status(400).json({ error: "espId inválido" });

    const port = toPort(req.params.port);
    if (port === null) return res.status(400).json({ error: "port inválida" });

    if (typeof req.body.ok !== "boolean") {
      return res.status(400).json({ error: "ok deve ser booleano" });
    }

    const status = req.body.ok ? "ATIVO" : "FALHOU";
    const { count } = await req.db.sensor.updateMany({
      where: { espId, port, status: "PROCURANDO" },
      data: { status },
    });

    if (count === 0) {
      return res.status(404).json({ error: "Nenhum cadastro pendente nessa porta" });
    }
    res.json({ espId: espId.toString(), port, status });
  } catch (err) {
    return handleError(res, err);
  }
}

module.exports = { config, pendentes, resultado };