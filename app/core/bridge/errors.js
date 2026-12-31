'use strict';
/* 接口错误与参数校验。 */

const CODES = ['UNAUTHORIZED', 'BAD_REQUEST', 'UNSUPPORTED_VERSION', 'NOT_FOUND', 'FORBIDDEN_PATH', 'CONFLICT', 'DATA_CORRUPT', 'LOCKED', 'IO_ERROR', 'INTERNAL'];

class BridgeError extends Error {
  constructor(code, message, data) { super(message); this.code = code; this.data = data; this.bridge = true; }
}
const fail = (code, message, data) => { throw new BridgeError(code, message, data); };
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const zh = (msg, fallback) => (/[\u4e00-\u9fa5]/.test(String(msg || '')) ? String(msg) : fallback + (msg ? '：' + msg : ''));

/* 把存储层的失败转成接口错误。 */
function fromStore(res) {
  const code = res && res.code;
  const msg = (res && (res.error || res.message)) || '';
  if (code === 'DATA_CORRUPT') fail('DATA_CORRUPT', zh(msg, '数据文件已损坏'));
  if (code === 'LOCKED' || code === 'CONFLICT_BUSY') fail('LOCKED', zh(msg, '文件正被其他程序写入，请稍后重试'));
  fail('IO_ERROR', zh(msg, '读写文件失败'));
}

function str(p, k, opts) {
  const o = opts || {};
  const v = has(p, k) ? p[k] : undefined;
  if (v === undefined || v === null) { if (o.required) fail('BAD_REQUEST', '缺少参数：' + k); return undefined; }
  if (typeof v !== 'string') fail('BAD_REQUEST', '参数类型错误：' + k);
  if (o.required && !v) fail('BAD_REQUEST', '缺少参数：' + k);
  if (v.length > (o.max || 4096)) fail('BAD_REQUEST', '参数过长：' + k);
  return v;
}
function bool(p, k) {
  const v = has(p, k) ? p[k] : undefined;
  if (v === undefined || v === null) return false;
  if (typeof v !== 'boolean') fail('BAD_REQUEST', '参数类型错误：' + k);
  return v;
}
function num(p, k) {
  const v = has(p, k) ? p[k] : undefined;
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'number' || !Number.isFinite(v)) fail('BAD_REQUEST', '参数类型错误：' + k);
  return v;
}

module.exports = { CODES, BridgeError, fail, has, isObj, zh, fromStore, str, bool, num };
