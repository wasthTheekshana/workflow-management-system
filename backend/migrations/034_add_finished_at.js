exports.up = async function up(knex) {
  await knex.schema.alterTable('workflow_instances', (table) => {
    // When the document was approved, rejected or cancelled.
    table.timestamp('finished_at', { useTz: true }).nullable();
    table.index(['tenant_id', 'created_at']);
  });
  await knex.raw(`
    UPDATE workflow_instances AS document
       SET finished_at = COALESCE(
             (SELECT max(created_at) FROM stage_actions
               WHERE workflow_instance_id = document.id AND action_type IN ('forward', 'reject', 'cancel')),
             document.updated_at)
     WHERE status <> 'in_progress'
  `);
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('workflow_instances', (table) => {
    table.dropIndex(['tenant_id', 'created_at']);
    table.dropColumn('finished_at');
  });
};
