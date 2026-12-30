'use strict';
/* 扫描调度：优先交给工作线程。工作线程崩溃后重启一次，再失败则退回主进程，
 * 每次只执行一个任务并让出事件循环。 */
const path = require('path');
const { Worker } = require('worker_threads');
const { TASKS } = require('./scan-core');

function createScanClient(opts) {
  const o = opts || {};
  const logger = o.logger;
  const file = o.workerFile || path.join(__dirname, 'scan-worker.js');
  let useWorker = o.worker !== false;
  let worker = null;
  let crashes = 0;
  let seq = 0;
  let closed = false;
  const pending = new Map();
  let localChain = Promise.resolve();

  function runLocal(task, args) {
    const p = localChain.then(() => new Promise((resolve, reject) => setImmediate(() => {
      try { resolve(TASKS[task](args)); } catch (e) { reject(e); }
    })));
    localChain = p.catch(() => {});
    return p;
  }

  function onCrash(w, err) {
    if (w !== worker) return;
    worker = null;
    if (closed) return;
    crashes++;
    if (crashes > 1) {
      useWorker = false;
      if (logger) logger.error('scan', '扫描线程再次退出，改在主进程分批扫描', err);
    } else if (logger) logger.warn('scan', '扫描线程异常退出，正在重启', err);
    for (const [id, job] of Array.from(pending.entries())) {
      pending.delete(id);
      dispatch(job);
    }
  }

  function ensureWorker() {
    if (worker || !useWorker) return worker;
    try {
      const w = new Worker(file);
      worker = w;
      w.unref();
      w.on('message', (m) => {
        const job = pending.get(m.id);
        if (!job) return;
        pending.delete(m.id);
        if (!pending.size) w.unref();
        if (m.ok) job.resolve(m.result); else job.reject(new Error(m.error));
      });
      w.on('error', (e) => onCrash(w, e));
      w.on('exit', (code) => onCrash(w, new Error('exit ' + code)));
    } catch (e) {
      worker = null;
      useWorker = false;
      if (logger) logger.error('scan', '无法创建扫描线程，改在主进程分批扫描', e);
    }
    return worker;
  }

  function dispatch(job) {
    const w = closed ? null : ensureWorker();
    if (!w) { runLocal(job.task, job.args).then(job.resolve, job.reject); return; }
    const id = ++seq;
    pending.set(id, job);
    w.ref();
    w.postMessage({ id, task: job.task, args: job.args });
  }

  return {
    run(task, args) { return new Promise((resolve, reject) => dispatch({ task, args: args || {}, resolve, reject })); },
    status() { return { mode: useWorker ? 'worker' : 'local', crashes, running: !!worker }; },
    crashForTest() { if (worker) worker.terminate(); },
    close() {
      closed = true;
      const w = worker;
      worker = null;
      for (const job of pending.values()) job.reject(new Error('扫描已停止'));
      pending.clear();
      return w ? w.terminate() : Promise.resolve();
    }
  };
}

module.exports = { createScanClient };
