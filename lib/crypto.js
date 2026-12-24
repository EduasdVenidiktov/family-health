// Наскрізне шифрування: ключ виводиться з пароля родини і ніколи не залишає пристрій
const te = new TextEncoder();
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export const newSalt = () => b64(crypto.getRandomValues(new Uint8Array(16)));

export async function deriveKey(pass, saltB64) {
  const base = await crypto.subtle.importKey('raw', te.encode(pass.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: unb64(saltB64), iterations: 600000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function encryptBytes(key, buf) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, buf));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
  return out;
}
async function decryptBytes(key, buf) {
  const u = new Uint8Array(buf);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(0, 12) }, key, u.slice(12));
}
export const encryptBlob = async (key, blob) => new Blob([await encryptBytes(key, await blob.arrayBuffer())], { type: 'application/octet-stream' });
export const decryptBlob = async (key, blob, type) => new Blob([await decryptBytes(key, await blob.arrayBuffer())], { type });
export const makeCheck = async (key) => b64(await encryptBytes(key, te.encode('medkartka-ok')));
export async function verifyCheck(key, check) {
  try { return new TextDecoder().decode(await decryptBytes(key, unb64(check))) === 'medkartka-ok'; } catch { return false; }
}

// Запам'ятати ключ на цьому пристрої (незвантажуваний CryptoKey в IndexedDB)
const idb = () => new Promise((res, rej) => { const r = indexedDB.open('medkartka', 1); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
export async function saveKey(id, key) {
  try { const d = await idb(); await new Promise((res, rej) => { const t = d.transaction('k', 'readwrite'); t.objectStore('k').put(key, id); t.oncomplete = res; t.onerror = rej; }); } catch {}
}
export async function loadKey(id) {
  try { const d = await idb(); return await new Promise((res) => { const r = d.transaction('k').objectStore('k').get(id); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); }); } catch { return null; }
}
export async function forgetKey(id) {
  try { const d = await idb(); await new Promise((res) => { const t = d.transaction('k', 'readwrite'); t.objectStore('k').delete(id); t.oncomplete = res; t.onerror = res; }); } catch {}
}
