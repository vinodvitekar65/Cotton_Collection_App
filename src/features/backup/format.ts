export type BackupEnvelope = {
  format: 'kapus-sqlite-backup';
  schemaVersion: number;
  createdAt: string;
  sha256: string;
  data: string;
};

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function encodeBase64(bytes: Uint8Array): string {
  let result = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const hasB = i + 1 < bytes.length;
    const hasC = i + 2 < bytes.length;
    const b = hasB ? bytes[i + 1] : 0;
    const c = hasC ? bytes[i + 2] : 0;
    result += ALPHABET[a >> 2] + ALPHABET[((a & 3) << 4) | (b >> 4)];
    result += hasB ? ALPHABET[((b & 15) << 2) | (c >> 6)] : '=';
    result += hasC ? ALPHABET[c & 63] : '=';
  }
  return result;
}

export function decodeBase64(value: string): Uint8Array {
  if (value.length % 4 !== 0 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new Error('Backup file contains invalid binary data.');
  }
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  const bytes = new Uint8Array((value.length / 4) * 3 - padding);
  let offset = 0;
  for (let i = 0; i < value.length; i += 4) {
    const a = ALPHABET.indexOf(value[i]);
    const b = ALPHABET.indexOf(value[i + 1]);
    const c = value[i + 2] === '=' ? 0 : ALPHABET.indexOf(value[i + 2]);
    const d = value[i + 3] === '=' ? 0 : ALPHABET.indexOf(value[i + 3]);
    if (offset < bytes.length) bytes[offset++] = (a << 2) | (b >> 4);
    if (offset < bytes.length) bytes[offset++] = ((b & 15) << 4) | (c >> 2);
    if (offset < bytes.length) bytes[offset++] = ((c & 3) << 6) | d;
  }
  return bytes;
}

export function parseBackupEnvelope(json: string): BackupEnvelope {
  let value: unknown;
  try { value = JSON.parse(json); } catch { throw new Error('Backup file is not valid JSON.'); }
  if (!value || typeof value !== 'object') throw new Error('Backup file format is not supported.');
  const envelope = value as Partial<BackupEnvelope>;
  if (envelope.format !== 'kapus-sqlite-backup' || typeof envelope.data !== 'string' || typeof envelope.sha256 !== 'string' || typeof envelope.schemaVersion !== 'number') {
    throw new Error('Backup file format is not supported.');
  }
  return envelope as BackupEnvelope;
}
