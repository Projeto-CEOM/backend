# CEOM — Backend de monitoramento ambiental (multi-tenant)

Guia para agentes e devs que forem mexer neste repositório. Fonte funcional:
`Funcionalidades do sistema.pdf` (na raiz).

## 1. O que é o sistema

Plataforma de monitoramento ambiental de salas. Sensores ESP32 instalados em
cada sala enviam leituras de **temperatura, umidade e CO2**; o backend valida
cada leitura contra os **limites configurados**, registra **alertas** quando o
valor sai da faixa (e quando normaliza) e notifica os **canais/grupos do
Telegram** vinculados à sala. O front (React) consome esse backend para:

- **Aba admin** — cadastro/edição de salas, ESPs, sensores, limites (por sala,
  por ESP ou por sensor) e canais do Telegram.
- **Dashboard** — dados em tempo real, filtros de busca e alerta visual quando
  houve valor fora do limite em um período.
- **Painel gráfico** — série do dia, resumo diário (média/mediana) e tabela por hora.
- **Histórico de alertas** — listagem e filtro dos disparos.

Hierarquia do domínio: `Room` (sala) → `Esp` (placa) → `Sensor` (porta do ESP)
→ `SensorReading` (leitura). **O sensor não tem id próprio: a chave é composta
`(espId, port)`**, e leituras, limites e alertas o referenciam por
`esp_id` + `sensor_port`. `Sensor.enabled = false` faz o `POST /readings`
responder 409. `Limit` pende de sala, de ESP ou de sensor; `AlertLog` guarda o histórico
de disparos; `TelegramContact` + `RoomTelegramContact` definem quem é notificado.

**O sistema é multi-tenant por schema**: cada cliente tem um schema próprio no
Postgres com a cópia inteira das tabelas de domínio. O schema `public` guarda só
o que é global — `tenants` e `users`.

## 2. Multi-tenancy — como funciona

```
public                         empresa_x (schema do tenant)     ceom (outro tenant)
├── tenants                    ├── rooms                        ├── rooms
├── users  (tenant_id, account)├── esps, sensors                ├── sensors
└── _prisma_migrations         ├── sensor_readings              ├── ...
                               ├── ...                          └── _tenant_migrations
                               └── _tenant_migrations
```

- **Login é `usuario@tenant`** — `admin@ceom`, `joao@empresa_x`. O `account` é
  guardado inteiro (com o `@tenant`) em `users.account`, único global; `email` é
  opcional e também único. O JWT carrega `{ id, account, role, tenantId, schema }`,
  então nenhuma rota precisa dizer em qual tenant está.
- **O slug é canônico**: `POST /tenants { "schema": "Empresa X" }` normaliza para
  `empresa_x`, que é o nome do schema Postgres **e** o domínio do login.
- **Dois clients Prisma**, gerados de dois datamodels:
  - `prisma/schema.prisma` → `@prisma/client`, só `Tenant` e `User` (public).
    Usado em `src/services/ConnectDB.js` (`prisma`).
  - `prisma/tenant/schema.prisma` → `src/generated/tenant`, só domínio.
    `TenantClient.getTenantClient(schema)` devolve um client por schema
    (cacheado), passando `{ schema }` ao `PrismaPg` — é isso que fixa o
    `search_path` das queries.
- **`req.db` é o client do tenant da requisição**, montado pelo middleware
  `TenantContext`. Controller de domínio **nunca** importa `prisma`: usa `req.db`.
  Services de domínio recebem `db` como primeiro argumento.
- **Admin pode operar em outro tenant** mandando `X-Tenant: <slug>`. Qualquer
  outro papel tentando isso leva 403.
- **Dispositivo autentica por api key**: cada tenant tem `api_key`; o ESP32 manda
  `x-api-key` no `POST /readings` e o backend resolve o schema por ela.

### Papéis

| Papel | Pode |
| --- | --- |
| `admin` | tudo do tenant + `POST /tenants` (criar tenants) + cadastrar owner/editor/viewer + `X-Tenant` |
| `owner` | CRUD completo do domínio + cadastrar editor/viewer |
| `editor` | CRUD do domínio; **não** acessa `/users` |
| `viewer` | somente leitura |

Ninguém se auto-cadastra (`POST /auth/register` responde 403). **Todo admin nasce
junto com um tenant**: criar um tenant cria `admin@<slug>` com a senha de
`TENANT_ADMIN_PASSWORD` e o owner informado no payload. Esse admin pode criar
outros tenants — é assim que o sistema cresce. O primeiro de todos vem do
`npm run seed:bootstrap`.

## 3. Stack

| Camada | Escolha |
| --- | --- |
| Runtime | Node.js (CommonJS, `require`) |
| HTTP | Express 5 + CORS |
| ORM | Prisma 7 com driver adapter `@prisma/adapter-pg` |
| DDL de tenant | `pg` cru (`getDdlPool`), porque DDL multi-statement não passa pelo Prisma |
| Banco | PostgreSQL (Supabase em dev) |
| Auth | JWT (`jsonwebtoken`) + `bcrypt` |

> **Node 20.19+ / 22 é obrigatório para a CLI do Prisma 7.** Em Node 20.16 o
> `npx prisma ...` quebra com `ERR_REQUIRE_ESM` em `@prisma/dev`. O servidor em si
> roda em Node 20.16, mas `migrate`/`generate` precisam da versão maior.

## 4. Estrutura

```
Server.js                       bootstrap: dotenv -> connectDB() -> app.listen
src/App.js                      express, cors, json, monta /api
src/routes/Index.js             agregador + ordem dos middlewares (auth -> tenant)
src/controllers/                uma função por endpoint (validação + orquestração)
src/services/
  ConnectDB.js                  client do public + pool cru para DDL
  TenantClient.js               cache de PrismaClient por schema
  TenantSchemaService.js        CREATE SCHEMA + runner das tenant-migrations
  TenantService.js              criar tenant (schema + admin + owner), api key
  LimitService.js AlertService.js TelegramService.js   (recebem `db`)
src/middlewares/
  AuthMiddleware                (arquivo sem extensão) valida o JWT
  TenantContext.js              resolve o schema (JWT ou X-Tenant) -> req.db
  ApiKeyMiddleware.js           x-api-key -> req.db; `apiKeyOr(...)` compõe as duas vias
  RequireRole.js                requireRole("admin", "owner", ...)
src/utils/                      helpers puros (pagination, tenantSlug, roles, ...)
src/generated/tenant/           client Prisma do domínio (gerado, gitignored)
prisma/schema.prisma            datamodel do public
prisma/migrations/              migrations do public (prisma migrate)
prisma/tenant/schema.prisma     datamodel replicado em cada tenant
prisma/tenant-migrations/       DDL versionado dos tenants (.sql aplicados por schema)
scripts/seedBootstrap.js        cria o primeiro tenant + admin
scripts/migrateTenants.js       aplica tenant-migrations pendentes em todos os tenants
simulator/esp32Simulator.js     gerador de leituras fake (precisa de API_KEY)
MIGRATE_TO_TENANT.sql           move os dados do public para o schema de um tenant
```

## 5. Convenções de código

Siga o que já existe — o padrão é consistente entre os controllers:

- **Controller** = `async function nome(req, res)` com `try/catch`; erros caem em
  `return handleError(res, err)`.
- **Dados de domínio saem de `req.db`**, nunca do `prisma` importado. Só
  Auth/User/TenantController falam com o `prisma` do public.
- **Erros conhecidos do Prisma antes do catch genérico**: `P2002` → 409,
  `P2025` → 404. `handleError` cuida de banco inacessível (P1001 e cia) devolvendo
  `500 { error: "Can't reach database" }` em vez de vazar host e stack.
- **Validação de entrada**: `requireFields(res, req.body, ["a", "b"])` responde
  400 com `Campos obrigatórios faltando: a, b` e retorna `false`. Use
  `if (!requireFields(...)) return;`. `0` e `false` são válidos; `""` não.
- **Paginação**: toda listagem usa
  `const paging = parsePagination(res, req.query, { sortable, defaultSortBy }); if (!paging) return;`
  e responde `paginated(items, total, paging)`. Mesmo formato do `requireFields`:
  a função já respondeu 400 quando devolve `null`.
- **Serialização**: sempre converta `BigInt` → `String` e `Decimal` → `Number`
  (`decimalToNumber`, que preserva `null`) numa função `serialize()` local ao
  controller. Nunca devolva objeto do Prisma cru — `BigInt` quebra o `JSON.stringify`.
- **Query params de listagem**: `toBigInt`, `toDateRange(from, to)`
  (`src/utils/parseQuery.js`) + `parsePagination` (`src/utils/pagination.js`).
- **Mensagens de erro em português**, chave sempre `error`.
- **Sem TypeScript, sem testes automatizados** no repo hoje.

### Formato das listagens

```jsonc
GET /api/rooms?page=2&pageSize=20&sortBy=name&sortOrder=asc&q=sala
{
  "data": [ /* ... */ ],
  "meta": { "page": 2, "pageSize": 20, "total": 47, "totalPages": 3,
            "sortBy": "name", "sortOrder": "asc" }
}
```

`pageSize` tem teto de 1000; `limit` continua aceito como apelido. `sortBy` fora
da lista de campos permitidos responde 400 com os nomes válidos.

## 6. Endpoints

Base: `/api`. Tudo exige `Authorization: Bearer <token>`, menos `/health`,
`/auth/login`, `/auth/register` (403 fixo) e `POST /readings` com `x-api-key`.

| Método | Rota | Papel | Descrição |
| --- | --- | --- | --- |
| GET | `/health` | público | health check do Render; não toca no banco |
| POST | `/auth/login` | público | `{ account: "user@tenant", password }` → JWT + usuário |
| POST | `/auth/register` | — | 403: auto-cadastro desabilitado |
| GET | `/auth/me` | logado | usuário + tenant do token |
| POST | `/tenants` | admin | `{ schema, name, account, password }` → cria schema + `admin@slug` + owner |
| GET | `/tenants` | admin | listagem paginada (`q` busca nome/schema) |
| GET/PUT/DELETE | `/tenants/:id` | admin | PUT só troca `name`; DELETE exige `?confirm=<schema>` e **derruba o schema** |
| POST | `/tenants/:id/rotate-key` | admin | gera api key nova |
| POST/GET/PUT/DELETE | `/users`, `/users/:id` | admin, owner | usuários do tenant da requisição |
| POST/GET/PUT/DELETE | `/rooms`, `/rooms/:id` | leitura: todos / escrita: admin, owner, editor | salas + limites |
| POST/GET/PUT/DELETE | `/esp`, `/esp/:id` | idem | ESPs + limites do ESP; trocar `roomId` leva junto os sensores que estavam na sala antiga |
| POST/GET/PUT/DELETE | `/sensor`, `/sensor/:espId/:port` | idem | sensores; `GET /sensor/room/:roomId`; filtros `roomId`, `espId`, `enabled` |
| POST | `/readings` | `x-api-key` ou JWT que escreve | **ingestão do ESP32** |
| GET | `/readings` | todos | filtros: `espId`, `port`, `roomId`, `from`, `to` + paginação |
| GET | `/alerts`, `/alerts/:id` | todos | filtros: `roomId`, `espId`, `port`, `type`, `alertType`, `from`, `to` |
| POST/GET/PUT/DELETE | `/telegram`, `/telegram/:id` | leitura: todos / escrita: admin, owner, editor | canais |
| GET | `/telegram/room/:roomId` | todos | canais que recebem alertas da sala |
| POST | `/telegram/:id/rooms` | escrita | vincula canal ↔ sala (`{ roomId }`) |
| DELETE | `/telegram/:id/rooms/:roomId` | escrita | desvincula |

`POST /readings` recebe `{ espId, port, tempValue?, humValue?, co2Value? }`, aceita valores parciais (só temperatura, por exemplo) e responde
`201` com a leitura serializada + `alerts[]` disparados por ela.

## 7. Regra de alerta (`src/services/AlertService.js`)

1. Para cada grandeza da leitura (`temperature`, `humidity`, `co2`) busca o limite
   vigente via `LimitService.getValidLimit(db, sensor, type)`: **limite do sensor
   (`esp_id` + `sensor_port`) > limite do ESP (`sensor_port` nulo) > limite da
   sala (`esp_id` nulo)**. Sem limite cadastrado, não avalia. Ao listar limites
   "da sala", filtre `espId: null` — limites de ESP/sensor podem ter `room_id`.
2. Estado resolvido: `low` (< min), `high` (> max) ou `ok`.
3. `alert_logs.alert_type` guarda `"<tipo>_<estado>"` — ex.: `temperature_high`,
   `humidity_low`, `co2_ok`. Filtrar por família = `startsWith: "temperature_"`.
4. **Só grava quando o estado muda** em relação ao último log daquele sensor+tipo.
   Leitura fora do limite repetida não gera alerta novo; a volta à faixa gera o
   log de normalização (`_ok`), atendendo aos dois gatilhos do PDF.
5. Cada alerta criado dispara `TelegramService.notifyRoom(db, roomId, message)`.
6. **Sensor sem sala não gera alerta** — `alert_logs.room_id` é `NOT NULL`.

Falha na avaliação de alertas **não** derruba o `POST /readings`: a leitura já foi
gravada e o dispositivo não deve reenviar/duplicar. O erro só é logado.

## 8. Telegram

`TelegramService` usa a Bot API (`sendMessage`) com `fetch` nativo, timeout de 5s.
Sem `TELEGRAM_BOT_TOKEN` no `.env` o envio é pulado silenciosamente (o alerta
continua sendo gravado). Envio é best-effort: falha em um canal não interrompe os
demais nem o fluxo de leitura. O token é global — os canais é que são por tenant.

## 9. Simulador ESP32

```bash
API_KEY=<api key do tenant> npm run simulate          # 1 leitura/min para ESP 1, porta 0
API_KEY=... node simulator/esp32Simulator.js --once
API_KEY=... SENSORS=1:0,1:1,2:0 INTERVAL_MS=5000 EXCURSION_CHANCE=0.5 npm run simulate
```

Pegue a api key em `GET /api/tenants` (admin) ou na saída do `seed:bootstrap`.
Random walk suave dentro da faixa normal, com chance configurável de estourar o
limite. Cada item de `SENSORS` é `espId:port`; o sensor precisa existir **no
schema daquele tenant** — senão a API responde 404.

Variáveis: `API_URL` (default `http://localhost:6767/api`), `API_KEY`
(obrigatória), `SENSORS`, `INTERVAL_MS` (default 60000), `EXCURSION_CHANCE`
(default 0.15).

## 10. Comandos

```bash
npm run dev              # nodemon Server.js
npm start                # node Server.js (usado pelo Render)
npm run seed:bootstrap   # cria o primeiro tenant + admin@<slug>
npm run tenants:migrate  # aplica tenant-migrations pendentes em todos os tenants
npm run simulate         # simulador ESP32 (precisa de API_KEY)

npx prisma migrate deploy                       # migrations do public
npx prisma migrate dev --name x                 # nova migration do public
npx prisma generate                             # client do public
npx prisma generate --config prisma.tenant.config.ts   # client do tenant
```

`.env`: `DATABASE_URL`, `JWT_SECRET`, `TENANT_ADMIN_PASSWORD`, `PORT` (default
6767), `TELEGRAM_BOT_TOKEN` (opcional), `BOOTSTRAP_TENANT` /
`BOOTSTRAP_TENANT_NAME` (só no seed), `TENANT_POOL_MAX` (default 5). Veja
`.env.example`.

## 11. Migrations

São **dois** trilhos independentes. Não misture.

### Public (`prisma/migrations`, via Prisma)

Só `tenants` e `users`. Fluxo normal: mexe em `prisma/schema.prisma`,
`npx prisma migrate dev --name x`.

### Tenant (`prisma/tenant-migrations`, SQL versionado)

Cada `.sql` roda dentro do schema de cada tenant, com o `search_path` fixado, e
fica registrado em `<schema>._tenant_migrations`. O runner é
`TenantSchemaService.applyMigrations` — é ele que roda ao criar um tenant e no
`npm run tenants:migrate`.

Para mudar o datamodel de tenant:

1. edite `prisma/tenant/schema.prisma`;
2. gere o SQL do delta:
   ```bash
   npx prisma migrate diff \
     --from-schema prisma/tenant/schema.prisma.old \
     --to-schema prisma/tenant/schema.prisma --script > prisma/tenant-migrations/000N_descricao.sql
   ```
   (para a primeira, `--from-empty`; para deltas, compare com a versão anterior
   do arquivo ou com um schema de tenant real via `--from-url`);
3. `npx prisma generate --config prisma.tenant.config.ts`;
4. `npm run tenants:migrate` (o build do Render já faz isso).

Nunca rode `prisma migrate` com `prisma.tenant.config.ts`: ele criaria as tabelas
de domínio no public.

## 12. Migrar um banco antigo (pré multi-tenant)

`MIGRATE_TO_TENANT.sql` move as tabelas de domínio de `public` para o schema do
tenant com `ALTER TABLE ... SET SCHEMA` — os dados, ids, índices e sequences vão
junto, e o public fica limpo. Ordem:

```bash
npx prisma migrate deploy   # cria public.tenants, tenant_id/account em users
                            # e já vincula os usuários existentes ao tenant 'ceom'
psql "$DATABASE_URL" -f MIGRATE_TO_TENANT.sql
npm run seed:bootstrap      # garante o admin@<slug>
```

O slug default é `ceom` nos dois arquivos (migration e SQL) — se quiser outro,
troque nos dois **antes** de rodar. O script é atômico (um único bloco `DO`) e
recusa migração parcial. A migration `20260820120500_drop_public_domain_tables`
só derruba as tabelas do public quando estão **todas vazias** (banco novo), então
ela nunca apaga dados de quem ainda vai migrar.

Os `account` são derivados do e-mail antigo: `julio@ceom.com` → `julio@ceom`.
Colisão de parte local ganha sufixo com o id (`julio_3@ceom`).

## 13. Modelo de dados

**public**: `tenants` (schema, name, api_key) e `users` (tenant_id, account,
name, email?, password_hash, permissions, role). O PDF chama a tabela de usuários
de `administrators`; aqui é `users`. Roles válidas em `src/utils/roles.js`.

**Schema de cada tenant** (todas do PDF): `configurations`, `retention_schedule`,
`rooms`, `esps`, `sensors`, `sensor_readings`, `sensor_readings_summary`,
`telegram_contacts`, `room_telegram_contacts`, `limits`, `alert_logs` +
`_tenant_migrations` (controle interno).

## 14. Deploy no Render

`render.yaml` (blueprint) já define o serviço web:

| Item | Valor |
| --- | --- |
| Build | `npm ci && npx prisma migrate deploy && npm run tenants:migrate` |
| Start | `npm start` |
| Health check | `/api/health` |
| Node | `NODE_VERSION=22.22.3` (a CLI do Prisma 7 não roda em 20.16) |

`prisma generate` (dos dois schemas) roda sozinho no `postinstall`. As migrations
do public são aplicadas no build e, logo depois, as de tenant em todos os schemas.

Variáveis a configurar no painel (`sync: false` = você preenche): `DATABASE_URL`,
`TELEGRAM_BOT_TOKEN` e `TENANT_ADMIN_PASSWORD`. `JWT_SECRET` é gerado pelo Render
no primeiro deploy — se o front já tem tokens válidos, troque para o segredo atual
antes de subir.

Cuidados:

- **Use só um lockfile.** O repo tem `package-lock.json` versionado; se o
  `yarn.lock` for commitado, o Render passa a usar yarn e o `npm ci` do build quebra.
- `DATABASE_URL` do Supabase deve ser a **pooler** (porta 5432/6543 do
  `*.pooler.supabase.com`), não a conexão direta.
- Cada tenant abre seu próprio pool (`TENANT_POOL_MAX`, default 5). Com muitos
  tenants ativos, some isso ao limite de conexões do banco.
- No plano free o serviço hiberna; a primeira requisição depois da hibernação
  demora alguns segundos.
- `connectDB` tenta 3 vezes (3s de intervalo) antes de `process.exit(1)`, para
  tolerar banco frio no boot; se estourar, o Render reinicia o serviço.

## 15. Documentação da API (Apidog)

`SisMAH.Apidog.json` — projeto Apidog com as 38 rotas, exemplos de request e
response reais, headers (`Authorization`, `X-Tenant`, `x-api-key`) e os erros
documentados (400/401/403/404/409/500). Importe em *Apidog → Import → Apidog*.
Dois environments: **Local** (`http://localhost:6767/api`) e **Render** (ajuste a
URL do seu serviço). O login salva o JWT na variável global `access_token`.

Ao criar ou alterar rota, atualize esse arquivo junto — ele é a doc que o front consome.

## 16. O que ainda falta em relação ao PDF

- Agregações: `sensor_readings_summary` não é populado; falta média/mediana e
  resumo por hora/dia para o painel gráfico.
- `configurations` e `retention_schedule` não têm controller nem job de expurgo.
- Vínculo do Telegram **por sensor** (o schema só relaciona canal ↔ sala).
- Sem testes automatizados.
