import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DELIVERABLE_DIR = path.resolve(__dirname, '../../uploads/task-deliverables');
export const MAX_TASK_DELIVERABLE_BYTES = 20 * 1024 * 1024;

export const sanitizeDeliverableName = (value) =>
  path.basename(String(value || '').trim()).replace(/[\r\n\0]/g, '').slice(0, 200) || 'deliverable';

function resolveStoredPath(storedKey) {
  const key = String(storedKey || '').trim();
  if (!key || path.basename(key) !== key || key.includes('..')) {
    const error = new Error('Invalid deliverable file reference.');
    error.status = 400;
    throw error;
  }
  const resolved = path.resolve(DELIVERABLE_DIR, key);
  if (!resolved.startsWith(`${DELIVERABLE_DIR}${path.sep}`)) {
    const error = new Error('Invalid deliverable file path.');
    error.status = 400;
    throw error;
  }
  return resolved;
}

export async function saveTaskDeliverable({ originalName, mimeType, buffer }) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    const error = new Error('The uploaded file is empty.');
    error.status = 400;
    throw error;
  }
  if (buffer.length > MAX_TASK_DELIVERABLE_BYTES) {
    const error = new Error('Deliverable exceeds the 20 MB file size limit.');
    error.status = 413;
    throw error;
  }
  const safeName = sanitizeDeliverableName(originalName);
  const ext = path.extname(safeName).toLowerCase();
  const normalizedMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  const resolvedMime = ext === '.pdf' ? 'application/pdf' : normalizedMime || 'application/octet-stream';
  if (ext === '.pdf' && normalizedMime && normalizedMime !== 'application/pdf' && normalizedMime !== 'application/octet-stream') {
    const error = new Error('The uploaded PDF has an invalid content type.');
    error.status = 400;
    throw error;
  }
  await fs.mkdir(DELIVERABLE_DIR, { recursive: true });
  const storedKey = `task-del-${crypto.randomUUID()}${ext}`;
  await fs.writeFile(resolveStoredPath(storedKey), buffer, { flag: 'wx' });
  return { storedKey, originalName: safeName, mimeType: resolvedMime, fileSize: buffer.length };
}

export const readTaskDeliverable = (storedKey) => fs.readFile(resolveStoredPath(storedKey));
export const deleteTaskDeliverable = (storedKey) => fs.unlink(resolveStoredPath(storedKey));
