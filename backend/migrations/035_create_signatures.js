exports.up = async function up(knex) {
  await knex.schema.alterTable('workflow_stages', (table) => {
    table.boolean('require_signature').notNullable().defaultTo(false);
  });
  // The signature someone keeps in their profile, to sign with later.
  await knex.schema.createTable('user_signatures', (table) => {
    table.uuid('tenant_id').notNullable();
    table.uuid('user_id').primary();
    table.binary('image').notNullable();
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.foreign(['tenant_id', 'user_id']).references(['tenant_id', 'id']).inTable('users').onDelete('CASCADE');
  });
  // One signed approval. Names, picture and stage are copies: what was signed
  // must not change when a profile or a workflow does.
  await knex.schema.createTable('signatures', (table) => {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.uuid('tenant_id').notNullable();
    table.uuid('workflow_instance_id').notNullable();
    table.integer('stage_order').notNullable();
    table.string('stage_name').notNullable();
    table.uuid('signer_id').notNullable();
    table.uuid('on_behalf_of_id').nullable();
    table.string('signer_name').notNullable();
    table.string('signer_email').notNullable();
    table.binary('image').notNullable();
    // The document as it was signed; 0 is the original template. Empty for a
    // request that is only a form, whose answers can never change.
    table.integer('version_number').nullable();
    table.string('document_sha256', 64).nullable();
    table.string('ip_address').nullable();
    table.string('user_agent', 500).nullable();
    table.timestamp('signed_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    // Set when the request was sent back, so the stage has to be done again.
    table.timestamp('voided_at', { useTz: true }).nullable();
    table.foreign(['tenant_id', 'workflow_instance_id']).references(['tenant_id', 'id']).inTable('workflow_instances').onDelete('CASCADE');
    for (const column of ['signer_id', 'on_behalf_of_id']) {
      table.foreign(['tenant_id', column]).references(['tenant_id', 'id']).inTable('users');
    }
    table.index(['tenant_id', 'workflow_instance_id']);
  });
};

exports.down = async function down(knex) {
  await knex.schema.dropTable('signatures');
  await knex.schema.dropTable('user_signatures');
  await knex.schema.alterTable('workflow_stages', (table) => table.dropColumn('require_signature'));
};
