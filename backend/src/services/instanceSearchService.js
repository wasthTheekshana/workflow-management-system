const db = require('../config/db');
const AppError = require('../utils/AppError');
const { isUuid, isStorableText, parseTimeZone } = require('../utils/validation');
const { formatTicket } = require('../utils/ticket');
const { buildXlsx, dateCell, momentCell } = require('../utils/xlsx');

const STATUSES = ['in_progress', 'completed', 'rejected', 'cancelled'];
const SORTS = {
  newest: 'instance.created_at DESC, instance.id',
  oldest: 'instance.created_at ASC, instance.id',
  due: 'instance.stage_due_at ASC NULLS LAST, instance.created_at DESC, instance.id',
};
const MAX_QUERY_LENGTH = 200;
const MAX_PAGE = 100;
const MAX_EXPORT = 10000;
const TICKET = /^(wf-)?0*(\d{1,9})$/i;
const OVERDUE = "instance.status = 'in_progress' AND instance.stage_due_at < now()";
const STATUS_LABELS = { in_progress: 'In progress', completed: 'Completed', rejected: 'Rejected', cancelled: 'Cancelled' };

function parseCount(value, fallback, max, name) {
  if (value === undefined) return fallback;
  const count = Number(value);
  if (typeof value !== 'string' || !/^\d+$/.test(value) || count > max) {
    throw new AppError(400, `${name} must be a number of at most ${max}`);
  }
  return count;
}

function parseChoice(value, choices, name) {
  if (value !== undefined && !(typeof value === 'string' && choices.includes(value))) {
    throw new AppError(400, `${name} must be one of: ${choices.join(', ')}`);
  }
  return value;
}

function parseId(value, name) {
  if (value !== undefined && !isUuid(value)) throw new AppError(400, `${name} must be a valid UUID`);
  return value;
}

function parseMoment(value, name) {
  if (value === undefined) return undefined;
  const moment = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) ? new Date(value) : null;
  if (!moment || Number.isNaN(moment.getTime())) {
    throw new AppError(400, `${name} must be a time such as 2027-01-31T00:00:00Z`);
  }
  return moment;
}

// Reads the filters from a query string.
function parseFilters(query) {
  const { q = '' } = query;
  if (typeof q !== 'string' || q.length > MAX_QUERY_LENGTH || !isStorableText(q)) {
    throw new AppError(400, `q must be text of at most ${MAX_QUERY_LENGTH} characters`);
  }
  return {
    words: q.trim().split(/\s+/).filter(Boolean),
    status: parseChoice(query.status, [...STATUSES, 'overdue'], 'status'),
    documentTypeId: parseId(query.documentTypeId, 'documentTypeId'),
    createdBy: parseId(query.createdBy, 'createdBy'),
    from: parseMoment(query.from, 'from'),
    to: parseMoment(query.to, 'to'),
    sort: parseChoice(query.sort, Object.keys(SORTS), 'sort') || 'newest',
  };
}

// Administrators see the whole company. Everyone else sees what they sent,
// claimed or acted on, and what is at a stage they belong to. That has to stay
// within what instanceAccessService lets them open.
function limitToVisible(query, userId) {
  const replaced = JSON.stringify([{ from: userId }]);
  const added = JSON.stringify([{ to: userId }]);
  query.where((visible) =>
    visible
      .where('instance.created_by', userId)
      .orWhere('instance.claimed_by', userId)
      .orWhereExists((acted) =>
        acted.from('stage_actions').whereRaw('stage_actions.workflow_instance_id = instance.id').where('stage_actions.actor_id', userId).select(db.raw('1')),
      )
      .orWhere((assigned) =>
        assigned.whereRaw('NOT instance.stage_handovers @> ?::jsonb', [replaced]).where((member) =>
          member
            .whereRaw('instance.stage_handovers @> ?::jsonb', [added])
            .orWhere('stage.assignee_user_id', userId)
            .orWhereIn('stage.assignee_role_id', db('user_roles').where({ user_id: userId }).select('role_id'))
            .orWhereExists((groups) =>
              groups
                .from('user_groups')
                .whereRaw('user_groups.group_id = stage.assignee_group_id')
                .whereRaw('(stage.assignee_group_level IS NULL OR user_groups.level = stage.assignee_group_level)')
                .where('user_groups.user_id', userId)
                .select(db.raw('1')),
            ),
        ),
      ),
  );
}

function matchWord(query, word) {
  const like = `%${word.replace(/[\\%_]/g, '\\$&')}%`;
  const ticket = TICKET.exec(word);
  query.where((match) => {
    // WF-12 can only be a ticket; 12 may be part of an answer as well.
    if (ticket) match.where('instance.ticket_number', Number(ticket[2]));
    if (ticket?.[1]) return;
    for (const column of ['type.name', 'creator.full_name', 'creator.email', 'stage.name']) {
      match.orWhere(column, 'ilike', like);
    }
    match.orWhereRaw('EXISTS (SELECT 1 FROM jsonb_each_text(instance.form_values) AS answer WHERE answer.value ILIKE ?)', [like]);
  });
}

// Everything but the status, which is counted separately.
function findInstances({ tenantId, userId, isAdmin }, filters) {
  const query = db('workflow_instances as instance')
    .join('document_types as type', 'type.id', 'instance.document_type_id')
    .leftJoin('workflow_stages as stage', function joinCurrentStage() {
      this.on('stage.workflow_template_id', '=', 'instance.workflow_template_id').andOn('stage.stage_order', '=', 'instance.current_stage_order');
    })
    .leftJoin('users as creator', 'creator.id', 'instance.created_by')
    .leftJoin('users as claimant', 'claimant.id', 'instance.claimed_by')
    .where('instance.tenant_id', tenantId);
  if (!isAdmin) limitToVisible(query, userId);
  if (filters.documentTypeId) query.where('instance.document_type_id', filters.documentTypeId);
  if (filters.createdBy) query.where('instance.created_by', filters.createdBy);
  if (filters.from) query.where('instance.created_at', '>=', filters.from);
  if (filters.to) query.where('instance.created_at', '<', filters.to);
  for (const word of filters.words) matchWord(query, word);
  return query;
}

function withStatus(query, status) {
  if (status === 'overdue') return query.whereRaw(OVERDUE);
  return status ? query.where('instance.status', status) : query;
}

function selectRows(query, sort) {
  return query
    .orderByRaw(SORTS[sort])
    .select(
      'instance.*',
      'type.name as document_type_name',
      'creator.email as creator_email',
      'creator.full_name as creator_name',
      'claimant.email as claimant_email',
      'claimant.full_name as claimant_name',
      db.raw('to_jsonb(stage) as "currentStage"'),
      db.raw(`(${OVERDUE}) IS TRUE as is_overdue`),
    );
}

async function searchInstances(viewer, query) {
  const filters = parseFilters(query);
  const limit = parseCount(query.limit, 25, MAX_PAGE, 'limit');
  const offset = parseCount(query.offset, 0, 1e9, 'offset');

  const [items, [counts]] = await Promise.all([
    selectRows(withStatus(findInstances(viewer, filters), filters.status), filters.sort).limit(limit).offset(offset),
    findInstances(viewer, filters).select(
      db.raw('count(*)::int as "all"'),
      db.raw(`(count(*) FILTER (WHERE ${OVERDUE}))::int as overdue`),
      ...STATUSES.map((status) => db.raw(`(count(*) FILTER (WHERE instance.status = '${status}'))::int as ${status}`)),
    ),
  ]);
  return { items, total: counts[filters.status || 'all'], counts };
}

function answerCell(field, value, t) {
  if (value === undefined) return null;
  switch (field.type) {
    case 'amount':
    case 'number':
      return { type: field.type, value };
    case 'date':
      return dateCell(value);
    case 'yes_no':
      return { type: 'text', value: value ? t('Yes') : t('No') };
    default:
      return { type: 'text', value };
  }
}

const labelOf = (field) => (field.currency ? `${field.label} (${field.currency})` : field.label);

// One column for each question ever asked in these requests, named as in the
// newest one.
function questionColumns(rows, t) {
  const newestFirst = [...rows].sort((a, b) => b.created_at - a.created_at);
  const questions = new Map();
  for (const field of newestFirst.flatMap((row) => row.form_fields)) {
    if (!questions.has(field.id)) questions.set(field.id, field);
  }
  return [...questions.values()].map((question) => ({
    header: labelOf(question),
    width: question.type === 'long_text' ? 50 : 20,
    cell: (row) => {
      const asked = row.form_fields.find((field) => field.id === question.id);
      return asked ? answerCell(asked, row.form_values[asked.id], t) : null;
    },
  }));
}

function answersColumn(t) {
  const write = (row) =>
    row.form_fields
      .filter((field) => Object.hasOwn(row.form_values, field.id))
      .map((field) => {
        const value = row.form_values[field.id];
        return `${labelOf(field)}: ${typeof value === 'boolean' ? (value ? t('Yes') : t('No')) : value}`;
      })
      .join('\n');
  return { header: t('Answers'), width: 50, cell: (row) => ({ type: 'text', value: write(row) }) };
}

async function exportInstances(viewer, query, t) {
  const filters = parseFilters(query);
  const timeZone = parseTimeZone(query.timeZone);
  const rows = await selectRows(withStatus(findInstances(viewer, filters), filters.status), filters.sort).limit(MAX_EXPORT + 1);
  if (rows.length > MAX_EXPORT) {
    throw new AppError(400, 'An Excel file can hold at most {limit} requests. Choose a shorter period or another filter.', { limit: MAX_EXPORT });
  }

  const text = (value) => ({ type: 'text', value });
  const columns = [
    { header: t('Ticket'), width: 13, cell: (row) => text(formatTicket(row)) },
    { header: t('Document type'), width: 26, cell: (row) => text(row.document_type_name) },
    { header: t('Status'), width: 13, cell: (row) => text(t(STATUS_LABELS[row.status])) },
    { header: t('Stage'), width: 22, cell: (row) => (row.status === 'in_progress' ? text(row.currentStage?.name) : null) },
    { header: t('Sent by'), width: 24, cell: (row) => text(row.creator_name || row.creator_email) },
    { header: t('Sent on'), width: 17, cell: (row) => momentCell(row.created_at, timeZone) },
    { header: t('Due'), width: 17, cell: (row) => momentCell(row.stage_due_at, timeZone) },
    { header: t('Finished on'), width: 17, cell: (row) => momentCell(row.finished_at, timeZone) },
    ...(filters.documentTypeId ? questionColumns(rows, t) : [answersColumn(t)]),
  ];
  return buildXlsx({ sheetName: t('Requests'), columns, rows: rows.map((row) => columns.map((column) => column.cell(row))) });
}

module.exports = { searchInstances, exportInstances };
