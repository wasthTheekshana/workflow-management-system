// One row per open OnlyOffice editing session, so a decision can first make
// sure that everything typed in the browser has been saved.
exports.up = async function up(knex) {
  await knex.schema.createTable('document_edit_sessions', (table) => {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.uuid('tenant_id').notNullable();
    table.uuid('workflow_instance_id').notNullable();
    table.string('document_key', 128).notNullable();
    // Which visit to which stage the session belongs to; see stageVisit().
    table.string('stage_visit').notNullable();
    // Set while a forced save has been asked for and its file has not arrived.
    table.string('pending_save_ref').nullable();
    // 'new' until someone has been told that a save failed, then 'reported'.
    table.string('save_failure').nullable();
    table.timestamp('opened_at').notNullable().defaultTo(knex.fn.now());
    table.unique(['tenant_id', 'workflow_instance_id', 'document_key']);
    table
      .foreign(['tenant_id', 'workflow_instance_id'])
      .references(['tenant_id', 'id'])
      .inTable('workflow_instances')
      .onDelete('CASCADE');
  });
};

exports.down = async function down(knex) {
  await knex.schema.dropTable('document_edit_sessions');
};
