const states = new Map();
const keyOf = (tenantId, espId) => `${tenantId}:${espId}`;
const get = (tenantId, espId) => states.get(keyOf(tenantId, espId)) ?? null;

const view = (s) =>
  s ? { status: s.status, de: s.de, para: s.para, motivo: s.motivo } : { status: "NENHUMA" };

function set(tenantId, espId, patch) {
  const s = { ...get(tenantId, espId), ...patch };
  states.set(keyOf(tenantId, espId), s);
  return view(s);
}

exports.pedidoPendente = (tenantId, espId) => {
  const s = get(tenantId, espId);
  return s?.status === "PEDIDO" ? { de: s.de, para: s.para } : null;
};

exports.request = (req, res) => {
  const de = Number(req.body?.de);
  const para = Number(req.body?.para);
  if (!Number.isInteger(de) || !Number.isInteger(para) || de < 1 || de > 247 || para < 2 || para > 247 || de === para) {
    return res.status(400).json({ error: "de/para inválidos" });
  }
  if (get(req.tenant.id, req.params.id)?.status === "PEDIDO") {
    return res.status(409).json({ error: "Já existe um pedido de troca aguardando o ESP" });
  }
  res.status(202).json(set(req.tenant.id, req.params.id, { status: "PEDIDO", de, para, motivo: null }));
};

exports.status = (req, res) => res.json(view(get(req.tenant.id, req.params.id)));

exports.clear = (req, res) => {
  states.delete(keyOf(req.tenant.id, req.params.id));
  res.json({ message: "Troca limpa" });
};

exports.resultado = (req, res) => {
  if (get(req.tenant.id, req.params.espId)?.status !== "PEDIDO") {
    return res.status(404).json({ error: "Nenhum pedido de troca pendente" });
  }

  const { ok, motivo } = req.body ?? {};
  let patch;
  if (ok === true) patch = { status: "CONCLUIDO", motivo: null };
  else if (ok === false) patch = { status: "FALHOU", motivo: motivo ?? "ERRO" };
  else return res.status(400).json({ error: "body inválido" });

  res.json(set(req.tenant.id, req.params.espId, patch));
};