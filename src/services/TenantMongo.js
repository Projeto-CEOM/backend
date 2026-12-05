const logRepository = require("./LogRepository");
const alertRepository = require("./AlertRepository");

function forTenant(tenantId) {
  return {
    logs: logRepository.forTenant(tenantId),
    alerts: alertRepository.forTenant(tenantId),
  };
}

module.exports = { forTenant };
