-- Rebrand: the platform now teaches full-stack web development, so the self-described
-- professions offered at registration change. Values are renamed in place, so existing rows keep
-- their (renamed) value and no data is lost.
ALTER TYPE "Profession" RENAME VALUE 'CHARTERED_ACCOUNTANT' TO 'SOFTWARE_DEVELOPER';
ALTER TYPE "Profession" RENAME VALUE 'ADVOCATE' TO 'CAREER_SWITCHER';
ALTER TYPE "Profession" RENAME VALUE 'CUSTOMS_BROKER' TO 'CS_STUDENT';
ALTER TYPE "Profession" RENAME VALUE 'COMPANY_SECRETARY' TO 'BOOTCAMP_GRADUATE';
ALTER TYPE "Profession" RENAME VALUE 'COST_ACCOUNTANT' TO 'DESIGNER';
ALTER TYPE "Profession" RENAME VALUE 'IMPORTER_EXPORTER' TO 'FREELANCER';
ALTER TYPE "Profession" RENAME VALUE 'FINANCE_PROFESSIONAL' TO 'IT_PROFESSIONAL';
