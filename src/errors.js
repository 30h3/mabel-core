export class CoreError extends Error {
  constructor(status, code, message = code) { super(message); this.status = status; this.code = code; }
}
export function requireValue(ok, message, status = 400) {
  if (!ok) throw new CoreError(status, status === 400 ? 'invalid' : message, message);
}
export function string(value, name, max = 8000) {
  requireValue(typeof value === 'string' && value.trim().length > 0 && value.length <= max, `${name} must be nonempty text, at most ${max} characters`);
  return value.trim();
}
export const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export function fields(value, allowed) {
  requireValue(object(value) && Object.keys(value).every(k => allowed.includes(k)), `Expected only: ${allowed.join(', ')}`);
}
