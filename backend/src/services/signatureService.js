const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('../config/db');
const AppError = require('../utils/AppError');
const { parseSignatureImage, toDataUrl } = require('../utils/signatureImage');
const { readStoredFile } = require('./fileStorageService');

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

async function getOwnSignature(tenantId, userId) {
  const row = await db('user_signatures').where({ tenant_id: tenantId, user_id: userId }).first('image');
  return { image: row ? toDataUrl(row.image) : null };
}

async function saveOwnSignature(tenantId, userId, image) {
  const file = parseSignatureImage(image);
  await db('user_signatures')
    .insert({ tenant_id: tenantId, user_id: userId, image: file })
    .onConflict('user_id')
    .merge({ image: file, updated_at: db.fn.now() });
  return getOwnSignature(tenantId, userId);
}

async function removeOwnSignature(tenantId, userId) {
  await db('user_signatures').where({ tenant_id: tenantId, user_id: userId }).del();
}

// Makes sure it is really this person who signs, and returns their signature.
// `input` is { password, image }; without an image the saved one is used.
async function prepareSignature(tenantId, userId, input, origin) {
  if (!input) return null;
  const user = await db('users').where({ tenant_id: tenantId, id: userId }).first('email', 'full_name', 'password_hash');
  const isRight = typeof input.password === 'string' && (await bcrypt.compare(input.password, user.password_hash));
  if (!isRight) {
    const refusal = new AppError(400, 'The password is not correct');
    refusal.isWrongPassword = true;
    throw refusal;
  }

  let image;
  if (input.image !== undefined && input.image !== null) {
    image = parseSignatureImage(input.image);
  } else {
    image = (await db('user_signatures').where({ tenant_id: tenantId, user_id: userId }).first('image'))?.image;
    if (!image) throw new AppError(400, 'Draw your signature, or choose a picture of it');
  }
  return {
    signer_id: userId,
    signer_name: user.full_name || user.email,
    signer_email: user.email,
    image,
    ip_address: origin?.ip || null,
    user_agent: origin?.userAgent ? String(origin.userAgent).slice(0, 500) : null,
  };
}

// The document as it is now, by its fingerprint. Null when there is none.
async function identifyDocument(instance, conn = db) {
  if (!instance.template_file_version_id) return null;
  const version =
    (await conn('instance_versions')
      .where({ tenant_id: instance.tenant_id, workflow_instance_id: instance.id })
      .orderBy('version_number', 'desc')
      .first('version_number', 'file_path', 'content')) || {
      ...(await conn('template_file_versions')
        .where({ tenant_id: instance.tenant_id, id: instance.template_file_version_id })
        .first('file_path', 'content')),
      version_number: 0,
    };
  const data = version.file_path ? await readStoredFile(version.file_path) : JSON.stringify(version.content);
  return { versionNumber: version.version_number, sha256: sha256(data) };
}

async function recordSignature(trx, instance, stage, signature, onBehalfOfId) {
  const document = await identifyDocument(instance, trx);
  await trx('signatures').insert({
    ...signature,
    tenant_id: instance.tenant_id,
    workflow_instance_id: instance.id,
    stage_order: stage.stage_order,
    stage_name: stage.name,
    on_behalf_of_id: onBehalfOfId,
    version_number: document?.versionNumber ?? null,
    document_sha256: document?.sha256 ?? null,
  });
}

// The stages from `fromStageOrder` on have to be done again.
async function voidSignatures(trx, instance, fromStageOrder) {
  await trx('signatures')
    .where({ tenant_id: instance.tenant_id, workflow_instance_id: instance.id, voided_at: null })
    .where('stage_order', '>=', fromStageOrder)
    .update({ voided_at: trx.fn.now() });
}

function findSignatures(instance) {
  return db('signatures')
    .leftJoin('users as principal', 'principal.id', 'signatures.on_behalf_of_id')
    .where({ 'signatures.tenant_id': instance.tenant_id, workflow_instance_id: instance.id })
    .orderBy('signed_at')
    .select('signatures.*', db.raw('COALESCE(principal.full_name, principal.email) as on_behalf_of_name'));
}

// For everyone who can open the request; where someone signed stays private.
async function listSignatures(instance) {
  return (await findSignatures(instance)).map((row) => ({
    id: row.id,
    stageOrder: row.stage_order,
    stageName: row.stage_name,
    signerName: row.signer_name,
    onBehalfOfName: row.on_behalf_of_name,
    signedAt: row.signed_at,
    isVoided: row.voided_at !== null,
    image: toDataUrl(row.image),
  }));
}

module.exports = {
  getOwnSignature,
  saveOwnSignature,
  removeOwnSignature,
  prepareSignature,
  identifyDocument,
  recordSignature,
  voidSignatures,
  findSignatures,
  listSignatures,
};
