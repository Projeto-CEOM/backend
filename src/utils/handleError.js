const PRISMA_CONNECTION_CODES = [
  "P1000",
  "P1001",
  "P1002",
  "P1008",
  "P1010",
  "P1017",
];

const DRIVER_CONNECTION_CODES = [
  "ECONNREFUSED",
  "ECONNRESET",
  "ENOTFOUND",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "EPIPE",
];

const MONGO_CONNECTION_ERRORS = [
  "MongoServerSelectionError",
  "MongoNetworkError",
  "MongoNetworkTimeoutError",
  "MongoNotConnectedError",
  "MongoTopologyClosedError",
];

const CONNECTION_MESSAGES =
  /can't reach database server|server has closed the connection|connection terminated|connection refused|getaddrinfo|econnrefused/i;

function isDatabaseUnreachable(err) {
  let current = err;

  for (let depth = 0; current && depth < 5; depth++) {
    if (PRISMA_CONNECTION_CODES.includes(current.code)) return true;
    if (DRIVER_CONNECTION_CODES.includes(current.code)) return true;
    if (current.name === "PrismaClientInitializationError") return true;
    if (MONGO_CONNECTION_ERRORS.includes(current.name)) return true;
    if (
      typeof current.message === "string" &&
      CONNECTION_MESSAGES.test(current.message)
    ) {
      return true;
    }
    current = current.cause;
  }

  return false;
}

function handleError(res, err) {
  if (isDatabaseUnreachable(err)) {
    console.error("Banco inacessível:", err.message);
    return res.status(500).json({ error: "Can't reach database" });
  }

  return res.status(500).json({ error: err.message });
}

module.exports = { handleError, isDatabaseUnreachable };
