-- AlterTable
ALTER TABLE `Quiz` ADD COLUMN `allowReview` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `singleAttempt` BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE `QuizAttempt` ADD COLUMN `activeSince` DATETIME(3) NULL;
