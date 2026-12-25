exports.up = async function up(knex) {
  // A document type can ask questions, and then needs no document.
  await knex.schema.alterTable('document_types', (table) => {
    table.jsonb('form_fields').notNullable().defaultTo('[]');
    table.uuid('template_file_id').nullable().alter();
  });
  // Each request keeps the questions as they were when it was sent.
  await knex.schema.alterTable('workflow_instances', (table) => {
    table.jsonb('form_fields').notNullable().defaultTo('[]');
    table.jsonb('form_values').notNullable().defaultTo('{}');
    table.uuid('template_file_version_id').nullable().alter();
  });
};

// Refused by the database while requests without a document exist: undoing
// this must not delete them silently.
exports.down = async function down(knex) {
  await knex.schema.alterTable('workflow_instances', (table) => {
    table.uuid('template_file_version_id').notNullable().alter();
    table.dropColumn('form_values');
    table.dropColumn('form_fields');
  });
  await knex.schema.alterTable('document_types', (table) => {
    table.uuid('template_file_id').notNullable().alter();
    table.dropColumn('form_fields');
  });
};
