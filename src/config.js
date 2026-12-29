import { resolve } from 'node:path';
import { requireValue } from './errors.js';

export function endpoint(value, name) {
  if (!value) return '';
  let url;
  try { url = new URL(value); } catch { throw new Error(`${name} must be an absolute HTTP(S) URL`); }
  requireValue(['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash, `Invalid ${name}`);
  return url.href.replace(/\/$/, '');
}
export function config(env = process.env) {
  const ownerToken = env.CORE_OWNER_TOKEN || '';
  requireValue(ownerToken.length >= 32, 'Run npm run setup, or set CORE_OWNER_TOKEN to at least 32 characters');
  requireValue(!env.CORE_BRIDGE_TOKEN || (env.CORE_BRIDGE_TOKEN.length>=32 && env.CORE_BRIDGE_TOKEN!==ownerToken), 'CORE_BRIDGE_TOKEN must be distinct from the owner token and at least 32 characters');
  const port = Number(env.CORE_PORT || 8137);
  requireValue(Number.isInteger(port) && port >= 0 && port <= 65535, 'Invalid CORE_PORT');
  const zone = env.CORE_TIMEZONE || 'UTC';
  new Intl.DateTimeFormat('en', {timeZone: zone});
  return {
    dataDir: resolve(env.CORE_DATA_DIR || './data'), ownerToken, host: env.CORE_HOST || '127.0.0.1', port, zone,
    origins: (env.CORE_ORIGINS || '').split(',').filter(Boolean).map(x => new URL(x).origin),
    bridgeToken: env.CORE_BRIDGE_TOKEN || '', extension: env.CORE_EXTENSION || '',
    stream:env.CORE_MODEL_STREAM==='1',thinkingOption:env.CORE_MODEL_THINKING_OPTION==='1',
    providerUrl: endpoint(env.CORE_MODEL_URL || '', 'CORE_MODEL_URL'), model: env.CORE_MODEL || '', providerKey: env.CORE_MODEL_KEY || '',
    haUrl: endpoint(env.CORE_HA_URL || '', 'CORE_HA_URL'), haToken: env.CORE_HA_TOKEN || '',
    entities: (env.CORE_HA_ENTITIES || '').split(',').map(s => s.trim()).filter(Boolean),
    sttUrl: endpoint(env.CORE_STT_URL || '', 'CORE_STT_URL'), sttModel: env.CORE_STT_MODEL || '', sttKey: env.CORE_STT_KEY || '',
    ttsUrl: endpoint(env.CORE_TTS_URL || '', 'CORE_TTS_URL'), ttsModel: env.CORE_TTS_MODEL || '', ttsVoice: env.CORE_TTS_VOICE || '', ttsKey: env.CORE_TTS_KEY || '',
  };
}
