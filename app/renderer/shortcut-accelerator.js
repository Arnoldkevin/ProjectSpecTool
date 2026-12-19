'use strict';

/* shortcut-accelerator.js — 全局快捷键（Electron Accelerator）规范化 / 校验 / 显示文案
 *
 * 同一份实现同时供主进程（tray-quickopen.js 通过 require 加载）与渲染进程
 * （index.html 通过 <script> 加载，挂到 window.PstShortcutAccel）使用，避免两边规则不一致。
 * 本文件放在 renderer/ 下，打包时由 app/package.json 的 build.files「renderer/**\*」自动包含。
 *
 * 规则：
 *  - 至少一个修饰键（Ctrl / Alt / Shift，Meta 映射为 Super）和一个非修饰主键；
 *  - 支持字母 A–Z、数字 0–9、F1–F24、方向键、Home/End/PageUp/PageDown/Insert/Delete/Space/Tab/Enter/Backspace；
 *  - 拒绝单独修饰键、拒绝无修饰键、拒绝 Esc（录制时用于取消）；
 *  - Ctrl 统一存为 CommandOrControl（与默认 CommandOrControl+Alt+P 一致，Windows 显示 Ctrl、macOS 显示 Command）；
 *  - 修饰键按 CommandOrControl → Alt → Shift → Super 排序并去重，字母统一大写。
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PstShortcutAccel = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DEFAULT_ACCELERATOR = 'CommandOrControl+Alt+P';
  const MODIFIER_ORDER = ['CommandOrControl', 'Alt', 'Shift', 'Super'];

  const MODIFIER_ALIASES = {
    ctrl: 'CommandOrControl',
    control: 'CommandOrControl',
    commandorcontrol: 'CommandOrControl',
    cmdorctrl: 'CommandOrControl',
    command: 'CommandOrControl',
    cmd: 'CommandOrControl',
    alt: 'Alt',
    option: 'Alt',
    shift: 'Shift',
    super: 'Super',
    meta: 'Super',
    win: 'Super',
    windows: 'Super'
  };

  const KEY_ALIASES = {
    up: 'Up',
    arrowup: 'Up',
    down: 'Down',
    arrowdown: 'Down',
    left: 'Left',
    arrowleft: 'Left',
    right: 'Right',
    arrowright: 'Right',
    home: 'Home',
    end: 'End',
    pageup: 'PageUp',
    pagedown: 'PageDown',
    insert: 'Insert',
    ins: 'Insert',
    delete: 'Delete',
    del: 'Delete',
    space: 'Space',
    spacebar: 'Space',
    ' ': 'Space',
    tab: 'Tab',
    enter: 'Enter',
    return: 'Enter',
    backspace: 'Backspace'
  };

  const MODIFIER_KEY_NAMES = {
    control: true,
    ctrl: true,
    alt: true,
    shift: true,
    meta: true,
    os: true,
    altgraph: true,
    fn: true
  };

  function normalizeKeyName(rawKey) {
    const s = String(rawKey == null ? '' : rawKey).trim();
    if (!s && rawKey !== ' ') return { ok: false, code: 'invalid', error: '快捷键缺少主键' };
    if (rawKey === ' ') return { ok: true, key: 'Space' };
    if (/^[a-zA-Z]$/.test(s)) return { ok: true, key: s.toUpperCase() };
    if (/^[0-9]$/.test(s)) return { ok: true, key: s };
    const f = /^f([1-9]|1[0-9]|2[0-4])$/i.exec(s);
    if (f) return { ok: true, key: 'F' + f[1] };
    const low = s.toLowerCase();
    if (low === 'escape' || low === 'esc') {
      return { ok: false, code: 'escape', error: 'Esc 用于取消录制，不能设为快捷键' };
    }
    if (Object.prototype.hasOwnProperty.call(KEY_ALIASES, low)) {
      return { ok: true, key: KEY_ALIASES[low] };
    }
    return { ok: false, code: 'invalid', error: '不支持的按键：' + s };
  }

  function labelForModifier(mod, platform) {
    if (mod === 'CommandOrControl' || mod === 'CmdOrCtrl') return platform === 'darwin' ? 'Command' : 'Ctrl';
    if (mod === 'Control' || mod === 'Ctrl') return 'Ctrl';
    if (mod === 'Command' || mod === 'Cmd') return platform === 'darwin' ? 'Command' : 'Ctrl';
    if (mod === 'Option') return platform === 'darwin' ? 'Option' : 'Alt';
    if (mod === 'Super' || mod === 'Meta') return platform === 'darwin' ? 'Cmd' : (platform === 'win32' || !platform ? 'Win' : 'Super');
    return mod;
  }

  function labelForKey(key) {
    const k = String(key || '');
    if (k === 'Up') return '↑';
    if (k === 'Down') return '↓';
    if (k === 'Left') return '←';
    if (k === 'Right') return '→';
    return k;
  }

  function acceleratorLabel(accel, platform) {
    const parts = String(accel || DEFAULT_ACCELERATOR).split('+').map(s => s.trim()).filter(Boolean);
    const plat = platform || '';
    return parts.map(p => {
      if (/^[a-zA-Z]+$/.test(p) && Object.prototype.hasOwnProperty.call(MODIFIER_ALIASES, p.toLowerCase())) {
        return labelForModifier(MODIFIER_ALIASES[p.toLowerCase()], plat);
      }
      if (/^(CommandOrControl|CmdOrCtrl|Control|Ctrl|Command|Cmd|Option|Super|Meta)$/.test(p)) {
        return labelForModifier(p, plat);
      }
      return labelForKey(p);
    }).join('+');
  }

  function normalizeAccelerator(input) {
    if (typeof input !== 'string') {
      return { ok: false, code: 'invalid', error: '快捷键必须是字符串' };
    }
    const raw = input.trim();
    if (!raw) {
      return { ok: false, code: 'empty', error: '快捷键不能为空' };
    }
    const rawParts = raw.split('+').map(s => s.trim());
    if (rawParts.some(p => !p)) {
      return { ok: false, code: 'invalid', error: '快捷键格式无效' };
    }
    const modSet = Object.create(null);
    let key = '';
    let keyCount = 0;
    for (const part of rawParts) {
      const low = part.toLowerCase();
      if (Object.prototype.hasOwnProperty.call(MODIFIER_ALIASES, low)) {
        modSet[MODIFIER_ALIASES[low]] = true;
        continue;
      }
      const keyRes = normalizeKeyName(part);
      if (!keyRes.ok) return { ok: false, code: keyRes.code || 'invalid', error: keyRes.error };
      key = keyRes.key;
      keyCount++;
    }
    if (keyCount === 0) {
      return { ok: false, code: 'modifier-only', error: '快捷键需要包含一个主键（如字母、数字或功能键）' };
    }
    if (keyCount > 1) {
      return { ok: false, code: 'invalid', error: '快捷键只能包含一个主键' };
    }
    const modifiers = MODIFIER_ORDER.filter(m => !!modSet[m]);
    if (!modifiers.length) {
      return { ok: false, code: 'no-modifier', error: '快捷键必须至少包含一个修饰键（Ctrl / Alt / Shift）' };
    }
    return {
      ok: true,
      accelerator: modifiers.concat([key]).join('+'),
      modifiers,
      key
    };
  }

  function withShift(accel) {
    const parsed = normalizeAccelerator(accel);
    if (!parsed.ok) return '';
    if (parsed.modifiers.indexOf('Shift') >= 0) return '';
    const mods = MODIFIER_ORDER.filter(m => parsed.modifiers.indexOf(m) >= 0 || m === 'Shift');
    return mods.concat([parsed.key]).join('+');
  }

  function previewModifiers(modifiers, platform) {
    const set = Object.create(null);
    (modifiers || []).forEach(m => { set[m] = true; });
    const ordered = MODIFIER_ORDER.filter(m => set[m]);
    const labels = ordered.map(m => labelForModifier(m, platform || ''));
    return (labels.length ? labels.join('+') + '+' : '') + '…';
  }

  function acceleratorFromEvent(ev) {
    const e = ev || {};
    const modifiers = [];
    if (e.ctrlKey) modifiers.push('CommandOrControl');
    if (e.altKey) modifiers.push('Alt');
    if (e.shiftKey) modifiers.push('Shift');
    if (e.metaKey) modifiers.push('Super');
    const rawKey = e.key == null ? '' : String(e.key);
    const low = rawKey.toLowerCase();
    if (MODIFIER_KEY_NAMES[low] || rawKey === 'Win') {
      return {
        ok: false,
        code: 'modifier-only',
        pending: true,
        modifiers,
        preview: previewModifiers(modifiers),
        error: '仅修饰键无效：请继续按下主键（Esc 取消）'
      };
    }
    if (low === 'escape' || low === 'esc') {
      return { ok: false, code: 'escape', error: 'Esc 用于取消录制，不能设为快捷键' };
    }
    const keyRes = normalizeKeyName(rawKey);
    if (!keyRes.ok) {
      return { ok: false, code: keyRes.code || 'invalid', error: keyRes.error };
    }
    if (!modifiers.length) {
      return {
        ok: false,
        code: 'no-modifier',
        modifiers: [],
        key: keyRes.key,
        error: '快捷键必须至少包含一个修饰键（Ctrl / Alt / Shift）'
      };
    }
    return {
      ok: true,
      accelerator: modifiers.concat([keyRes.key]).join('+'),
      modifiers,
      key: keyRes.key
    };
  }

  return {
    DEFAULT_ACCELERATOR,
    MODIFIER_ORDER,
    normalizeAccelerator,
    acceleratorLabel,
    withShift,
    previewModifiers,
    acceleratorFromEvent,
    normalizeKeyName
  };
});
