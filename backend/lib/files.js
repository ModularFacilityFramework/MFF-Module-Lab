// Files attached to equipment, and the "cloud files" folder they can be copied
// from. Both folders come from core's .env through coreApi.getModuleConfig():
//   MODULE_LAB_FILES_PATH        where Lab keeps the attached files
//   MODULE_LAB_CLOUD_FILES_PATH  the server folder the browser lists and copies from
// Only a bare file name is kept in the database. No server path is ever sent out.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { fail } = require('./db');

const MAX_BYTES = 50 * 1024 * 1024;
const MAX_LISTED = 2000;
// The manual and the SOP are documents; the picture is an image.
const DOCUMENT_TYPES = ['.pdf', '.doc', '.docx', '.txt', '.jpg', '.jpeg', '.png'];
const PICTURE_TYPES = ['.jpg', '.jpeg', '.png', '.webp'];

const allowedName = (name, slot) =>
  (slot === 'picture' ? PICTURE_TYPES : DOCUMENT_TYPES).includes(path.extname(name).toLowerCase());

const wrongType = (slot) => (slot === 'picture'
  ? fail(400, 'Only JPG, PNG and WebP pictures can be used.')
  : fail(400, 'Only PDF, Word, text, JPG and PNG files can be attached.'));
const tooLarge = () => fail(413, 'The file is larger than 50 MB.');

function configuredFolder(config, key, what) {
  const folder = String(config[key] || '').trim();
  if (!path.isAbsolute(folder)) throw fail(503, `The ${what} has not been set up. Ask an administrator.`);
  return folder;
}

const storeFolder = (config) => configuredFolder(config, 'FILES_PATH', 'folder for attached files');
const cloudFolder = (config) => configuredFolder(config, 'CLOUD_FILES_PATH', 'cloud files folder');

// A stored value is used only if it is a plain file name.
const isBareName = (name) =>
  typeof name === 'string' && name !== '' && !name.startsWith('.') && !name.includes('\0') && path.basename(name) === name;

// The name a new file is stored under. What follows "--" is the person's own name
// for it, made safe, and is what a download is called.
function storedName(slot, original) {
  const extension = path.extname(original).toLowerCase();
  const stem = path.basename(original, path.extname(original))
    .replace(/[^\p{L}\p{N} ._()-]+/gu, '_')
    .replace(/^[. _]+/, '')
    .slice(0, 80)
    .trim();
  return `${slot}-${Date.now()}-${crypto.randomBytes(5).toString('hex')}--${stem || 'file'}${extension}`;
}

const downloadName = (stored) => {
  const match = /^(?:manual|sop|picture)-\d+-[0-9a-f]+--(.+)$/.exec(stored);
  return match ? match[1] : stored;
};

// Writes data as a new file and returns the name it was given.
async function save(config, slot, originalName, data) {
  if (typeof originalName !== 'string' || !allowedName(originalName, slot)) throw wrongType(slot);
  if (!data || data.length === 0) throw fail(400, 'That file is empty.');
  if (data.length > MAX_BYTES) throw tooLarge();
  const folder = storeFolder(config);
  const name = storedName(slot, originalName);
  await fs.promises.mkdir(folder, { recursive: true });
  await fs.promises.writeFile(path.join(folder, name), data, { flag: 'wx' });
  return name;
}

// The open file and its size, or a 404. A link is never followed.
async function openStored(config, name) {
  const missing = () => fail(404, 'The file is not on the server.');
  if (!isBareName(name)) throw missing();
  return openRegular(path.join(storeFolder(config), name), missing);
}

async function openRegular(file, missing) {
  let handle;
  try {
    // NONBLOCK: opening a pipe left in a folder must not hang the request.
    handle = await fs.promises.open(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const stat = await handle.stat();
    if (!stat.isFile()) throw missing();
    return { handle, size: stat.size };
  } catch (err) {
    if (handle) await handle.close().catch(() => {});
    throw err.status ? err : missing();
  }
}

// Removing is best effort: a file left behind must not undo a saved change.
async function remove(config, name) {
  if (!isBareName(name)) return;
  try {
    await fs.promises.unlink(path.join(storeFolder(config), name));
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('[lab] could not remove an attached file:', err.message);
  }
}

// True when `target` is `base` or inside it. Both are real paths.
function isInside(base, target) {
  const relative = path.relative(base, target);
  return relative === '' || (!path.isAbsolute(relative) && relative.split(path.sep)[0] !== '..');
}

// No hidden file or folder, also when reached through a link.
const hasHidden = (base, target) => path.relative(base, target).split(path.sep).some(part => part.startsWith('.'));

// A path typed by a browser, relative to the cloud folder, to its real path.
// Refuses absolute paths, "..", and links that lead out of the folder.
async function cloudResolve(config, relative) {
  const folder = cloudFolder(config);
  if (typeof relative !== 'string' || relative.includes('\0') || path.isAbsolute(relative)) {
    throw fail(400, 'That path is not allowed.');
  }
  const parts = relative.split('/').filter(part => part !== '');
  if (parts.some(part => part.startsWith('.'))) throw fail(400, 'That path is not allowed.');

  let base;
  try {
    base = await fs.promises.realpath(folder);
  } catch (err) {
    console.error('[lab] the cloud files folder cannot be read:', err.message);
    throw fail(503, 'The cloud files folder cannot be read. Ask an administrator.');
  }
  let real;
  try {
    real = await fs.promises.realpath(path.join(base, ...parts));
  } catch {
    throw fail(404, 'That file or folder no longer exists.');
  }
  if (!isInside(base, real) || hasHidden(base, real)) throw fail(403, 'That path is outside the cloud files folder.');
  return { base, real, parts };
}

// The folders and attachable files directly in one cloud folder.
async function cloudList(config, relative, slot) {
  const { base, real, parts } = await cloudResolve(config, relative);
  let names;
  try {
    names = await fs.promises.readdir(real);
  } catch {
    throw fail(404, 'That folder cannot be read.');
  }
  const items = [];
  for (const name of names) {
    if (items.length >= MAX_LISTED) break;
    if (name.startsWith('.')) continue;
    try {
      const target = await fs.promises.realpath(path.join(real, name));
      if (!isInside(base, target) || hasHidden(base, target)) continue;
      const stat = await fs.promises.stat(target);
      if (stat.isDirectory()) {
        items.push({ name, type: 'directory', size: null, modified: stat.mtime.toISOString() });
      } else if (stat.isFile() && allowedName(name, slot) && allowedName(target, slot)) {
        items.push({ name, type: 'file', size: stat.size, modified: stat.mtime.toISOString() });
      }
    } catch {
      // A broken link or an entry that cannot be looked at is left out.
    }
  }
  items.sort((a, b) =>
    (a.type === b.type ? a.name.localeCompare(b.name, 'en', { numeric: true }) : a.type === 'directory' ? -1 : 1));
  return { path: parts.join('/'), items };
}

// The contents and name of a cloud file that may be attached.
async function cloudRead(config, relative, slot) {
  const { base, real, parts } = await cloudResolve(config, relative);
  const name = parts[parts.length - 1];
  if (!name || !allowedName(name, slot) || !allowedName(real, slot)) throw wrongType(slot);
  const { handle, size } = await openRegular(real, () => fail(404, 'That file no longer exists.'));
  try {
    // Where the opened file really is, in case a folder on the way was swapped
    // for a link after the path was checked (Linux).
    if (process.platform === 'linux' && !isInside(base, await fs.promises.readlink(`/proc/self/fd/${handle.fd}`))) {
      throw fail(403, 'That path is outside the cloud files folder.');
    }
    if (size > MAX_BYTES) throw tooLarge();
    return { name, data: await handle.readFile() };
  } finally {
    await handle.close();
  }
}

module.exports = {
  MAX_BYTES, tooLarge, downloadName, save, openStored, remove, cloudList, cloudRead
};
