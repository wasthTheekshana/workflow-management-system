exports.up = async function up(knex) {
  await knex.schema.createTable('leave_covers', (table) => {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.uuid('tenant_id').notNullable();
    table.uuid('user_id').notNullable();
    table.uuid('delegate_id').notNullable();
    table.timestamp('starts_at').notNullable();
    table.timestamp('ends_at').notNullable();
    table.uuid('created_by').notNullable();
    table.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    for (const column of ['user_id', 'delegate_id', 'created_by']) {
      table.foreign(['tenant_id', column]).references(['tenant_id', 'id']).inTable('users').onDelete('CASCADE');
    }
    table.index(['tenant_id', 'delegate_id']);
    table.index(['tenant_id', 'user_id']);
    table.check('ends_at > starts_at', [], 'leave_covers_period_check');
    table.check('user_id <> delegate_id', [], 'leave_covers_not_self_check');
  });

  // actor_id stays the person who really clicked.
  await knex.schema.alterTable('stage_actions', (table) => {
    table.uuid('on_behalf_of_id').nullable();
    table.foreign(['tenant_id', 'on_behalf_of_id']).references(['tenant_id', 'id']).inTable('users');
  });
  // user_id stays the approver whose approval this counts as.
  await knex.schema.alterTable('instance_stage_approvals', (table) => {
    table.uuid('acted_by_id').nullable();
    table.foreign(['tenant_id', 'acted_by_id']).references(['tenant_id', 'id']).inTable('users');
  });
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('instance_stage_approvals', (table) => table.dropColumn('acted_by_id'));
  await knex.schema.alterTable('stage_actions', (table) => table.dropColumn('on_behalf_of_id'));
  await knex.schema.dropTable('leave_covers');
};
