// Шифрование: AES-GCM, ключи выводятся из пароля ведущего или кода комнаты.
const te = new TextEncoder(), td = new TextDecoder();
const hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
export const b64 = b => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
export const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function stretch(secret, salt, iterations, bytes) {
  const k = await crypto.subtle.importKey('raw', te.encode(secret), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, k, bytes * 8));
}
const aes = raw => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

export const normPassword = p => p.toLowerCase().replace(/[^a-z0-9]/g, '');
export const normCode = c => c.toUpperCase().replace(/[^A-Z0-9]/g, '');

export async function deriveHost(password, saltB64) {
  const b = await stretch(normPassword(password), unb64(saltB64), 600000, 80);
  return { bankKey: await aes(b.slice(0, 32)), key: await aes(b.slice(32, 64)), topic: 'kpe/' + hex(b.slice(64)) };
}
export async function deriveRoom(code) {
  const b = await stretch(normCode(code), te.encode('kviz-pro-evu/room'), 100000, 48);
  return { key: await aes(b.slice(0, 32)), topic: 'kpe/' + hex(b.slice(32)) };
}
export async function seal(key, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(JSON.stringify(obj))));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv); out.set(ct, 12);
  return out;
}
export async function open(key, bytes) {
  bytes = new Uint8Array(bytes);
  return JSON.parse(td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12))));
}
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function randomCode(n) {
  let s = '';
  while (s.length < n) for (const x of crypto.getRandomValues(new Uint8Array(n))) if (x < 248 && s.length < n) s += ALPHABET[x % 31];
  return s;
}
