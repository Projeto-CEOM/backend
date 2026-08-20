const { PrismaClient } = require("@prisma/client");
const { PrismaPg } = require("@prisma/adapter-pg");
const { Pool } = require("pg");

// Client do schema public: só tenants e usuários.
const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

// Pool cru usado para DDL (CREATE SCHEMA, criação das tabelas do tenant).
// O `pg` aceita múltiplos statements por query no protocolo simples, o que o
// Prisma não faz — por isso o DDL não passa pelo $executeRaw.
let ddlPool = null;

function getDdlPool() {
  if (!ddlPool) {
    ddlPool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  }

  return ddlPool;
}

const MAX_CONNECT_ATTEMPTS = 3;
const RETRY_DELAY_MS = 3000;

async function connectDB(attempt = 1) {
    try {
        await prisma.$connect();
        console.log("Conectado ao banco de dados");
    } catch (err) {
        console.error(
            `Erro ao conectar no banco (tentativa ${attempt}/${MAX_CONNECT_ATTEMPTS}):`,
            err.message,
        );

        if (attempt >= MAX_CONNECT_ATTEMPTS) {
            process.exit(1);
        }

        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
        return connectDB(attempt + 1);
    }
}

module.exports = { prisma, connectDB, getDdlPool };
