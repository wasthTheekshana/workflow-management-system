exports.up = async function up(knex) {
  // One row per company that has set them; without one, or while switched off,
  // deadlines count every hour.
  await knex.schema.createTable('working_hours', (table) => {
    table.uuid('tenant_id').primary().references('id').inTable('tenants').onDelete('CASCADE');
    table.boolean('is_enabled').notNullable();
    table.string('time_zone').notNullable();
    table.jsonb('days').notNullable();
    table.jsonb('holidays').notNullable();
    table.timestamps(true, true);
  });

  // When to send the reminder. Worked out together with the deadline, because
  // only the application knows which hours count.
  await knex.schema.alterTable('workflow_instances', (table) => {
    table.timestamp('stage_remind_at', { useTz: true }).nullable();
  });
  await knex.raw(`
    UPDATE workflow_instances
    SET stage_remind_at = stage_due_at - LEAST((stage_due_at - stage_entered_at) * 0.25, interval '24 hours')
    WHERE status = 'in_progress' AND stage_due_at IS NOT NULL`);
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('workflow_instances', (table) => table.dropColumn('stage_remind_at'));
  await knex.schema.dropTable('working_hours');
};
