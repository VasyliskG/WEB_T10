import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * ПР № 10: життєвий цикл замовлення та гарантія.
 * - нові статуси PROCESSING, SHIPPED, DELIVERED;
 * - warrantyMonths — знімок строку гарантії гаджета на момент покупки;
 * - deliveredAt — від цієї дати рахується гарантія;
 * - updatedAt — час останньої зміни статусу.
 */
export class OrderLifecycle1795900000000 implements MigrationInterface {
  name = 'OrderLifecycle1795900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."orders_status_enum" ADD VALUE IF NOT EXISTS 'PROCESSING' BEFORE 'CANCELLED'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."orders_status_enum" ADD VALUE IF NOT EXISTS 'SHIPPED' BEFORE 'CANCELLED'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."orders_status_enum" ADD VALUE IF NOT EXISTS 'DELIVERED' BEFORE 'CANCELLED'`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ADD "warrantyMonths" integer NOT NULL DEFAULT 12`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ADD "deliveredAt" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ADD "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()`,
    );
    // Існуючі замовлення отримують строк гарантії свого гаджета
    await queryRunner.query(
      `UPDATE "orders" o SET "warrantyMonths" = w."durationMonths" FROM "warranties" w WHERE w."gadget_id" = o."productId"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "updatedAt"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "deliveredAt"`);
    await queryRunner.query(
      `ALTER TABLE "orders" DROP COLUMN "warrantyMonths"`,
    );
    // PostgreSQL не вміє видаляти значення enum — тип перестворюється
    await queryRunner.query(
      `UPDATE "orders" SET "status" = 'CONFIRMED' WHERE "status" IN ('PROCESSING', 'SHIPPED', 'DELIVERED')`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ALTER COLUMN "status" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."orders_status_enum" RENAME TO "orders_status_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."orders_status_enum" AS ENUM('CONFIRMED', 'CANCELLED')`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ALTER COLUMN "status" TYPE "public"."orders_status_enum" USING "status"::text::"public"."orders_status_enum"`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ALTER COLUMN "status" SET DEFAULT 'CONFIRMED'`,
    );
    await queryRunner.query(`DROP TYPE "public"."orders_status_enum_old"`);
  }
}
