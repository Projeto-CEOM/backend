-- DropForeignKey
ALTER TABLE "limits" DROP CONSTRAINT "limits_room_id_fkey";

-- AlterTable
ALTER TABLE "limits" ALTER COLUMN "room_id" DROP NOT NULL;

-- AddForeignKey
ALTER TABLE "limits" ADD CONSTRAINT "limits_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
