-- DropForeignKey
ALTER TABLE "_InterestToUser" DROP CONSTRAINT "_InterestToUser_A_fkey";

-- DropForeignKey
ALTER TABLE "_InterestToUser" DROP CONSTRAINT "_InterestToUser_B_fkey";

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "interestedCategories" "ActivityCategory"[] DEFAULT ARRAY[]::"ActivityCategory"[];

-- DropTable
DROP TABLE "Interest";

-- DropTable
DROP TABLE "_InterestToUser";

