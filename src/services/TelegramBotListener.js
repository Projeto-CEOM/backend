const { Telegraf, Markup } = require("telegraf");
const {
  consumeVerificationToken,
  setPendingPhoneUserId,
  consumePendingPhoneUserId,
} = require("../utils/telegramVerification");
const { prisma } = require("./ConnectDB");

async function initTelegramBotListener() {
  console.log("--------------------------------------------------");
  console.log("🚀 [BOT INIT] Iniciando script do Telegram Listener...");

  const token = process.env.TELEGRAM_BOT_TOKEN;

  if (!token) {
    console.warn("⚠️ [BOT INIT] TELEGRAM_BOT_TOKEN não configurado no .env. Listener cancelado.");
    return;
  }

  const bot = new Telegraf(token);

  bot.catch((err, ctx) => {
    console.error(`❌ [BOT ERROR GLOBAL] Erro no evento (${ctx.updateType}):`, err);
  });

  // 1. Recebe o /start com o token
  bot.start(async (ctx) => {
    console.log("\n==================================================");
    console.log("📩 [/start RECEBIDO]");
    console.log("🔹 Payload (Token recebido):", ctx.payload);
    console.log("🔹 Usuário do Telegram ID:", ctx.from?.id);
    console.log("==================================================");

    try {
      const tokenPayload = ctx.payload;
      const telegramId = ctx.from?.id;

      if (!tokenPayload) {
        console.log("⚠️ [/start REJEITADO] Payload/token não veio no comando.");
        return await ctx.reply("👋 Olá! Para vincular seu Telegram, acesse o sistema e clique no botão de verificação.");
      }

      console.log(`🔍 [STEP 1] Buscando token "${tokenPayload}" no cache...`);
      const userId = consumeVerificationToken(tokenPayload);
      console.log("🔑 [STEP 1 RESULT] userId retornado:", userId);

      if (!userId) {
        console.log("❌ [/start REJEITADO] Token inválido ou expirado em memória.");
        return await ctx.reply("❌ Este link de verificação é inválido ou já expirou. Gere um novo no sistema.");
      }

      // VINCULA O TELEGRAM ID AO USER ID NA MEMÓRIA
      setPendingPhoneUserId(telegramId, userId);

      console.log("📱 [STEP 2] Enviando botão para solicitação de telefone...");

      await ctx.reply(
        "👋 Quase lá! Clique no botão abaixo para confirmar seu número de telefone e concluir a vinculação.",
        Markup.keyboard([
          [Markup.button.contactRequest("📱 Confirmar Vinculação")]
        ])
        .oneTime()
        .resize()
      );

      console.log("✅ [/start CONCLUÍDO] Aguardando envio do contato pelo usuário.\n");

    } catch (err) {
      console.error("❌ [ERRO NO /START] Falha ao processar comando:", err);
      try {
        await ctx.reply("❌ Ocorreu um erro interno ao processar seu link.");
      } catch (replyErr) {
        console.error("❌ Falha crítica ao responder a mensagem de erro:", replyErr);
      }
    }
  });

  // 2. Recebe o número de telefone enviado pelo usuário
  bot.on("contact", async (ctx) => {
    console.log("\n==================================================");
    console.log("📞 [CONTATO RECEBIDO]");

    try {
      const contact = ctx.message.contact;
      const telegramId = ctx.from?.id;

      console.log("🔹 Telefone bruto recebido:", contact.phone_number);
      console.log("🔹 Telegram ID do remetente:", telegramId);

      // BUSCA O USERID GUARDADO PARA ESTE TELEGRAM ID
      const userId = consumePendingPhoneUserId(telegramId);

      console.log("🔑 [STEP 1 RESULT] userId recuperado do cache:", userId);

      if (!userId) {
        console.log("❌ [CONTATO REJEITADO] Sessão não encontrada ou expirada.");
        return await ctx.reply(
          "❌ Sua sessão de vinculação expirou. Por favor, gere um novo link no sistema.",
          Markup.removeKeyboard()
        );
      }

      const rawPhone = contact.phone_number;
      const formattedPhone = rawPhone.startsWith("+") ? rawPhone : `+${rawPhone}`;

      console.log(`⚙️ [STEP 2] Convertendo userId "${userId}" para BigInt...`);
      const parsedUserId = BigInt(userId.toString());

      console.log(`💾 [STEP 3] Tentando atualizar no Prisma (where id = ${parsedUserId}, phone = "${formattedPhone}")...`);
      
      const updatedUser = await prisma.user.update({
        where: { id: parsedUserId },
        data: {
          phone: formattedPhone,
        },
      });

      console.log("🎉 [STEP 3 RESULT] Telefone atualizado com sucesso no BD! ID:", updatedUser.id.toString());

      await ctx.reply(
        `✅ Perfil vinculado com sucesso!\n\nSeu telefone *${formattedPhone}* foi associado à sua conta.`,
        {
          parse_mode: "Markdown",
          ...Markup.removeKeyboard()
        }
      );
      console.log("✅ [CONTATO CONCLUÍDO] Vinculação por telefone finalizada com sucesso!\n");

    } catch (err) {
      console.error("❌ [ERRO NO CONTATO] Falha ao atualizar telefone no banco:", err);
      try {
        await ctx.reply(
          "❌ Erro ao vincular o telefone no banco de dados. Tente novamente.",
          Markup.removeKeyboard()
        );
      } catch (replyErr) {
        console.error("❌ Falha crítica ao responder a mensagem de erro:", replyErr);
      }
    }
  });

  try {
    console.log("🌐 Conectando com a API do Telegram (getMe)...");
    const botInfo = await bot.telegram.getMe();
    console.log(`🤖 Bot autenticado com sucesso: @${botInfo.username}`);

    bot.launch().catch((err) => {
      console.error("❌ Erro no Polling do Telegram Bot:", err.message);
    });

    console.log("🤖 ✅ Listener do Bot pronto e escutando!");
    console.log("--------------------------------------------------\n");
  } catch (err) {
    console.error("❌ Falha ao conectar na API do Telegram:", err.message);
  }

  process.once("SIGINT", () => bot.stop("SIGINT"));
  process.once("SIGTERM", () => bot.stop("SIGTERM"));
}

module.exports = { initTelegramBotListener };