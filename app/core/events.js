'use strict';
/* 变更事件总线。事件格式 {rev, type, projectPath?, origin}。
 * subscribe 立即收到每条事件；subscribeBatch 收到 delayMs 内合并后的一批。 */

const EVENT_TYPES = ['projects', 'notes', 'ledger', 'files', 'config', 'active', 'status'];

function createEventBus(opts) {
  const o = opts || {};
  const delayMs = o.delayMs != null ? o.delayMs : 100;
  const logger = o.logger;
  const subs = new Set();
  const batchSubs = new Set();
  let rev = 0;
  let pending = [];
  let timer = null;

  const call = (fn, arg) => {
    try { fn(arg); } catch (e) { if (logger) logger.error('events', '事件订阅处理失败', e); }
  };
  function flush() {
    clearTimeout(timer);
    timer = null;
    if (!pending.length) return;
    const batch = pending;
    pending = [];
    for (const fn of Array.from(batchSubs)) call(fn, batch);
  }
  function emit(type, projectPath, origin) {
    if (EVENT_TYPES.indexOf(type) < 0) throw new Error('未知事件类型：' + type);
    const ev = { rev: ++rev, type, origin: origin || 'desktop' };
    if (projectPath) ev.projectPath = projectPath;
    for (const fn of Array.from(subs)) call(fn, ev);
    if (batchSubs.size) {
      const key = (e) => e.type + '|' + String(e.projectPath || '').toLowerCase() + '|' + e.origin;
      pending = pending.filter((e) => key(e) !== key(ev));
      pending.push(ev);
      if (!timer) { timer = setTimeout(flush, delayMs); if (timer.unref) timer.unref(); }
    }
    return ev;
  }
  return {
    emit, flush,
    getRev: () => rev,
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    subscribeBatch(fn) { batchSubs.add(fn); return () => batchSubs.delete(fn); },
    close() { clearTimeout(timer); timer = null; pending = []; subs.clear(); batchSubs.clear(); }
  };
}

module.exports = { createEventBus, EVENT_TYPES };
