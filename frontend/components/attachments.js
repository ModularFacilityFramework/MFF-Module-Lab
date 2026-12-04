// Attached files, browser side. The server checks the same rules again.
export const ACCEPT = '.pdf,.doc,.docx,.txt,.jpg,.jpeg,.png';
const MAX_BYTES = 50 * 1024 * 1024;

// Why a chosen file cannot be attached, or '' when it can.
export function refusal(file) {
  const dot = file.name.lastIndexOf('.');
  if (dot < 0 || !ACCEPT.split(',').includes(file.name.slice(dot).toLowerCase())) {
    return 'Only PDF, Word, text, JPG and PNG files can be attached.';
  }
  if (file.size === 0) return 'That file is empty.';
  if (file.size > MAX_BYTES) return 'The file is larger than 50 MB.';
  return '';
}

// The person's own name for a stored file; files from the old app have none.
export function displayName(stored) {
  const match = /^(?:manual|sop)-\d+-[0-9a-f]+--(.+)$/.exec(stored || '');
  return match ? match[1] : stored || '';
}

export const filesUrl = (id, slot) => `/lab/equipment/${id}/files/${slot}`;

export const uploadFile = (api, id, slot, file) =>
  api.post(filesUrl(id, slot), file, {
    params: { name: file.name },
    headers: { 'Content-Type': 'application/octet-stream' }
  });

// Why a download failed. With a blob asked for, the server's words are in a blob.
async function downloadError(err) {
  try {
    const data = err.response.data;
    const body = typeof data.text === 'function' ? JSON.parse(await data.text()) : data;
    return body.error || '';
  } catch {
    return '';
  }
}

// Resolves with '' or with why it failed.
export async function downloadFile(api, id, slot, stored) {
  try {
    const response = await api.get(filesUrl(id, slot), { responseType: 'blob' });
    const url = window.URL.createObjectURL(response.data);
    const link = document.createElement('a');
    link.href = url;
    link.download = displayName(stored);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => window.URL.revokeObjectURL(url), 10000);
    return '';
  } catch (err) {
    return (await downloadError(err)) || 'The file could not be downloaded.';
  }
}
