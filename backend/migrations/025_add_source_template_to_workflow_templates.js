// A row with source_template_id set is a frozen copy of another workflow
// template, made when an admin edited that template while documents were
// using it. Those documents point at the copy, so their stages never change.
exports.up = async function up(knex) {
  await knex.schema.alterTable('workflow_templates', (table) => {
    table.uuid('source_template_id').nullable();
    table
      .foreign(['tenant_id', 'source_template_id'])
      .references(['tenant_id', 'id'])
      .inTable('workflow_templates')
      .onDelete('CASCADE');
    table.index(['tenant_id', 'source_template_id']);
  });
  // The edit path looks up and re-points instances by template.
  await knex.schema.alterTable('workflow_instances', (table) => {
    table.index(['tenant_id', 'workflow_template_id']);
  });
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('workflow_instances', (table) => {
    table.dropIndex(['tenant_id', 'workflow_template_id']);
  });
  await knex.schema.alterTable('workflow_templates', (table) => {
    table.dropForeign(['tenant_id', 'source_template_id']);
    table.dropIndex(['tenant_id', 'source_template_id']);
    table.dropColumn('source_template_id');
  });
};
