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
→ leitura. **O sensor não tem id próprio: a chave é composta `(espId, port)`**,
e leituras, limites e alertas o referenciam por `espId` + `sensorPort`.
`Sensor.enabled = false` faz o `POST /readings` responder 409. `Limit` pende de
sala, de ESP ou de sensor; `TelegramContact` + `RoomTelegramContact` definem
quem é notificado.

**São dois bancos, com papéis separados:**

- **Postgres** guarda o domínio — salas, sensores, limites, canais do Telegram,
  configurações, tenants e usuários. É multi-tenant **por schema**: cada cliente
  tem um schema com a cópia inteira das tabelas de domínio; o `public` guarda só
  o que é global (`tenants` e `users`).
- **Mongo** guarda as séries — as **leituras** (collection `logs`) e os
  **alertas** (collection `alerts`). Aqui o multi-tenant é **por campo**: duas
  collections compartilhadas por todos os tenants, com `tenantId` dentro de cada
  documento. Ver §13.1.

## 2. Multi-tenancy — como funciona

```
POSTGRES (domínio, isolado por schema)
public                         empresa_x (schema do tenant)     ceom (outro tenant)
├── tenants                    ├── rooms                        ├── rooms
├── users  (tenant_id, account)├── esps, sensors                ├── sensors
└── _prisma_migrations         ├── limits                       ├── ...
                               ├── configurations               └── _tenant_migrations
                               ├── ...
                               └── _tenant_migrations

MONGO (séries, isoladas por campo)
ceom (um banco só)
├── logs    { meta: { tenantId, espId, sensorPort, roomId }, recordedAt, tempValue, ... }
└── alerts  { tenantId, roomId, espId, sensorPort, alertType, value, message, ... }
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
- **`req.mongo` é o par disso para o Mongo** — `{ logs, alerts }`, os
  repositories já presos ao `tenantId` da requisição (`TenantMongo.forTenant`).
  Controller **nunca** fala com a collection direto: no Mongo o isolamento não
  vem do banco (as collections são compartilhadas), vem do filtro que estes
  repositories injetam em toda query. Usar a collection na mão é vazar dados de
  um tenant no outro.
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
| Banco (domínio) | PostgreSQL (Supabase em dev) |
| Banco (logs e alertas) | MongoDB 5.0+ (Atlas em dev), driver `mongodb` — sem ODM |
| Auth | JWT (`jsonwebtoken`) + `bcrypt` |

> **MongoDB 7.0+ é o recomendado.** A time series `logs` precisa de 5.0+, e o
> `$dateTrunc` do `/readings/summary` também; mas apagar leituras por intervalo
> de tempo (retenção) só funciona a partir do 7.0. Em Mongo que não suporte time
> series, `MONGO_TIMESERIES=false` cria uma collection comum com o mesmo formato
> de documento.

> **Node 20.19+ / 22 é obrigatório para a CLI do Prisma 7.** Em Node 20.16 o
> `npx prisma ...` quebra com `ERR_REQUIRE_ESM` em `@prisma/dev`. O servidor em si
> roda em Node 20.16, mas `migrate`/`generate` precisam da versão maior.

## 4. Estrutura

```
Server.js                       bootstrap: dotenv -> Postgres -> Mongo -> app.listen
src/App.js                      express, cors, json, monta /api
src/routes/Index.js             agregador + ordem dos middlewares (auth -> tenant)
src/controllers/                uma função por endpoint (validação + orquestração)
src/services/
  ConnectDB.js                  client do public + pool cru para DDL
  TenantClient.js               cache de PrismaClient por schema
  TenantSchemaService.js        CREATE SCHEMA + runner das tenant-migrations
  TenantService.js              criar tenant (schema + admin + owner), api key
  MongoDB.js                    conexão do Mongo + criação das collections/índices
  LogRepository.js              collection `logs`, com escopo de tenant
  AlertRepository.js            collection `alerts`, com escopo de tenant
  TenantMongo.js                forTenant(id) -> { logs, alerts }  (vira req.mongo)
  LimitService.js AlertService.js TelegramService.js   (recebem `db`)
src/middlewares/
  AuthMiddleware                (arquivo sem extensão) valida o JWT
  TenantContext.js              resolve o tenant (JWT ou X-Tenant) -> req.db + req.mongo
  ApiKeyMiddleware.js           x-api-key -> req.db + req.mongo; `apiKeyOr(...)` compõe as duas vias
  RequireRole.js                requireRole("admin", "owner", ...)
src/utils/                      helpers puros (pagination, tenantSlug, roles, ...)
src/generated/tenant/           client Prisma do domínio (gerado, gitignored)
prisma/schema.prisma            datamodel do public
prisma/migrations/              migrations do public (prisma migrate)
prisma/tenant/schema.prisma     datamodel replicado em cada tenant
prisma/tenant-migrations/       DDL versionado dos tenants (.sql aplicados por schema)
scripts/seedBootstrap.js        cria o primeiro tenant + admin
scripts/migrateTenants.js       aplica tenant-migrations pendentes em todos os tenants
scripts/migrateLogsToMongo.js   copia sensor_readings/alert_logs do Postgres pro Mongo
simulator/esp32Simulator.js     gerador de leituras fake (precisa de API_KEY)
MIGRATE_TO_TENANT.sql           move os dados do public para o schema de um tenant
DROP_LOGS_FROM_POSTGRES.sql     derruba as tabelas antigas de log (manual, pós-migração)
```

## 5. Convenções de código

Siga o que já existe — o padrão é consistente entre os controllers:

- **Controller** = `async function nome(req, res)` com `try/catch`; erros caem em
  `return handleError(res, err)`.
- **Dados de domínio saem de `req.db`**, nunca do `prisma` importado. Só
  Auth/User/TenantController falam com o `prisma` do public.
- **Leituras e alertas saem de `req.mongo.logs` / `req.mongo.alerts`**, nunca de
  `logsCollection()`/`alertsCollection()` direto — ver §2.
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
  Em documento do Mongo, o `_id` vira `id` com `.toString()`.
- **Query params de listagem**: `toBigInt`, `toDateRange(from, to)`
  (`src/utils/parseQuery.js`) + `parsePagination` (`src/utils/pagination.js`).
  Nas queries do Mongo, os equivalentes são `toMongoDateRange(from, to)`
  (`{ $gte, $lte }` em vez de `{ gte, lte }`) e `mongoSort(sortable, paging)`
  (`{ "campo": -1 }` em vez do `orderBy` aninhado do Prisma). O `sortable` que
  você passa ao `parsePagination` mapeia nome público → caminho no documento,
  então só entra nele campo que existe lá: ordenar por algo que mora no Postgres
  (nome do sensor, por exemplo) não é possível numa listagem que vem do Mongo.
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

O corpo das respostas não mudou com a ida para o Mongo, mas duas coisas sim:

- **`id` de leitura e de alerta agora é o ObjectId do Mongo** (24 hexadecimais,
  `"68f3a1..."`), não mais um inteiro sequencial. `GET /alerts/:id` com id
  malformado responde **404**, não 400.
- **`GET /readings` aceita menos `sortBy`**: só `recordedAt` (default),
  `tempValue`, `humValue`, `co2Value`, `espId` e `sensorPort`. `id` saiu — não
  existe como campo ordenável no documento (§13.1). Em `/alerts` o conjunto
  continua o mesmo, `roomName` incluído.

## 7. Regra de alerta (`src/services/AlertService.js`)

1. Para cada grandeza da leitura (`temperature`, `humidity`, `co2`) busca o limite
   vigente via `LimitService.getValidLimit(db, sensor, type)`: **limite do sensor
   (`esp_id` + `sensor_port`) > limite do ESP (`sensor_port` nulo) > limite da
   sala (`esp_id` nulo)**. Sem limite cadastrado, não avalia. Ao listar limites
   "da sala", filtre `espId: null` — limites de ESP/sensor podem ter `room_id`.
2. Estado resolvido: `low` (< min), `high` (> max) ou `ok`.
3. `alerts.alertType` guarda `"<tipo>_<estado>"` — ex.: `temperature_high`,
   `humidity_low`, `co2_ok`. O documento também traz `family` (`"temperature"`) e
   `status` (`"high"`) separados: filtrar por família é igualdade em `family`,
   indexada, no lugar do `startsWith` que o Postgres fazia.
4. **Só grava quando o estado muda** em relação ao último alerta daquele
   sensor+família (`alerts.findLastAlertType`). Leitura fora do limite repetida
   não gera alerta novo; a volta à faixa gera o log de normalização (`_ok`),
   atendendo aos dois gatilhos do PDF.
5. Cada alerta criado dispara `TelegramService.notifyRoom(db, roomId, message)`.
6. **Sensor sem sala não gera alerta** — o alerta é sempre de uma sala.
7. `evaluateReading(db, alerts, reading, sensor)` recebe os dois lados: `db`
   (Postgres) para limites e contatos, `alerts` (Mongo) para gravar o disparo.
   O `sensor` precisa vir com `room` incluída — é de lá que sai o nome da sala
   na mensagem e no documento.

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
npm run logs:migrate     # copia sensor_readings/alert_logs do Postgres pro Mongo (uma vez)
npm run simulate         # simulador ESP32 (precisa de API_KEY)

npx prisma migrate deploy                       # migrations do public
npx prisma migrate dev --name x                 # nova migration do public
npx prisma generate                             # client do public
npx prisma generate --config prisma.tenant.config.ts   # client do tenant
```

`.env`: `DATABASE_URL`, `MONGODB_URL`, `JWT_SECRET`, `TENANT_ADMIN_PASSWORD`,
`PORT` (default 6767), `TELEGRAM_BOT_TOKEN` (opcional), `BOOTSTRAP_TENANT` /
`BOOTSTRAP_TENANT_NAME` (só no seed), `TENANT_POOL_MAX` (default 5),
`MONGODB_DB` (default `ceom`), `MONGO_POOL_MAX` (default 10),
`MONGO_LOGS_TTL_DAYS` (vazio = sem TTL), `MONGO_TIMESERIES` (default true).
Veja `.env.example`, que explica como preencher cada uma.

Sem `DATABASE_URL` **ou** `MONGODB_URL` o servidor não sobe — as duas conexões
são verificadas no boot.

## 11. Migrations

São **dois** trilhos independentes no Postgres (não misture) — e o Mongo, que não
tem migration nenhuma: `ensureCollections()` cria collection e índice no boot se
não existirem, e documento não tem schema a versionar. Mudou o formato do
documento? Escreva o código tolerando as duas formas, ou rode um `updateMany`
avulso.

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

## 11.1 Migrar o histórico de logs para o Mongo (uma vez)

Quem já tinha dados em `sensor_readings`/`alert_logs` no Postgres precisa copiar
o histórico antes de subir esta versão. Ordem:

```bash
# 1. preencha MONGODB_URL no .env (ver .env.example)
npm install                       # traz o driver `mongodb`
npm run logs:migrate              # copia tudo, tenant por tenant
npm run dev                       # confira dashboard, painel gráfico e alertas
psql "$DATABASE_URL" -f DROP_LOGS_FROM_POSTGRES.sql   # só depois de conferir
```

O script copia **por substituição**: antes de gravar, limpa o que aquele tenant
já tem no Mongo. Isso o deixa re-executável, mas significa que rodá-lo de novo
depois de o backend já estar gravando leituras novas **descarta essas leituras** —
por isso ele para quando encontra documento do tenant e exige `--force`.
`--tenant=<slug>` migra um só.

O Postgres não é tocado pelo script: derrubar as tabelas antigas é o passo
manual do `DROP_LOGS_FROM_POSTGRES.sql`, de propósito. Ele **não** é uma
tenant-migration justamente porque um `.sql` em `prisma/tenant-migrations` roda
sozinho no `tenants:migrate` e no build do Render — apagaria as tabelas antes de
você ter copiado os dados.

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

**Schema de cada tenant**: `configurations`, `retention_schedule`, `rooms`,
`esps`, `sensors`, `sensor_readings_summary`, `telegram_contacts`,
`room_telegram_contacts`, `limits` + `_tenant_migrations` (controle interno).

`sensor_readings` e `alert_logs` saíram do Postgres — viraram as collections
`logs` e `alerts` do Mongo. Os models ainda estão em
`prisma/tenant/schema.prisma` só para o `scripts/migrateLogsToMongo.js` poder
ler o histórico antigo; depois de migrar e conferir, rode o
`DROP_LOGS_FROM_POSTGRES.sql` e remova os models.

### 13.1 Mongo — por que duas collections compartilhadas

**Duas collections, e não uma.** Leitura e alerta têm perfis opostos: a leitura é
altíssimo volume, escrita constante e consulta quase sempre agregada por tempo;
o alerta é evento esparso, consultado com filtros (sala, sensor, tipo, período).
Juntar os dois num `type` só desperdiçaria a time series.

**Collections compartilhadas, e não um banco por empresa.** Banco por tenant
imita o modelo do Postgres e é cômodo, mas cada um custa conexões e metadados, e
não passa de algumas centenas de clientes. Com `tenantId` no documento e **todo
índice começando por ele**, uma collection só atende qualquer número de tenants e
ainda abre a porta para sharding por `tenantId` depois. O preço é que o
isolamento virou responsabilidade do código — daí os repositories de §2.

```jsonc
// logs — time series: timeField=recordedAt, metaField=meta, granularity=minutes
{ "recordedAt": ISODate("..."),
  "meta": { "tenantId": "1", "espId": "7", "sensorPort": 0, "roomId": "3" },
  "tempValue": 23.4, "humValue": 56.1, "co2Value": null }

// alerts — collection comum
{ "tenantId": "1", "roomId": "3", "espId": "7", "sensorPort": 0,
  "roomName": "Sala 14",
  "alertType": "temperature_high", "family": "temperature", "status": "high",
  "value": 31.2, "message": "🚨 Temperatura acima...", "triggeredAt": ISODate("...") }
```

Decisões que valem lembrar:

- **Ids são string**, não `Long`/`ObjectId`: são os `BigInt` do Postgres, e é
  assim que a API já os expõe. Evita a conversão de `BigInt` do driver. A
  `sensorPort` é número (é `Int` no Postgres).
- **O que é filtrável vai em `meta`.** Numa time series o `metaField` é guardado
  **uma vez por bucket**, não por documento — então `tenantId`/`espId`/`sensorPort`/`roomId`
  ali saem praticamente de graça.
- **`logs` guarda só ids; `alerts` guarda o nome da sala.** A leitura resolve o
  nome da sala no Postgres por página (`loadRoomNames`, uma query), para sempre
  mostrar o nome atual sem repetir texto em milhares de documentos. O alerta é
  registro histórico — e a `message` já congelava o nome da sala desde sempre —,
  então `roomName` vai desnormalizado: a listagem não faz join nenhum e dá para
  ordenar por `roomName`. Sensor não tem nome; é identificado por `espId` + `sensorPort`.
- **`roomId` da leitura é o da hora do registro**, gravado junto; não é
  resolvido pelo vínculo atual do sensor. Mover um sensor de sala não reescreve o
  passado.
- **Sem FK, os cascades são manuais.** O que as constraints faziam:
  apagar sensor → apaga as leituras dele (`logs.deleteBySensor`) e **mantém** os
  alertas sem vínculo (`alerts.detachSensor`, era `ON DELETE SET NULL`); apagar
  ESP → o mesmo para todas as portas dele (`logs.deleteByEsp`,
  `alerts.detachEsp`), já que o Postgres apaga os sensores em cascata; apagar
  sala → apaga os alertas dela (`alerts.deleteByRoom`) e **mantém** as leituras;
  apagar tenant → `deleteAll()` nas duas, já que não existe `DROP SCHEMA` que
  leve junto. Está em `SensorController.remove`, `EspController.remove`,
  `RoomLimitController.remove` e
  `TenantController.remove` — e **não é transacional** entre os dois bancos.
- **Retenção**: `MONGO_LOGS_TTL_DAYS` cria um TTL na collection, que é só um teto
  global; o `retention_days` por tenant continua sem job (§16). O TTL só é
  aplicado na **criação** da collection — depois, só por `collMod`.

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
`MONGODB_URL`, `TELEGRAM_BOT_TOKEN` e `TENANT_ADMIN_PASSWORD`. `JWT_SECRET` é
gerado pelo Render no primeiro deploy — se o front já tem tokens válidos, troque
para o segredo atual antes de subir.

No Atlas, libere o IP do Render em *Network Access*. O Render não dá IP fixo nos
planos baixos, então na prática é `0.0.0.0/0` — o que faz da senha do usuário do
banco a única barreira; use uma longa e exclusiva.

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

- Agregações: `sensor_readings_summary` não é populado. O `GET
  /readings/summary` já devolve média/min/max/soma por hora ou dia direto da
  agregação no Mongo, então a tabela materializada virou provavelmente
  desnecessária — falta decidir se morre. Mediana continua faltando (dá para
  fazer com `$percentile`, Mongo 7.0+).
- `configurations` e `retention_schedule` não têm controller nem job de expurgo.
  A infra do expurgo já existe (`logs.deleteOlderThan` /
  `alerts.deleteOlderThan`); falta o job que lê o `retention_days` de cada
  tenant e chama. `MONGO_LOGS_TTL_DAYS` cobre só o teto global.
- Vínculo do Telegram **por sensor** (o schema só relaciona canal ↔ sala).
- Sem testes automatizados.
