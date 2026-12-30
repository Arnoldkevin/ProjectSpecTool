'use strict';
/* 扫描工作线程：只执行 scan-core 中的只读任务。 */
const { parentPort } = require('worker_threads');
const { TASKS } = require('./scan-core');

parentPort.on('message', (msg) => {
  try {
    const fn = TASKS[msg.task];
    if (!fn) throw new Error('未知扫描任务：' + msg.task);
    parentPort.postMessage({ id: msg.id, ok: true, result: fn(msg.args || {}) });
  } catch (e) {
    parentPort.postMessage({ id: msg.id, ok: false, error: String((e && e.message) || e) });
  }
});
