'use strict';

/* RC44 产出条渲染层：只渲染主进程推送的新产出（独立 focusable:false 窗口，不抢焦点）。
 * 内容：缩略图 / 彩色类型图标 + 文件名 + 来源 + 打开文件 / 打开文件夹 / 收起 ×。
 * 悬停暂停由主进程计时，渲染层仅上报 mouseenter / mouseleave；未读清除由主进程在打开成功时处理。 */
(function () {
  var api = window.qnStripApi;
  var ROOT = document.getElementById('qn-strip-root');
  var CARD = document.getElementById('qn-strip-card');
  var THUMB = document.getElementById('qn-strip-thumb');
  var NAME = document.getElementById('qn-strip-name');
  var TIME = document.getElementById('qn-strip-time');
  var TYPE = document.getElementById('qn-strip-type');
  var SRC = document.getElementById('qn-strip-src');
  var OPEN_BTN = document.getElementById('qn-strip-open');
  var FOLDER_BTN = document.getElementById('qn-strip-folder');
  var CLOSE_BTN = document.getElementById('qn-strip-close');

  var state = null;
  var currentKey = '';
  var renderedKey = '';
  var thumbSeq = 0;
  var thumbInfo = { key: '', sig: '', requested: false, loaded: false, failed: false, dataUrl: '', imgSrc: '', width: 0, height: 0 };
  var actionBusy = false;
  var localHover = false;
  var lastPausedReported = false;
  var systemThemeMq = null;
  try { systemThemeMq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null; } catch (e) { systemThemeMq = null; }

  var ICONS = {
    video: '<rect x="2.5" y="4.5" width="15" height="11" rx="2"/><path d="M8.2 7.4l4.4 2.6-4.4 2.6z" fill="currentColor" stroke="none"/>',
    sequence: '<rect x="2.5" y="4.5" width="4.5" height="11" rx="1"/><rect x="7.75" y="4.5" width="4.5" height="11" rx="1"/><rect x="13" y="4.5" width="4.5" height="11" rx="1"/>',
    image: '<rect x="2.8" y="4" width="14.4" height="12" rx="2"/><circle cx="7" cy="8.2" r="1.3" fill="currentColor" stroke="none"/><path d="M3.8 14l3.7-3.4 2.8 2.4 2.5-2 3.4 3"/>',
    audio: '<path d="M4 12V8M7 14V6M10 12.5v-5M13 15V5M16 11V9"/>',
    project: '<path d="M10 2.8l6.4 3.4v7.6L10 17.2l-6.4-3.4V6.2z"/><path d="M3.6 6.2L10 9.6l6.4-3.4M10 9.6v7.6"/>',
    file: '<path d="M5 2.8h6.2L15 6.6v10.6H5z"/><path d="M11.2 2.8v3.8H15"/>'
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function resolveTheme(pref) {
    if (pref === 'dark') return 'dark';
    if (pref === 'light') return 'light';
    if (pref === 'system' && systemThemeMq) return systemThemeMq.matches ? 'dark' : 'light';
    return 'light';
  }
  function applyAppearance(a) {
    a = a || {};
    var root = document.documentElement;
    var themePref = ['light', 'dark', 'system'].indexOf(a.theme) >= 0 ? a.theme : 'light';
    root.setAttribute('data-theme', resolveTheme(themePref));
    root.setAttribute('data-theme-pref', themePref);
    root.setAttribute('data-accent', ['jade', 'indigo', 'graphite'].indexOf(a.accent) >= 0 ? a.accent : 'jade');
    root.setAttribute('data-motion', a.motion === 'reduced' ? 'reduced' : 'standard');
  }
  if (systemThemeMq) {
    var onSystemTheme = function () { if (state && state.appearance && state.appearance.theme === 'system') applyAppearance(state.appearance); };
    try {
      if (typeof systemThemeMq.addEventListener === 'function') systemThemeMq.addEventListener('change', onSystemTheme);
      else if (typeof systemThemeMq.addListener === 'function') systemThemeMq.addListener(onSystemTheme);
    } catch (e) {}
  }
  function typeKeyOf(item) {
    if (!item) return 'file';
    if (item.kind === 'sequence' || item.typeKey === 'sequence') return 'sequence';
    var t = String(item.typeKey || '');
    if (ICONS[t] && t !== 'project') return t;
    if (ICONS[t]) return t;
    var ext = String(item.ext || '').replace(/^\./, '').toLowerCase();
    if (!ext && item.fileName) {
      var m = /\.([A-Za-z0-9]+)$/.exec(String(item.fileName));
      ext = m ? m[1].toLowerCase() : '';
    }
    if (['mp4', 'mov', 'avi', 'mkv', 'm4v', 'webm', 'wmv', 'flv', 'mxf', 'mpg', 'mpeg'].indexOf(ext) >= 0) return 'video';
    if (['png', 'jpg', 'jpeg', 'tif', 'tiff', 'exr', 'psd', 'tga', 'bmp', 'webp', 'gif', 'heic'].indexOf(ext) >= 0) return 'image';
    if (['wav', 'mp3', 'aac', 'm4a', 'flac', 'ogg', 'aif', 'aiff'].indexOf(ext) >= 0) return 'audio';
    if (['aep', 'c4d', 'blend', 'prproj'].indexOf(ext) >= 0) return 'project';
    return t || 'file';
  }
  function iconHtml(typeKey) {
    var k = ICONS[typeKey] ? typeKey : 'file';
    return '<span class="qn-strip-ico" aria-hidden="true"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + ICONS[k] + '</svg></span>';
  }
  function thumbEligible(item, typeKey) {
    if (!item) return false;
    if (item.missing || item.exists === false) return false;
    if (typeKey !== 'video' && typeKey !== 'image' && typeKey !== 'sequence') return false;
    if (typeKey === 'sequence' && !item.first) return false;
    if (!item.fullPath) return false;
    var pp = item.projectPath || item.projPath || '';
    return !!pp;
  }
  function thumbSigOf(item, typeKey) {
    return [item.stripId || item.unreadId || '', typeKey, item.fullPath || '', item.first || '', item.prefix || '', item.mtimeMs || 0, item.size || 0].join('|');
  }
  function clearThumbDom() {
    try { THUMB.innerHTML = ''; } catch (e) {}
    THUMB.classList.remove('is-loaded', 'is-failed', 'type-video', 'type-image', 'type-sequence', 'type-audio', 'type-project', 'type-file', 'is-missing');
  }
  function renderThumb(item, typeKey, key) {
    var sig = thumbSigOf(item, typeKey);
    if (thumbInfo.key === key && thumbInfo.sig === sig) {
      // 同一产出重复状态更新：保持已加载缩略图
      return;
    }
    thumbSeq += 1;
    var seq = thumbSeq;
    thumbInfo = { key: key, sig: sig, requested: false, loaded: false, failed: false, dataUrl: '', imgSrc: '', width: 0, height: 0 };
    clearThumbDom();
    THUMB.classList.add('type-' + typeKey);
    if (item.missing || item.exists === false) THUMB.classList.add('is-missing');
    THUMB.innerHTML = iconHtml(typeKey);
    if (!thumbEligible(item, typeKey)) return;
    thumbInfo.requested = true;
    var payload = {
      projectPath: item.projectPath || item.projPath || '',
      fullPath: item.fullPath || '',
      relPath: item.relPath || '',
      kind: item.kind === 'sequence' ? 'sequence' : 'file',
      first: item.first || '',
      prefix: item.prefix || ''
    };
    var p = null;
    try { p = api && typeof api.getOutputThumbnail === 'function' ? api.getOutputThumbnail(payload) : Promise.resolve(null); }
    catch (e) { p = Promise.resolve(null); }
    Promise.resolve(p).then(function (res) {
      if (seq !== thumbSeq || currentKey !== key) return;
      var ok = !!(res && res.ok && typeof res.dataUrl === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(res.dataUrl));
      if (!ok) {
        thumbInfo.failed = true;
        THUMB.classList.add('is-failed');
        THUMB.classList.remove('is-loaded');
        return;
      }
      thumbInfo.loaded = true;
      thumbInfo.failed = false;
      thumbInfo.dataUrl = res.dataUrl;
      thumbInfo.width = Number(res.width) || 0;
      thumbInfo.height = Number(res.height) || 0;
      var img = document.createElement('img');
      img.className = 'qn-strip-thumb-img';
      img.alt = '';
      img.draggable = false;
      img.onerror = function () {
        if (seq !== thumbSeq || currentKey !== key) return;
        thumbInfo.loaded = false;
        thumbInfo.failed = true;
        thumbInfo.dataUrl = '';
        thumbInfo.imgSrc = '';
        THUMB.classList.add('is-failed');
        THUMB.classList.remove('is-loaded');
        if (img.parentNode) img.parentNode.removeChild(img);
      };
      img.src = res.dataUrl;
      thumbInfo.imgSrc = res.dataUrl;
      THUMB.appendChild(img);
      THUMB.classList.add('is-loaded');
      THUMB.classList.remove('is-failed');
    }, function () {
      if (seq !== thumbSeq || currentKey !== key) return;
      thumbInfo.failed = true;
      THUMB.classList.add('is-failed');
    });
  }
  function sourceTextOf(item) {
    if (!item) return '';
    var src = String(item.sourceLabel || '').trim();
    var host = String(item.sourceHostLabel || (item.source && item.source.hostLabel) || '').trim();
    var action = String(item.actionLabel || (item.source && item.source.actionLabel) || '').trim();
    if (src && host && src.indexOf(host) < 0) src += ' · ' + host;
    else if (!src && host) src = host;
    if (action && src.indexOf(action) < 0) src = src ? src + ' · ' + action : action;
    if (!src) src = String(item.projName || item.projFullName || '').trim();
    return src;
  }
  function render() {
    if (!state || !state.visible || !state.item) {
      ROOT.hidden = true;
      currentKey = '';
      return;
    }
    var item = state.item;
    ROOT.hidden = false;
    var key = String(item.stripId || item.unreadId || item.outputId || item.fullPath || item.fileName || '');
    var sameItem = key && key === renderedKey;
    currentKey = key;
    var typeKey = typeKeyOf(item);
    var missing = !!(item.missing || item.exists === false);
    var name = item.displayName || item.fileName || item.name || '未命名产出';
    ROOT.dataset.stripOutputKey = key;
    CARD.dataset.stripOutputKey = key;
    CARD.classList.toggle('is-missing', missing);
    NAME.textContent = name;
    NAME.title = item.fullPath || name;
    TIME.textContent = item.mtimeLabel || '';
    TYPE.textContent = item.typeLabel || '文件';
    SRC.textContent = sourceTextOf(item);
    SRC.title = SRC.textContent || '';
    OPEN_BTN.disabled = missing || actionBusy;
    FOLDER_BTN.disabled = missing || actionBusy;
    OPEN_BTN.title = missing ? '产出文件不存在' : '打开文件';
    FOLDER_BTN.title = missing ? '产出所在文件夹不存在' : '打开所在文件夹';
    if (!sameItem) {
      renderedKey = key;
      renderThumb(item, typeKey, key);
      CARD.classList.remove('is-enter');
      void CARD.offsetWidth;
      CARD.classList.add('is-enter');
    }
    if (lastPausedReported !== !!state.paused) lastPausedReported = !!state.paused;
  }
  function applyState(next) {
    if (!next || typeof next !== 'object') return;
    state = next;
    if (state.appearance) applyAppearance(state.appearance);
    render();
  }
  function setHoverOn(h) {
    h = !!h;
    if (localHover === h) return Promise.resolve(null);
    localHover = h;
    if (!api || typeof api.hover !== 'function') return Promise.resolve(null);
    try { return Promise.resolve(api.hover(h)).then(function (r) { return r; }).catch(function () { return null; }); }
    catch (e) { return Promise.resolve(null); }
  }
  async function openAction(action) {
    if (actionBusy) return { ok: false, error: '正在打开' };
    if (!state || !state.visible || !state.item) return { ok: false, error: '没有待打开的产出' };
    if (state.item.missing || state.item.exists === false) return { ok: false, error: '产出文件不存在' };
    actionBusy = true;
    render();
    var res = null;
    try { res = await api.open(action === 'folder' ? 'folder' : 'file'); }
    catch (e) { res = { ok: false, error: String(e && e.message || e) }; }
    actionBusy = false;
    render();
    return res;
  }
  async function dismiss() {
    var res = null;
    try { res = await api.dismiss(); }
    catch (e) { res = { ok: false, error: String(e && e.message || e) }; }
    return res;
  }
  OPEN_BTN.addEventListener('click', function () { openAction('file'); });
  FOLDER_BTN.addEventListener('click', function () { openAction('folder'); });
  CLOSE_BTN.addEventListener('click', function () { dismiss(); });
  CARD.addEventListener('mouseenter', function () { setHoverOn(true); });
  CARD.addEventListener('mouseleave', function () { setHoverOn(false); });
  window.addEventListener('blur', function () { if (localHover) setHoverOn(false); });

  window.__qnStrip = {
    getState: function () { return state; },
    dom: function () {
      var rootR = ROOT.getBoundingClientRect();
      var cardR = CARD.getBoundingClientRect();
      var thumbR = THUMB.getBoundingClientRect();
      var nameR = NAME.getBoundingClientRect();
      var openR = OPEN_BTN.getBoundingClientRect();
      var folderR = FOLDER_BTN.getBoundingClientRect();
      var closeR = CLOSE_BTN.getBoundingClientRect();
      var img = THUMB.querySelector('img.qn-strip-thumb-img');
      var ico = THUMB.querySelector('.qn-strip-ico');
      return {
        visible: !!state && state.visible === true,
        rootHidden: ROOT.hidden,
        outputKey: CARD.dataset.stripOutputKey || '',
        item: state && state.item ? {
          stripId: state.item.stripId || '', unreadId: state.item.unreadId || '',
          fileName: state.item.fileName || '', fullPath: state.item.fullPath || '',
          kind: state.item.kind || '', typeKey: state.item.typeKey || '',
          missing: !!state.item.missing
        } : null,
        name: NAME.textContent,
        nameTitle: NAME.title,
        time: TIME.textContent,
        type: TYPE.textContent,
        source: SRC.textContent,
        sourceTitle: SRC.title,
        openText: OPEN_BTN.textContent.trim(),
        folderText: FOLDER_BTN.textContent.trim(),
        closeText: CLOSE_BTN.textContent.trim(),
        closeAria: CLOSE_BTN.getAttribute('aria-label') || '',
        closeTitle: CLOSE_BTN.getAttribute('title') || '',
        openDisabled: !!OPEN_BTN.disabled,
        folderDisabled: !!FOLDER_BTN.disabled,
        hasOpen: !!OPEN_BTN,
        hasFolder: !!FOLDER_BTN,
        hasViewProject: /查看工程/.test(CARD.textContent || ''),
        actions: Array.prototype.map.call(CARD.querySelectorAll('.qn-strip-btn,.qn-strip-close'), function (b) { return b.textContent.trim(); }),
        cardText: (CARD.textContent || '').trim(),
        cardRect: { x: Math.round(cardR.x), y: Math.round(cardR.y), width: Math.round(cardR.width), height: Math.round(cardR.height) },
        rootRect: { x: Math.round(rootR.x), y: Math.round(rootR.y), width: Math.round(rootR.width), height: Math.round(rootR.height) },
        thumbRect: { width: Math.round(thumbR.width), height: Math.round(thumbR.height) },
        nameRect: { width: Math.round(nameR.width), height: Math.round(nameR.height) },
        btnRects: {
          open: { width: Math.round(openR.width), height: Math.round(openR.height), right: Math.round(openR.right) },
          folder: { width: Math.round(folderR.width), height: Math.round(folderR.height), right: Math.round(folderR.right) },
          close: { width: Math.round(closeR.width), height: Math.round(closeR.height), right: Math.round(closeR.right) }
        },
        thumbTypeClass: Array.prototype.filter.call(THUMB.classList, function (c) { return c.indexOf('type-') === 0 || c === 'is-loaded' || c === 'is-failed' || c === 'is-missing'; }).join(' '),
        hasThumbImg: !!img,
        thumbLoaded: THUMB.classList.contains('is-loaded'),
        thumbFailed: THUMB.classList.contains('is-failed'),
        thumbImgSrcLen: img ? String(img.getAttribute('src') || '').length : 0,
        hasIcon: !!ico,
        iconVisible: !!ico && getComputedStyle(ico).opacity !== '0',
        thumbRequested: thumbInfo.requested,
        thumbInfo: { key: thumbInfo.key, loaded: thumbInfo.loaded, failed: thumbInfo.failed, width: thumbInfo.width, height: thumbInfo.height },
        paused: !!(state && state.paused),
        unreadCount: state ? Number(state.unreadCount) || 0 : 0,
        queueCount: state ? Number(state.queueCount) || 0 : 0,
        placement: state ? (state.placement || '') : '',
        local: state ? state.local : null,
        rev: state ? state.rev : 0,
        theme: document.documentElement.getAttribute('data-theme'),
        accent: document.documentElement.getAttribute('data-accent'),
        motion: document.documentElement.getAttribute('data-motion'),
        cardAnimation: getComputedStyle(CARD).animationName,
        cardOpacity: getComputedStyle(CARD).opacity,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        actionBusy: actionBusy,
        localHover: localHover
      };
    },
    setHover: setHoverOn,
    open: openAction,
    dismiss: dismiss,
    _applyState: applyState
  };

  if (api) {
    api.onState(function (val) { applyState(val); });
    api.getState().then(function (val) { if (!state) applyState(val); }).catch(function () {});
  }
})();
