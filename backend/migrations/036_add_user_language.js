// The language someone chose; empty until they do.
exports.up = (knex) => knex.schema.alterTable('users', (table) => table.string('language', 2).nullable());

exports.down = (knex) => knex.schema.alterTable('users', (table) => table.dropColumn('language'));
