const pendingVerifications = new Map(); // userId (BigInt) -> { code, expiresAt }
const CODE_TTL_MINUTES = 10;

function generateCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function createVerification(userId) {
  const code = generateCode();
  pendingVerifications.set(userId, {
    code,
    expiresAt: Date.now() + CODE_TTL_MINUTES * 60 * 1000,
  });
  return code;
}

function findUserIdByCode(code) {
  const now = Date.now();
  for (const [userId, entry] of pendingVerifications.entries()) {
    if (entry.expiresAt < now) {
      pendingVerifications.delete(userId);
      continue;
    }
    if (entry.code === code) return userId;
  }
  return null;
}

function clearVerification(userId) {
  pendingVerifications.delete(userId);
}

module.exports = { createVerification, findUserIdByCode, clearVerification, CODE_TTL_MINUTES };