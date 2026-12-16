-- Perfil (foto), estadísticas y matchmaking.

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "avatar" TEXT;

-- AlterTable
ALTER TABLE "games" ADD COLUMN     "finishedAt" TIMESTAMP(3),
ADD COLUMN     "isPublic" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "winnerId" INTEGER;

-- CreateIndex
CREATE INDEX "games_status_isPublic_gameType_idx" ON "games"("status", "isPublic", "gameType");

-- AddForeignKey
ALTER TABLE "games" ADD CONSTRAINT "games_winnerId_fkey" FOREIGN KEY ("winnerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: ganador de las partidas ya terminadas jugando (la ficha ganadora está en boardState).
-- Las terminadas por abandono antes de esta migración no guardaban quién abandonó: quedan sin
-- ganador y no cuentan como empate (un empate exige boardState.done = true).
UPDATE "games"
SET "winnerId" = CASE WHEN "boardState"->>'winner' IN ('X', 'red') THEN "player1Id" ELSE "player2Id" END
WHERE "status" = 'FINISHED' AND "boardState"->>'winner' IS NOT NULL;

UPDATE "games" SET "finishedAt" = "updatedAt" WHERE "status" = 'FINISHED' AND "finishedAt" IS NULL;
