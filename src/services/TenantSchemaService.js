const fs = require("fs");
const path = require("path");
const { getDdlPool } = require("./ConnectDB");
const { isValidSlug } = require("../utils/tenantSlug");

const MIGRATIONS_DIR = path.join(
  __dirname,
  "..",
  "..",
  "prisma",
  "tenant-migrations",
);

const MIGRATIONS_TABLE = "_tenant_migrations";

function listMigrationFiles() {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith(".sql"))
    .sort();
}

function assertSlug(schema) {
  if (!isValidSlug(schema)) {
    throw new Error(`Schema de tenant inválido: ${schema}`);
  }
}

// Roda `fn` numa conexão com o search_path fixado no schema do tenant.
// O search_path é resetado no fim para não contaminar a conexão no pool.
async function withSchema(schema, fn) {
  assertSlug(schema);

  const client = await getDdlPool().connect();

  try {
    await client.query(`SET search_path TO "${schema}"`);
    return await fn(client);
  } finally {
    await client.query("RESET search_path").catch(() => {});
    client.release();
  }
}

async function schemaExists(schema) {
  assertSlug(schema);

  const { rows } = await getDdlPool().query(
    "SELECT 1 FROM information_schema.schemata WHERE schema_name = $1",
    [schema],
  );

  return rows.length > 0;
}

async function createSchema(schema) {
  assertSlug(schema);
  await getDdlPool().query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
}

// Aplica os .sql pendentes de prisma/tenant-migrations, um por transação,
// registrando o que já rodou em <schema>._tenant_migrations. Idempotente.
async function applyMigrations(schema) {
  return withSchema(schema, async (client) => {
    await client.query(`
      CREATE TABLE IF NOT EXISTS "${MIGRATIONS_TABLE}" (
        "name" VARCHAR(255) PRIMARY KEY,
        "applied_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const { rows } = await client.query(
      `SELECT "name" FROM "${MIGRATIONS_TABLE}"`,
    );
    const applied = new Set(rows.map((row) => row.name));

    const executed = [];

    for (const file of listMigrationFiles()) {
      if (applied.has(file)) continue;

      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");

      await client.query("BEGIN");

      try {
        await client.query(sql);
        await client.query(
          `INSERT INTO "${MIGRATIONS_TABLE}" ("name") VALUES ($1)`,
          [file],
        );
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw new Error(
          `Falha na migration ${file} do tenant ${schema}: ${err.message}`,
        );
      }

      executed.push(file);
    }

    return executed;
  });
}

// Cria o schema (se não existir) e deixa ele na última versão do datamodel.
async function provisionSchema(schema) {
  await createSchema(schema);
  return applyMigrations(schema);
}

async function dropSchema(schema) {
  assertSlug(schema);
  await getDdlPool().query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
}

module.exports = {
  MIGRATIONS_DIR,
  listMigrationFiles,
  schemaExists,
  createSchema,
  applyMigrations,
  provisionSchema,
  dropSchema,
};
