exports.up = async function up(knex) {
  // Who hears about an overdue stage; administrators when empty.
  await knex.schema.alterTable('workflow_stages', (table) => {
    table.uuid('escalation_user_id').nullable();
    table.foreign(['tenant_id', 'escalation_user_id']).references(['tenant_id', 'id']).inTable('users');
  });

  // The deadline each notice was last sent for. A new stage has a new
  // deadline, so nothing has to be reset when a document moves.
  await knex.schema.alterTable('workflow_instances', (table) => {
    table.timestamp('reminder_sent_for', { useTz: true }).nullable();
    table.timestamp('overdue_sent_for', { useTz: true }).nullable();
  });
  await knex.raw(
    `CREATE INDEX workflow_instances_running_due_index ON workflow_instances (stage_due_at) WHERE status = 'in_progress'`,
  );

  // Documents already overdue on the day of the upgrade would otherwise all
  // send emails at once. They are listed under All Instances, Overdue.
  await knex('workflow_instances')
    .where({ status: 'in_progress' })
    .where('stage_due_at', '<=', knex.fn.now())
    .update({ overdue_sent_for: knex.ref('stage_due_at') });
};

exports.down = async function down(knex) {
  await knex.raw('DROP INDEX workflow_instances_running_due_index');
  await knex.schema.alterTable('workflow_instances', (table) => {
    table.dropColumn('reminder_sent_for');
    table.dropColumn('overdue_sent_for');
  });
  await knex.schema.alterTable('workflow_stages', (table) => table.dropColumn('escalation_user_id'));
};
