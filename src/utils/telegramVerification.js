const crypto = require("crypto");

const pendingVerifications = new Map();
const pendingPhones = new Map(); // 👈 NOVO: Guarda telegramId -> userId

function generateVerificationCode(userId) {
  const token = crypto.randomBytes(8).toString("hex");

  pendingVerifications.set(token, {
    userId: userId.toString(),
    expiresAt: Date.now() + 10 * 60 * 1000,
  });

  return token;
}

function consumeVerificationToken(token) {
  const data = pendingVerifications.get(token);
  if (!data) return null;

  if (Date.now() > data.expiresAt) {
    pendingVerifications.delete(token);
    return null;
  }

  pendingVerifications.delete(token);
  return data.userId;
}

// 👈 NOVAS FUNÇÕES:
function setPendingPhoneUserId(telegramId, userId) {
  pendingPhones.set(telegramId.toString(), {
    userId: userId.toString(),
    expiresAt: Date.now() + 10 * 60 * 1000,
  });
}

function consumePendingPhoneUserId(telegramId) {
  const data = pendingPhones.get(telegramId.toString());
  if (!data) return null;

  if (Date.now() > data.expiresAt) {
    pendingPhones.delete(telegramId.toString());
    return null;
  }

  pendingPhones.delete(telegramId.toString());
  return data.userId;
}

module.exports = {
  generateVerificationCode,
  consumeVerificationToken,
  setPendingPhoneUserId,
  consumePendingPhoneUserId,
};