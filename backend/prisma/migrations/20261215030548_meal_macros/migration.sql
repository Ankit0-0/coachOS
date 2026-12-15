-- CreateEnum
CREATE TYPE "MacroSource" AS ENUM ('PLANNED', 'ESTIMATED', 'COACH');

-- CreateTable
CREATE TABLE "MealMacros" (
    "id" TEXT NOT NULL,
    "checkInId" TEXT NOT NULL,
    "mealItemId" TEXT NOT NULL,
    "kcal" DOUBLE PRECISION NOT NULL,
    "proteinG" DOUBLE PRECISION NOT NULL,
    "fatG" DOUBLE PRECISION NOT NULL,
    "carbG" DOUBLE PRECISION NOT NULL,
    "fibreG" DOUBLE PRECISION NOT NULL,
    "source" "MacroSource" NOT NULL DEFAULT 'PLANNED',
    "breakdown" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MealMacros_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MealMacros_checkInId_mealItemId_key" ON "MealMacros"("checkInId", "mealItemId");

-- AddForeignKey
ALTER TABLE "MealMacros" ADD CONSTRAINT "MealMacros_checkInId_fkey" FOREIGN KEY ("checkInId") REFERENCES "CheckIn"("id") ON DELETE CASCADE ON UPDATE CASCADE;
