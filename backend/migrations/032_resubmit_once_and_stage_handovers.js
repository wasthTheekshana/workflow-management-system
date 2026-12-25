exports.up = async function up(knex) {
  await knex.schema.alterTable('workflow_instances', (table) => {
    // The rejected or cancelled document this one replaces. Unique, so the
    // same document can never be sent again twice.
    table.uuid('resubmitted_from_id').nullable();
    table
      .foreign(['tenant_id', 'resubmitted_from_id'])
      .references(['tenant_id', 'id'])
      .inTable('workflow_instances');
    table.unique(['resubmitted_from_id']);
    // Approvers an administrator changed at the current stage, oldest first:
    // [{ "from": user id or null, "to": user id }].
    table.jsonb('stage_handovers').notNullable().defaultTo('[]');
  });
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('workflow_instances', (table) => {
    table.dropColumn('stage_handovers');
    table.dropColumn('resubmitted_from_id');
  });
};
