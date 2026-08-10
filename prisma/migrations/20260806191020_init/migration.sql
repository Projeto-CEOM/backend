-- CreateTable
CREATE TABLE "users" (
    "id" BIGSERIAL NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "email" VARCHAR(150) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "permissions" VARCHAR(255),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "configurations" (
    "id" BIGSERIAL NOT NULL,
    "sync_interval_minutes" INTEGER,
    "access_password" VARCHAR(255),
    "retention_days" INTEGER NOT NULL DEFAULT 7,

    CONSTRAINT "configurations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rooms" (
    "id" BIGSERIAL NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rooms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sensors" (
    "id" BIGSERIAL NOT NULL,
    "room_id" BIGINT,
    "identifier" VARCHAR(100),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sensors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sensor_readings" (
    "id" BIGSERIAL NOT NULL,
    "sensor_id" BIGINT NOT NULL,
    "temp_value" DECIMAL(10,2),
    "hum_value" DECIMAL(10,2),
    "co2_value" DECIMAL(10,2),
    "recorded_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sensor_readings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sensor_readings_summary" (
    "id" BIGSERIAL NOT NULL,
    "sensor_id" BIGINT NOT NULL,
    "period_start" TIMESTAMPTZ NOT NULL,
    "avg_temp" DECIMAL(10,2),
    "avg_hum" DECIMAL(10,2),
    "avg_co2" DECIMAL(10,2),
    "readings_count" INTEGER,

    CONSTRAINT "sensor_readings_summary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "telegram_contacts" (
    "id" BIGSERIAL NOT NULL,
    "telegram_id" VARCHAR(100) NOT NULL,
    "name" VARCHAR(100),

    CONSTRAINT "telegram_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "room_telegram_contacts" (
    "room_id" BIGINT NOT NULL,
    "telegram_contact_id" BIGINT NOT NULL,

    CONSTRAINT "room_telegram_contacts_pkey" PRIMARY KEY ("room_id","telegram_contact_id")
);

-- CreateTable
CREATE TABLE "limits" (
    "id" BIGSERIAL NOT NULL,
    "room_id" BIGINT NOT NULL,
    "sensor_id" BIGINT,
    "type" VARCHAR(20),
    "min_value" DECIMAL(10,2),
    "max_value" DECIMAL(10,2),

    CONSTRAINT "limits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alert_logs" (
    "id" BIGSERIAL NOT NULL,
    "room_id" BIGINT NOT NULL,
    "sensor_id" BIGINT,
    "alert_type" VARCHAR(20),
    "value" DECIMAL(10,2),
    "message" TEXT,
    "triggered_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "alert_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "retention_schedule" (
    "id" BIGSERIAL NOT NULL,
    "configuration_id" BIGINT NOT NULL,
    "time_of_day" TIME NOT NULL,
    "tolerance_minutes" INTEGER NOT NULL DEFAULT 5,

    CONSTRAINT "retention_schedule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "sensors_identifier_key" ON "sensors"("identifier");

-- CreateIndex
CREATE INDEX "idx_readings_sensor_time" ON "sensor_readings"("sensor_id", "recorded_at" DESC);

-- CreateIndex
CREATE INDEX "idx_summary_sensor_time" ON "sensor_readings_summary"("sensor_id", "period_start" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "telegram_contacts_telegram_id_key" ON "telegram_contacts"("telegram_id");

-- AddForeignKey
ALTER TABLE "sensors" ADD CONSTRAINT "sensors_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sensor_readings" ADD CONSTRAINT "sensor_readings_sensor_id_fkey" FOREIGN KEY ("sensor_id") REFERENCES "sensors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sensor_readings_summary" ADD CONSTRAINT "sensor_readings_summary_sensor_id_fkey" FOREIGN KEY ("sensor_id") REFERENCES "sensors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_telegram_contacts" ADD CONSTRAINT "room_telegram_contacts_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_telegram_contacts" ADD CONSTRAINT "room_telegram_contacts_telegram_contact_id_fkey" FOREIGN KEY ("telegram_contact_id") REFERENCES "telegram_contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "limits" ADD CONSTRAINT "limits_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "limits" ADD CONSTRAINT "limits_sensor_id_fkey" FOREIGN KEY ("sensor_id") REFERENCES "sensors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_logs" ADD CONSTRAINT "alert_logs_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_logs" ADD CONSTRAINT "alert_logs_sensor_id_fkey" FOREIGN KEY ("sensor_id") REFERENCES "sensors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "retention_schedule" ADD CONSTRAINT "retention_schedule_configuration_id_fkey" FOREIGN KEY ("configuration_id") REFERENCES "configurations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
