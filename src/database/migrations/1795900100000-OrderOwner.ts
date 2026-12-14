import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Власник замовлення: покупець бачить лише свої замовлення (захист від IDOR).
 * Старі замовлення лишаються без власника й доступні тільки персоналу.
 */
export class OrderOwner1795900100000 implements MigrationInterface {
  name = 'OrderOwner1795900100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "orders" ADD "userId" uuid`);
    await queryRunner.query(
      `ALTER TABLE "orders" ADD CONSTRAINT "FK_orders_user" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_orders_userId" ON "orders" ("userId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_orders_userId"`);
    await queryRunner.query(
      `ALTER TABLE "orders" DROP CONSTRAINT "FK_orders_user"`,
    );
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "userId"`);
  }
}
