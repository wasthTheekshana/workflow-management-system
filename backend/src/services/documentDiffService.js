const { diffArrays } = require('diff');
const db = require('../config/db');
const AppError = require('../utils/AppError');
const { assertUuid } = require('../utils/validation');
const { assertHasDocument } = require('../utils/requestForm');
const { readStoredDocumentText } = require('./documentTextService');

function extractText(content) {
  if (content === null || content === undefined) return '';
  if (typeof content === 'string') {
    try {
      const parsed = JSON.parse(content);
      if (typeof parsed === 'object' && parsed !== null) {
        return extractTextFromNode(parsed);
      }
      return content;
    } catch {
      // Strip HTML tags if HTML string
      return content.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    }
  }
  if (typeof content === 'object') {
    return extractTextFromNode(content);
  }
  return String(content);
}

function extractTextFromNode(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.text) return node.text;
  if (Array.isArray(node)) {
    return node.map(extractTextFromNode).join('\n');
  }
  if (Array.isArray(node.content)) {
    const isBlock = ['paragraph', 'heading', 'bulletList', 'orderedList', 'listItem', 'blockquote'].includes(node.type);
    const joined = node.content.map(extractTextFromNode).join('');
    return isBlock ? `${joined}\n` : joined;
  }
  return '';
}

// Myers diff: cost grows with the number of changes, not with document size
// squared. Past the time limit it falls back to marking everything between
// the first and last difference as replaced: coarser, but never "identical".
const DIFF_TIMEOUT_MS = 2000;

function diffSequences(a, b) {
  const chunks = diffArrays(a, b, { timeout: DIFF_TIMEOUT_MS });
  if (chunks) {
    return chunks.map((c) => ({ type: c.added ? 'added' : c.removed ? 'removed' : 'unchanged', items: c.value }));
  }

  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  return [
    { type: 'unchanged', items: a.slice(0, start) },
    { type: 'removed', items: a.slice(start, a.length - end) },
    { type: 'added', items: b.slice(start, b.length - end) },
    { type: 'unchanged', items: a.slice(a.length - end) },
  ].filter((chunk) => chunk.items.length > 0);
}

function computeWordDiff(textA, textB) {
  const tokenize = (text) => (text || '').match(/\s+|[^\s\w]+|\w+/g) || [];
  return diffSequences(tokenize(textA), tokenize(textB)).map(({ type, items }) => ({ type, text: items.join('') }));
}

function computeLineDiff(textA, textB) {
  const splitLines = (text) => (text || '').split(/\r?\n/);
  let lineNumA = 0;
  let lineNumB = 0;
  return diffSequences(splitLines(textA), splitLines(textB)).flatMap(({ type, items }) =>
    items.map((line) => ({
      type,
      line,
      lineNumA: type === 'added' ? null : ++lineNumA,
      lineNumB: type === 'removed' ? null : ++lineNumB,
    })),
  );
}

// A version holds either rich-text content or a stored file, never both.
async function getVersionText(version, label) {
  if (!version) return '';
  return version.file_path ? readStoredDocumentText(version.file_path, label) : extractText(version.content);
}

async function listInstanceVersions(tenantId, instanceId) {
  assertUuid(instanceId, 'instanceId');
  const instance = await db('workflow_instances').where({ tenant_id: tenantId, id: instanceId }).first();
  if (!instance) {
    throw new AppError(404, 'Workflow instance not found');
  }

  const versions = await db('instance_versions')
    .leftJoin('users', function () {
      this.on('users.id', '=', 'instance_versions.uploaded_by')
        .andOn('users.tenant_id', '=', 'instance_versions.tenant_id');
    })
    .where({
      'instance_versions.tenant_id': tenantId,
      'instance_versions.workflow_instance_id': instanceId,
    })
    .select(
      'instance_versions.id',
      'instance_versions.version_number',
      'instance_versions.file_path',
      'instance_versions.created_at',
      'instance_versions.uploaded_by',
      'users.email as uploader_email',
      db.raw("instance_versions.content is not null as has_content"),
    )
    .orderBy('instance_versions.version_number', 'asc');

  return versions;
}

async function compareInstanceVersions(tenantId, instanceId, fromVer, toVer) {
  assertUuid(instanceId, 'instanceId');
  const instance = await db('workflow_instances').where({ tenant_id: tenantId, id: instanceId }).first();
  if (!instance) {
    throw new AppError(404, 'Workflow instance not found');
  }
  assertHasDocument(instance);

  const allVersions = await db('instance_versions')
    .leftJoin('users', function () {
      this.on('users.id', '=', 'instance_versions.uploaded_by')
        .andOn('users.tenant_id', '=', 'instance_versions.tenant_id');
    })
    .where({
      'instance_versions.tenant_id': tenantId,
      'instance_versions.workflow_instance_id': instanceId,
    })
    .select(
      'instance_versions.*',
      'users.email as uploader_email',
    )
    .orderBy('instance_versions.version_number', 'asc');

  if (allVersions.length === 0) {
    // Check if initial template version exists
    const templateVersion = await db('template_file_versions')
      .where({ tenant_id: tenantId, id: instance.template_file_version_id })
      .first();

    const rawText = await getVersionText(templateVersion, 'The original template');
    return {
      fromVersion: 0,
      toVersion: 0,
      stats: { additions: 0, deletions: 0, changes: 0 },
      wordDiff: [{ type: 'unchanged', text: rawText }],
      lineDiff: rawText.split('\n').map((line, idx) => ({ type: 'unchanged', line, lineNumA: idx + 1, lineNumB: idx + 1 })),
      v1RawText: rawText,
      v2RawText: rawText,
      fromAuthor: 'Template',
      toAuthor: 'Template',
    };
  }

  // Resolve version numbers
  const maxVer = allVersions[allVersions.length - 1].version_number;
  const targetToVer = toVer !== undefined && toVer !== null ? Number(toVer) : maxVer;
  const targetFromVer = fromVer !== undefined && fromVer !== null ? Number(fromVer) : Math.max(0, targetToVer - 1);

  let fromVersionRow;
  let v1Author = 'Initial Template';
  let v1Created = null;

  if (targetFromVer === 0) {
    fromVersionRow = await db('template_file_versions')
      .where({ tenant_id: tenantId, id: instance.template_file_version_id })
      .first();
    v1Created = fromVersionRow ? fromVersionRow.created_at : null;
  } else {
    const match1 = allVersions.find((v) => v.version_number === targetFromVer);
    if (!match1) {
      throw new AppError(404, 'Version {number} not found for this workflow instance', { number: targetFromVer });
    }
    fromVersionRow = match1;
    v1Author = match1.uploader_email || 'Unknown';
    v1Created = match1.created_at;
  }

  const match2 = allVersions.find((v) => v.version_number === targetToVer);
  if (!match2) {
    throw new AppError(404, 'Version {number} not found for this workflow instance', { number: targetToVer });
  }
  const v2Author = match2.uploader_email || 'Unknown';
  const v2Created = match2.created_at;

  const textA = await getVersionText(
    fromVersionRow,
    targetFromVer === 0 ? { text: 'The original template' } : { text: 'Version {number}', values: { number: targetFromVer } },
  );
  const textB = await getVersionText(match2, { text: 'Version {number}', values: { number: targetToVer } });

  const wordDiff = computeWordDiff(textA, textB);
  const lineDiff = computeLineDiff(textA, textB);

  let additions = 0;
  let deletions = 0;
  for (const chunk of wordDiff) {
    if (chunk.type === 'added') additions += chunk.text.trim().split(/\s+/).filter(Boolean).length || 1;
    if (chunk.type === 'removed') deletions += chunk.text.trim().split(/\s+/).filter(Boolean).length || 1;
  }

  return {
    fromVersion: targetFromVer,
    toVersion: targetToVer,
    fromAuthor: v1Author,
    toAuthor: v2Author,
    fromCreated: v1Created,
    toCreated: v2Created,
    stats: {
      additions,
      deletions,
      changes: additions + deletions,
    },
    wordDiff,
    lineDiff,
    v1RawText: textA,
    v2RawText: textB,
  };
}

module.exports = {
  extractText,
  computeWordDiff,
  computeLineDiff,
  listInstanceVersions,
  compareInstanceVersions,
};

