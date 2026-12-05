const TIMEOUT_MS = 2 * 60 * 1000;
const states = new Map();

const key = (tenantId, espId) => `${tenantId}:${espId}`;

function get(tenantId, espId) {
  const s = states.get(key(tenantId, espId));
  if (!s) return null;
  if (s.status === "PEDIDO" && Date.now() - s.requestedAt > TIMEOUT_MS) {
    s.status = "NADA";
  }
  return s;
}

function request(tenantId, espId) {
  states.set(key(tenantId, espId), { status: "PEDIDO", requestedAt: Date.now(), found: [] });
}

function finish(tenantId, espId, status, found = []) {
  states.set(key(tenantId, espId), { status, requestedAt: Date.now(), found });
}

function clear(tenantId, espId) {
  states.delete(key(tenantId, espId));
}

module.exports = { get, request, finish, clear };