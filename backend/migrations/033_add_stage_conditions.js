exports.up = async function up(knex) {
  await knex.schema.alterTable('workflow_stages', (table) => {
    // When a request passes this stage, or null for always:
    // { "match": "all" | "any", "rules": [{ "fieldId", "operator", "value" }] }.
    table.jsonb('conditions').nullable();
    // In a frozen copy: the stage of the live workflow it was copied from.
    table.uuid('source_stage_id').nullable().references('id').inTable('workflow_stages').onDelete('SET NULL');
    table.index('source_stage_id');
  });
  // Until now stages could not be moved or removed, so the order says which.
  await knex.raw(`
    UPDATE workflow_stages AS copy
       SET source_stage_id = live.id
      FROM workflow_templates AS frozen, workflow_stages AS live
     WHERE frozen.id = copy.workflow_template_id
       AND live.workflow_template_id = frozen.source_template_id
       AND live.stage_order = copy.stage_order
  `);
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('workflow_stages', (table) => {
    table.dropColumn('source_stage_id');
    table.dropColumn('conditions');
  });
};
