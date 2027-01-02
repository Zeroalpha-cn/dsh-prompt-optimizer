/**
 * dsh-prompt-optimizer — Client 半边。
 *
 * 嵌入对话窗口的提示词优化交互：
 *  - 在聊天消息中选中文本 → 浮动条「优化提示词」
 *  - 用户消息操作行 → 「优化」
 *  - 输入区左侧 → 「优化提示词」（可优化当前草稿，或指定任意提示词 / 选择最近用户消息）
 *  - 优化结果通过 conversation.input.overlay 展示在对话窗口输入区上方；
 *    可用时把卡片 portal 到文档层并按输入区实况定位，窄/矮窗口自动重排：
 *    正文仅有优化后的提示词，不附解释、对比或建议；
 *    操作：替换原提示词 / 复制优化结果 / 复制原提示词 / 回退 / 关闭。
 *
 * 只依赖 react 与标准 slot props，不 import 任何 Harness Client 内部包。
 */

window.__ModuleLoader__.load({
  id: 'dsh-prompt-optimizer',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } = React;

    const API = '/api/prompt-optimizer/optimize';
    const MAX_HISTORY = 20;
    const MAX_CONTEXT_MESSAGES = 12;
    const MAX_MESSAGE_CHARS = 1200;
    const MAX_CONTEXT_CHARS = 8000;
    const OVERLAY_GAP = 8;
    const OVERLAY_MARGIN = 8;
    const OVERLAY_MAX_HEIGHT = 480;
    const OVERLAY_MIN_ANCHORED_HEIGHT = 168;
    const OVERLAY_MIN_TINY_ANCHORED_HEIGHT = 200;
    const OVERLAY_SHORT_HEIGHT = 300;
    const OVERLAY_COMPACT_WIDTH = 560;
    const OVERLAY_TINY_WIDTH = 340;
    const EMPTY_STATE = Object.freeze({
      mode: 'idle',
      source: '',
      optimized: '',
      error: '',
      notice: '',
      specifyText: '',
      commandToken: '',
      commandPrefix: '',
      history: [],
      requestId: 0,
    });
    const states = new Map();
    const listeners = new Set();
    const controllers = new Map();
    /** DSH 提交阶段观察：只在草稿被提交并清空/留下后缀后关闭面板。 */
    const submissionGuards = new Map();
    /** 面板打开期间的输入区草稿基线，以及本插件自己写入后应忽略的草稿。 */
    const draftGuards = new Map();
    const expectedDrafts = new Map();

    function stateOf(sessionId) {
      return states.get(sessionId) || EMPTY_STATE;
    }

    function update(sessionId, patch) {
      const prev = stateOf(sessionId);
      const next = Object.freeze({ ...prev, ...patch });
      states.set(sessionId, next);
      for (const listener of listeners) {
        try { listener(); } catch { /* 单个订阅失败不影响其他 */ }
      }
    }

    function subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }

    function useOptimizerState(sessionId) {
      const getSnapshot = useCallback(() => stateOf(sessionId), [sessionId]);
      return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
    }

    function cancelActive(sessionId) {
      const controller = controllers.get(sessionId);
      if (!controller) return;
      controllers.delete(sessionId);
      controller.abort();
    }

    /** 只在插件存活期间注入主题令牌样式；卸载时移除，热重载不叠加。 */
    const OPTIMIZER_CSS = `
.dsh-po-card{display:flex;flex-direction:column;box-sizing:border-box;border-radius:var(--dsw-radius-lg,14px);
  border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.25));box-shadow:var(--dsw-elevation-prominent,0 8px 28px rgba(0,0,0,.22));
  background:var(--dsw-alias-bg-overlay,var(--dsw-alias-bg-layer-1,canvas));color:var(--dsw-alias-label-primary,CanvasText);
  font-family:var(--dsw-font-family,inherit);overflow:hidden;animation:dsh-po-in .16s ease-out;}
.dsh-po-legacy{position:absolute;bottom:calc(100% + 8px);left:0;right:0;z-index:50;max-width:100%;max-height:min(480px,72vh);}
.dsh-po-floating{position:fixed;z-index:50;max-width:none;}
.dsh-po-portaled{z-index:8;}
.dsh-po-floating[data-placement="overlay"]{z-index:50;}
.dsh-po-anchor{position:absolute;left:0;right:0;top:0;height:0;pointer-events:none;visibility:hidden;}
.dsh-po-head{display:flex;align-items:center;gap:10px;padding:12px 14px 10px;flex:none;}
.dsh-po-mark{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;flex:none;
  border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.08));
  color:var(--dsw-alias-brand-primary,#4f6bff);}
.dsh-po-mark svg{display:block;width:16px;height:16px;}
.dsh-po-title{font-size:13px;font-weight:600;line-height:1.35;color:var(--dsw-alias-label-primary,CanvasText);margin-right:auto;
  min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.dsh-po-badge{display:inline-flex;align-items:center;height:22px;padding:0 8px;flex:none;border-radius:999px;
  border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.2));background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.08));
  font-size:11px;font-weight:500;line-height:1;color:var(--dsw-alias-label-secondary,CanvasText);white-space:nowrap;}
.dsh-po-badgeSuccess{color:var(--dsw-alias-state-success-primary,#2e9e6b);}
.dsh-po-badgeError{color:var(--dsw-alias-state-error-primary,#e5484d);}
.dsh-po-badgeBusy{color:var(--dsw-alias-brand-primary,#4f6bff);}
.dsh-po-commandRow{display:flex;align-items:center;flex-wrap:wrap;gap:6px 8px;padding:0 14px 10px;flex:none;
  font-size:11.5px;line-height:1.5;color:var(--dsw-alias-label-secondary,CanvasText);}
.dsh-po-commandChip{display:inline-flex;align-items:center;padding:3px 8px;white-space:nowrap;border-radius:999px;
  border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.25));background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.08));
  color:var(--dsw-alias-label-primary,CanvasText);font-family:var(--dsw-font-family-mono,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace);
  font-size:11.5px;line-height:1.25;}
.dsh-po-commandHint{color:var(--dsw-alias-label-secondary,CanvasText);}
.dsh-po-content{display:flex;flex-direction:column;gap:8px;padding:0 14px 12px;min-height:0;flex:1 1 auto;overflow:hidden;}
.dsh-po-resultSurface{flex:0 1 auto;min-height:0;max-height:330px;overflow:auto;padding:12px 14px;border-radius:var(--dsw-radius-md,10px);
  border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22));background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.06));}
.dsh-po-body{margin:0;white-space:pre-wrap;word-break:break-word;font-size:13.5px;line-height:1.7;color:var(--dsw-alias-label-primary,CanvasText);}
.dsh-po-notice{padding:0 2px;font-size:12px;line-height:1.5;color:var(--dsw-alias-state-success-primary,#2e9e6b);}
.dsh-po-errorBox{display:flex;align-items:flex-start;gap:8px;padding:9px 11px;border-radius:var(--dsw-radius-md,8px);
  border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.25));
  border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary,#e5484d) 30%,transparent);
  background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.08));
  background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#e5484d) 8%,transparent);
  color:var(--dsw-alias-state-error-primary,#e5484d);font-size:12px;line-height:1.55;word-break:break-word;}
.dsh-po-errorBox svg{display:block;width:15px;height:15px;flex:none;margin-top:1px;}
.dsh-po-loading{display:flex;align-items:center;gap:10px;padding:14px 0 16px;font-size:13px;line-height:1.6;
  color:var(--dsw-alias-label-secondary,CanvasText);}
.dsh-po-spinner{width:16px;height:16px;border-radius:50%;flex:none;border:2px solid var(--dsw-alias-border-l1,rgba(128,128,128,.3));
  border-top-color:var(--dsw-alias-brand-primary,#4f6bff);animation:dsh-po-spin .8s linear infinite;}
.dsh-po-input{display:block;box-sizing:border-box;width:100%;min-height:118px;max-height:240px;resize:vertical;padding:12px 14px;
  border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.25));border-radius:var(--dsw-radius-md,10px);outline:none;
  background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.06));color:var(--dsw-alias-label-primary,CanvasText);
  font:inherit;font-size:13.5px;line-height:1.65;transition:border-color .14s ease,box-shadow .14s ease;}
.dsh-po-input::placeholder{color:var(--dsw-alias-label-secondary,CanvasText);opacity:.7;}
.dsh-po-input:focus{border-color:var(--dsw-alias-brand-primary,#4f6bff);
  outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary,#4f6bff));outline-offset:1px;}
.dsh-po-select{box-sizing:border-box;max-width:190px;min-width:0;height:30px;padding:0 26px 0 9px;
  border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.25));border-radius:var(--dsw-radius-sm,7px);
  appearance:none;-webkit-appearance:none;background-color:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.08));
  color:var(--dsw-alias-label-secondary,CanvasText);font:inherit;font-size:12px;line-height:1;cursor:pointer;
  background-image:linear-gradient(45deg,transparent 50%,currentColor 50%),linear-gradient(135deg,currentColor 50%,transparent 50%);
  background-position:calc(100% - 14px) 13px,calc(100% - 10px) 13px;background-size:4px 4px,4px 4px;background-repeat:no-repeat;}
.dsh-po-select:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary,#4f6bff));outline-offset:2px;}
.dsh-po-foot{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:10px 14px 12px;flex:none;
  border-top:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.2));}
.dsh-po-footRight{display:flex;align-items:center;flex-wrap:wrap;gap:4px;margin-left:auto;}
.dsh-po-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:30px;padding:0 10px;flex:none;
  border:1px solid transparent;border-radius:var(--dsw-radius-sm,7px);background:transparent;appearance:none;cursor:pointer;
  color:var(--dsw-alias-label-secondary,CanvasText);font:inherit;font-size:12px;font-weight:500;line-height:1;white-space:nowrap;
  transition:background-color .14s ease,color .14s ease,border-color .14s ease,opacity .14s ease,filter .14s ease;}
.dsh-po-btn svg{display:block;width:14px;height:14px;flex:none;}
.dsh-po-btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.12));color:var(--dsw-alias-label-primary,CanvasText);}
.dsh-po-btn:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary,#4f6bff));outline-offset:2px;}
.dsh-po-btn:disabled{opacity:.45;cursor:default;}
.dsh-po-btnPrimary{background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-brand-primary,#4f6bff));
  color:var(--dsw-alias-label-primary-foreground,#fff);}
.dsh-po-btnPrimary:hover:not(:disabled){background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-brand-primary,#4f6bff));
  color:var(--dsw-alias-label-primary-foreground,#fff);filter:brightness(.96);}
.dsh-po-iconBtn{appearance:none;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;
  box-sizing:border-box;width:28px;height:28px;padding:0;border:0;border-radius:999px;background:transparent;cursor:pointer;
  color:var(--dsw-alias-label-secondary,CanvasText);transition:background-color .12s ease,color .12s ease;}
.dsh-po-iconBtn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.14));color:var(--dsw-alias-label-primary,CanvasText);}
.dsh-po-iconBtn:active:not(:disabled){background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.2));}
.dsh-po-iconBtn:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary,#4f6bff));outline-offset:2px;}
.dsh-po-iconBtn:disabled{opacity:.45;cursor:default;}
.dsh-po-iconBtn svg{display:block;width:18px;height:18px;}
.dsh-po-close svg{width:16px;height:16px;}
.dsh-po-inlineBtn{appearance:none;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;
  color:var(--dsw-alias-label-secondary,CanvasText);font-size:11px;line-height:1.4;padding:2px 5px;cursor:pointer;white-space:nowrap;}
.dsh-po-inlineBtn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.14));color:var(--dsw-alias-label-primary,CanvasText);}
.dsh-po-inlineBtn:disabled{opacity:.45;cursor:default;}
/* 窄窗口：收紧内边距和按钮组，信息与全部操作保持可见。 */
.dsh-po-card[data-width="compact"] .dsh-po-head{gap:8px;padding:10px 12px 8px;}
.dsh-po-card[data-width="compact"] .dsh-po-mark{width:24px;height:24px;}
.dsh-po-card[data-width="compact"] .dsh-po-mark svg{width:14px;height:14px;}
.dsh-po-card[data-width="compact"] .dsh-po-commandRow{padding:0 12px 8px;gap:4px 6px;}
.dsh-po-card[data-width="compact"] .dsh-po-content{padding:0 12px 10px;gap:6px;}
.dsh-po-card[data-width="compact"] .dsh-po-resultSurface{padding:10px 12px;}
.dsh-po-card[data-width="compact"] .dsh-po-input{min-height:104px;max-height:200px;}
.dsh-po-card[data-width="compact"] .dsh-po-foot{padding:8px 12px 10px;gap:6px;}
.dsh-po-card[data-width="compact"] .dsh-po-footRight{width:100%;margin-left:0;justify-content:flex-end;}
.dsh-po-card[data-width="compact"] .dsh-po-select{width:100%;max-width:none;}
.dsh-po-card[data-width="compact"] .dsh-po-btn{padding:0 8px;}
.dsh-po-card[data-width="tiny"] .dsh-po-head{gap:6px;padding:9px 10px 8px;}
.dsh-po-card[data-width="tiny"] .dsh-po-mark{display:none;}
.dsh-po-card[data-width="tiny"] .dsh-po-title{font-size:12.5px;}
.dsh-po-card[data-width="tiny"] .dsh-po-badge{height:20px;padding:0 7px;font-size:10.5px;}
.dsh-po-card[data-width="tiny"] .dsh-po-commandRow{padding:0 10px 8px;font-size:11px;}
.dsh-po-card[data-width="tiny"] .dsh-po-content{padding:0 10px 9px;}
.dsh-po-card[data-width="tiny"] .dsh-po-resultSurface{padding:10px 11px;}
.dsh-po-card[data-width="tiny"] .dsh-po-body{font-size:12.5px;line-height:1.6;}
.dsh-po-card[data-width="tiny"] .dsh-po-input{min-height:92px;padding:10px 11px;font-size:12.5px;}
.dsh-po-card[data-width="tiny"] .dsh-po-foot{padding:8px 10px 9px;gap:6px;}
.dsh-po-card[data-width="tiny"] .dsh-po-btn{height:28px;padding:0 7px;gap:4px;font-size:11.5px;}
.dsh-po-card[data-width="tiny"] .dsh-po-iconBtn.dsh-po-close{width:26px;height:26px;}
.dsh-po-card[data-width="tiny"] .dsh-po-select{height:28px;font-size:11.5px;}
/* 矮窗口/上方空间不足：标题与底部操作行固定，只让中间内容内部滚动。 */
.dsh-po-card[data-height="short"]{overflow:hidden;}
.dsh-po-card[data-height="short"] .dsh-po-head{padding-top:9px;padding-bottom:7px;}
.dsh-po-card[data-height="short"] .dsh-po-content{flex:1 1 auto;min-height:0;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;}
.dsh-po-card[data-height="short"] .dsh-po-resultSurface{flex:none;max-height:none;overflow:visible;}
.dsh-po-card[data-height="short"] .dsh-po-input{min-height:92px;max-height:min(240px,40vh);}
@keyframes dsh-po-in{from{opacity:0;transform:translateY(4px);}to{opacity:1;transform:none;}}
@keyframes dsh-po-spin{to{transform:rotate(360deg);}}
@media (prefers-reduced-motion:reduce){.dsh-po-card{animation:none;}.dsh-po-spinner{animation:none;}}
@media (max-width:640px){.dsh-po-legacy .dsh-po-head{padding-left:12px;padding-right:12px;}
  .dsh-po-legacy .dsh-po-content{padding-left:12px;padding-right:12px;}
  .dsh-po-legacy .dsh-po-foot{padding-left:12px;padding-right:12px;}
  .dsh-po-legacy .dsh-po-footRight{width:100%;margin-left:0;justify-content:flex-end;}}
`;
    let styleNode = null;
    function ensureStyles() {
      if (typeof document === 'undefined' || !document.head) return;
      const existing = styleNode || (typeof document.querySelector === 'function'
        ? document.querySelector('style[data-dsh-prompt-optimizer]')
        : null);
      if (existing) {
        styleNode = existing;
        if (existing.textContent !== OPTIMIZER_CSS) existing.textContent = OPTIMIZER_CSS;
        return;
      }
      const style = document.createElement('style');
      style.setAttribute('data-dsh-prompt-optimizer', '');
      style.textContent = OPTIMIZER_CSS;
      document.head.appendChild(style);
      styleNode = style;
    }
    function removeStyles() {
      if (!styleNode) return;
      if (typeof styleNode.remove === 'function') styleNode.remove();
      else if (styleNode.parentNode && typeof styleNode.parentNode.removeChild === 'function') styleNode.parentNode.removeChild(styleNode);
      styleNode = null;
    }

    function clamp(value, min, max) {
      return Math.min(Math.max(value, min), max);
    }

    /** 输入卡片上方若有可见的待办任务栏，把它的顶边作为面板的可用空间下边界。 */
    function overlayCeilingTop(anchor, anchorRect) {
      const anchorTop = Number(anchorRect && anchorRect.top);
      if (!Number.isFinite(anchorTop) || !anchor || typeof anchor.closest !== 'function') return anchorTop;
      let seat = null;
      try { seat = anchor.closest('[data-composer-seat]'); } catch { return anchorTop; }
      if (!seat || typeof seat.querySelectorAll !== 'function') return anchorTop;
      let panels;
      try { panels = seat.querySelectorAll('[data-testid="todo-panel"]'); } catch { return anchorTop; }
      let ceiling = anchorTop;
      for (const panel of panels || []) {
        if (!panel || typeof panel.getBoundingClientRect !== 'function') continue;
        let rect;
        try { rect = panel.getBoundingClientRect(); } catch { continue; }
        const top = Number(rect && rect.top);
        const height = Number(rect && rect.height);
        const width = Number(rect && rect.width);
        if (![top, height, width].every(Number.isFinite) || height <= 0 || width <= 0) continue;
        if (top < anchorTop && top < ceiling) ceiling = top;
      }
      return ceiling;
    }

    /**
     * 由输入区锚点矩形、任务栏顶边和文档视口算卡片位置、上限和布局档位。
     * 面板优先贴在任务栏/输入卡片上方；上方不足固定高度门槛时退到视口内滚动。
     */
    function computeOverlayGeometry(anchorRect, viewport, ceilingTop) {
      const viewportWidth = Number(viewport && viewport.width);
      const viewportHeight = Number(viewport && viewport.height);
      const anchorWidth = Number(anchorRect && anchorRect.width);
      const anchorTopRaw = Number(anchorRect && anchorRect.top);
      const anchorLeft = Number(anchorRect && anchorRect.left);
      if (![viewportWidth, viewportHeight, anchorWidth, anchorTopRaw, anchorLeft].every(Number.isFinite)
        || viewportWidth <= 0 || viewportHeight <= 0 || anchorWidth <= 0) return null;
      const margin = Math.min(OVERLAY_MARGIN, viewportWidth / 4, viewportHeight / 4);
      const width = Math.min(anchorWidth, viewportWidth - margin * 2);
      if (!(width > 0)) return null;
      const left = clamp(anchorLeft, margin, viewportWidth - margin - width);
      const ceiling = Number(ceilingTop);
      const boundary = Number.isFinite(ceiling) && ceiling < anchorTopRaw ? ceiling : anchorTopRaw;
      const anchorTop = clamp(boundary, margin, viewportHeight - margin);
      const availableAbove = anchorTop - OVERLAY_GAP - margin;
      const widthClass = width < OVERLAY_TINY_WIDTH ? 'tiny' : width < OVERLAY_COMPACT_WIDTH ? 'compact' : 'regular';
      const pinnedMin = widthClass === 'tiny' ? OVERLAY_MIN_TINY_ANCHORED_HEIGHT : OVERLAY_MIN_ANCHORED_HEIGHT;
      const placement = availableAbove >= pinnedMin ? 'above' : 'overlay';
      const maxHeight = placement === 'above'
        ? Math.min(OVERLAY_MAX_HEIGHT, availableAbove)
        : viewportHeight - margin * 2;
      if (!(maxHeight > 0)) return null;
      const heightClass = maxHeight < OVERLAY_SHORT_HEIGHT ? 'short' : 'regular';
      const geometry = { placement, left, width, maxHeight, widthClass, heightClass };
      if (placement === 'above') geometry.bottom = viewportHeight - anchorTop + OVERLAY_GAP;
      else geometry.top = margin;
      return geometry;
    }

    function geometryKey(geometry) {
      return geometry
        ? [geometry.placement, geometry.left, geometry.width, geometry.maxHeight,
          geometry.bottom, geometry.top, geometry.widthClass, geometry.heightClass].join('|')
        : '';
    }

    /**
     * 立即量一次锚点，并观察锚点、输入卡片与整个输入区；返回更新和清理句柄。
     * 只用锚点与 ResizeObserver，并在锚点所在输入区读取任务条的公开 DOM 标记，不读取 DSH 内部状态或使用全局选择器。
     */
    function observeOverlayGeometry(anchor, readViewport, onChange) {
      let disposed = false;
      const measure = () => {
        if (disposed) return;
        const anchorRect = anchor.getBoundingClientRect();
        onChange(computeOverlayGeometry(anchorRect, readViewport(), overlayCeilingTop(anchor, anchorRect)));
      };
      measure();
      let observer = null;
      if (typeof ResizeObserver === 'function') {
        try {
          observer = new ResizeObserver(measure);
          observer.observe(anchor);
          const card = typeof anchor.closest === 'function' ? anchor.closest('[data-composer-card]') : null;
          if (card && card !== anchor) observer.observe(card);
          const seat = typeof anchor.closest === 'function' ? anchor.closest('[data-composer-seat]') : null;
          if (seat && seat !== anchor && seat !== card) observer.observe(seat);
        } catch {
          observer = null;
        }
      }
      return {
        update: measure,
        dispose() {
          disposed = true;
          if (observer && typeof observer.disconnect === 'function') {
            try { observer.disconnect(); } catch { /* 观察器已失效 */ }
          }
        },
      };
    }

    /** 面板打开时跟踪几何；只有位置/尺寸/档位变化才触发重渲染。 */
    function useOverlayGeometry(anchorRef, active, viewport, sessionId) {
      const [geometry, setGeometry] = useState(null);
      const lastKeyRef = useRef('');
      const viewportWidth = viewport && Number.isFinite(viewport.width) ? viewport.width : 0;
      const viewportHeight = viewport && Number.isFinite(viewport.height) ? viewport.height : 0;
      useLayoutEffect(() => {
        const anchor = anchorRef.current;
        if (!active || !anchor) {
          if (lastKeyRef.current !== '') {
            lastKeyRef.current = '';
            setGeometry(null);
          }
          return undefined;
        }
        const observation = observeOverlayGeometry(anchor, () => viewport, (next) => {
          const key = geometryKey(next);
          if (key === lastKeyRef.current) return;
          lastKeyRef.current = key;
          setGeometry(next);
        });
        return () => observation.dispose();
      }, [active, sessionId, viewportWidth, viewportHeight]);
      return geometry;
    }

    /** 从 ContentBlock 数组提取纯文本。 */
    function textOfContent(content) {
      if (typeof content === 'string') return content.trim();
      if (!Array.isArray(content)) return '';
      const parts = [];
      for (const block of content) {
        if (!block || typeof block !== 'object') continue;
        if (block.type === 'text' && typeof block.text === 'string') parts.push(block.text);
      }
      return parts.join('\n').trim();
    }

    /** User nodes carry content blocks; assistant nodes carry presentation blocks. */
    function textOfNode(node) {
      if (!node || typeof node !== 'object') return '';
      if (node.kind === 'assistant') {
        const blocks = Array.isArray(node.blocks) ? node.blocks : [];
        return blocks
          .filter(block => block && block.kind === 'text' && typeof block.text === 'string')
          .map(block => block.text)
          .join('\n')
          .trim();
      }
      if (node.kind === 'user') return textOfContent(node.content);
      return '';
    }

    /** 从聊天快照读取最近的消息作为上下文。 */
    function contextOfNodes(nodes) {
      if (!Array.isArray(nodes)) return [];
      const messages = [];
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        if (node.kind !== 'user' && node.kind !== 'assistant') continue;
        const text = textOfNode(node).slice(0, MAX_MESSAGE_CHARS);
        if (text) messages.push({ role: node.kind, text });
      }
      const recent = messages.slice(-MAX_CONTEXT_MESSAGES);
      let total = 0;
      const bounded = [];
      for (let i = recent.length - 1; i >= 0; i -= 1) {
        const room = Math.min(MAX_MESSAGE_CHARS, MAX_CONTEXT_CHARS - total);
        if (room <= 0) break;
        const text = recent[i].text.slice(0, room).trim();
        if (!text) continue;
        bounded.unshift({ role: recent[i].role, text });
        total += text.length;
      }
      return bounded;
    }

    async function copyText(text) {
      if (!text) return;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
          return;
        }
      } catch { /* 回退到 execCommand */ }
      try {
        const area = document.createElement('textarea');
        area.value = text;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        document.body.removeChild(area);
      } catch { /* 复制失败时静默：不打扰对话 */ }
    }

    /** 发起优化；源提示词与上下文一并提交给 Host，由 Host 补全当前会话上下文。 */
    async function runOptimize(sessionId, prompt, context) {
      const trimmed = String(prompt ?? '').trim();
      if (!trimmed) return;
      cancelActive(sessionId);
      const controller = new AbortController();
      controllers.set(sessionId, controller);
      const requestId = (stateOf(sessionId).requestId || 0) + 1;
      update(sessionId, { mode: 'loading', source: trimmed, optimized: '', error: '', notice: '', specifyText: trimmed, requestId });
      try {
        const response = await fetch(API, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sessionId, prompt: trimmed, context }),
          signal: controller.signal,
        });
        const raw = await response.text();
        if (stateOf(sessionId).requestId !== requestId) return; // 已有更新的请求
        if (!response.ok) {
          let message = `优化失败（HTTP ${response.status}）`;
          try {
            const payload = JSON.parse(raw);
            if (payload && typeof payload.error === 'string' && payload.error) message = payload.error;
          } catch { /* 保留默认提示 */ }
          update(sessionId, { mode: 'error', error: message });
          return;
        }
        const optimized = String(raw ?? '').trim();
        if (!optimized) {
          update(sessionId, { mode: 'error', error: '优化结果为空' });
          return;
        }
        const history = [...stateOf(sessionId).history, {
          source: trimmed, optimized, applied: false, rolledBack: false,
        }].slice(-MAX_HISTORY);
        update(sessionId, { mode: 'done', source: trimmed, optimized, error: '', notice: '', history });
      } catch (error) {
        if (stateOf(sessionId).requestId !== requestId) return;
        if (error?.name === 'AbortError') return; // 用户关闭、重新发起或切换了请求
        update(sessionId, { mode: 'error', error: error?.message || '优化请求失败' });
      } finally {
        if (controllers.get(sessionId) === controller) controllers.delete(sessionId);
      }
    }

    function clearPendingSubmit(sessionId) {
      const guard = submissionGuards.get(sessionId);
      if (!guard) return;
      if (guard.timer) clearTimeout(guard.timer);
      submissionGuards.delete(sessionId);
    }

    function clearDraftEdit(sessionId) {
      draftGuards.delete(sessionId);
      expectedDrafts.delete(sessionId);
    }

    function closePanel(sessionId) {
      cancelActive(sessionId);
      clearPendingSubmit(sessionId);
      clearDraftEdit(sessionId);
      update(sessionId, { mode: 'idle', error: '', notice: '', commandToken: '', commandPrefix: '' });
    }

    /** 把输入区已认领的开头指令与正文分开；没有 claim 时整段都按正文处理。 */
    function splitLeadingCommand(draft, claimToken) {
      const text = typeof draft === 'string' ? draft : '';
      const token = typeof claimToken === 'string' ? claimToken.trimEnd() : '';
      if (!token) return { commandToken: '', commandPrefix: '', body: text };
      const leading = text.slice(0, text.length - text.trimStart().length);
      const restText = text.slice(leading.length);
      if (!restText.startsWith(token)) return { commandToken: '', commandPrefix: '', body: text };
      const after = restText.slice(token.length);
      const match = /^\s*/.exec(after);
      const separator = match ? match[0] : '';
      return {
        commandToken: token,
        commandPrefix: leading + token + separator,
        body: after.slice(separator.length),
      };
    }

    function writeDraft(inputActions, text, commandToken) {
      if (typeof inputActions?.setDraft !== 'function') {
        throw new Error('当前输入区不可用');
      }
      if (commandToken) {
        try {
          // DSH 的草稿快照写入可以保留开头指令 chip；slot 的公开类型只标了 string，
          // 当前运行时直接转发给 SessionInput.setDraft(DraftInput)。
          inputActions.setDraft({ text, references: [], command: { token: commandToken } });
          return;
        } catch {
          // 旧版或异常实现退回完整纯文本；指令文本仍保留在开头。
        }
      }
      inputActions.setDraft(text);
    }

    function openSpecify(sessionId, draft, claimToken) {
      cancelActive(sessionId);
      clearPendingSubmit(sessionId);
      clearDraftEdit(sessionId);
      const split = splitLeadingCommand(typeof draft === 'string' ? draft : '', claimToken);
      update(sessionId, {
        mode: 'specify',
        error: '',
        notice: '',
        // 每次打开都以当前输入框草稿为准；指令和正文分开，指令不送进优化模型。
        specifyText: split.body,
        commandToken: split.commandToken,
        commandPrefix: split.commandPrefix,
      });
    }

    function replaceDraft(sessionId, inputActions, text, draftBeforeApply, draftBeforeCommand) {
      const state = stateOf(sessionId);
      if (!state.history.length) return;
      if (typeof inputActions?.setDraft !== 'function') {
        update(sessionId, { error: '当前输入区不可用，无法替换草稿' });
        return;
      }
      const prefix = state.commandToken ? (state.commandPrefix || state.commandToken + ' ') : '';
      const fullText = prefix + text;
      expectedDrafts.set(sessionId, { text: fullText, commandToken: state.commandToken, body: text });
      try {
        writeDraft(inputActions, fullText, state.commandToken);
      } catch {
        expectedDrafts.delete(sessionId);
        update(sessionId, { error: '当前输入区不可用，无法替换草稿' });
        return;
      }
      const index = state.history.length - 1;
      const entry = state.history[index];
      const next = state.history.slice();
      // Record the draft the first time an entry is applied. Re-applying the same result
      // must not turn the optimized text into its own rollback target.
      next[index] = entry.applied
        ? entry
        : { ...entry, applied: true, rolledBack: false, draftBeforeApply, draftBeforeCommand: draftBeforeCommand || '' };
      update(sessionId, { history: next, notice: '' });
    }

    /** 回退最近一次已应用的替换；面板保留，可继续回退更早的应用记录。 */
    function rollback(sessionId, inputActions) {
      const state = stateOf(sessionId);
      const history = state.history;
      let index = -1;
      for (let i = history.length - 1; i >= 0; i -= 1) {
        if (history[i].applied && !history[i].rolledBack) { index = i; break; }
      }
      if (index < 0) return;
      const entry = history[index];
      if (typeof inputActions?.setDraft !== 'function') {
        update(sessionId, { error: '当前输入区不可用，无法回退' });
        return;
      }
      const restore = entry.draftBeforeApply !== undefined ? entry.draftBeforeApply : entry.source;
      const restoreCommand = typeof entry.draftBeforeCommand === 'string' ? entry.draftBeforeCommand : '';
      const restored = splitLeadingCommand(restore, restoreCommand);
      expectedDrafts.set(sessionId, { text: restore, commandToken: restoreCommand, body: restored.body });
      try {
        writeDraft(inputActions, restore, restoreCommand);
      } catch {
        expectedDrafts.delete(sessionId);
        update(sessionId, { error: '当前输入区不可用，无法回退' });
        return;
      }
      const nextHistory = history.map((item, i) => i === index ? { ...item, rolledBack: true, applied: false } : item);
      update(sessionId, {
        error: '',
        notice: '已回退到优化前版本',
        specifyText: entry.source,
        history: nextHistory,
        commandToken: restored.commandToken,
        commandPrefix: restored.commandPrefix,
      });
    }

    /**
     * 跟随 DSH 输入状态机：只有进入 adjudicating/submitting/sending 后，
     * 草稿被清空或只留下发送后输入的后缀，才认为发送成功并关闭面板。
     * claimed 是普通编辑中的指令 chip，不是发送。
     */
    function observeSubmission(sessionId, phase, draft, mode) {
      if (mode === 'idle') {
        clearPendingSubmit(sessionId);
        return;
      }
      const busy = phase === 'adjudicating' || phase === 'submitting' || phase === 'sending';
      let guard = submissionGuards.get(sessionId);
      if (busy) {
        if (!guard) {
          guard = { snapshot: draft, timer: null };
          submissionGuards.set(sessionId, guard);
        } else {
          if (guard.timer) { clearTimeout(guard.timer); guard.timer = null; }
          guard.snapshot = draft;
        }
        return;
      }
      if (!guard) return;
      if (phase === 'claimed') {
        clearPendingSubmit(sessionId);
        return;
      }
      if (phase !== 'plain') return;
      if (draft !== guard.snapshot) {
        clearPendingSubmit(sessionId);
        closePanel(sessionId);
        return;
      }
      if (guard.timer) return;
      // 没有草稿变化是拒绝/失败；等一个事件轮次，避免把状态更新次序误判成成功。
      guard.timer = setTimeout(() => {
        const current = submissionGuards.get(sessionId);
        if (current === guard) {
          if (current.timer) clearTimeout(current.timer);
          submissionGuards.delete(sessionId);
        }
      }, 0);
    }

    /**
     * 面板打开期间，用户一旦继续编辑输入区就收起面板。
     * 保留“手动清空草稿不关闭”；本插件自己的替换/回退写入通过 expectedDrafts 排除，
     * 避免刚点替换就误关闭。首次打开只记录基线，不视为用户输入。
     */
    function observeDraftEdit(sessionId, draft, mode) {
      if (mode === 'idle') {
        clearDraftEdit(sessionId);
        return;
      }
      const nextDraft = typeof draft === 'string' ? draft : '';
      let guard = draftGuards.get(sessionId);
      if (!guard) {
        draftGuards.set(sessionId, { lastDraft: nextDraft });
        return;
      }
      const expected = expectedDrafts.get(sessionId);
      if (expected !== undefined) {
        if (nextDraft === expected.text) {
          guard.lastDraft = nextDraft;
          return;
        }
        if (nextDraft === guard.lastDraft) return;
        // DSH 异步恢复指令 chip 时可能只规范分隔空白，正文不变；这不是用户编辑。
        if (expected.commandToken) {
          const normalized = splitLeadingCommand(nextDraft, expected.commandToken);
          if (normalized.commandToken === expected.commandToken && normalized.body === expected.body) {
            guard.lastDraft = nextDraft;
            return;
          }
        }
        expectedDrafts.delete(sessionId);
      }
      if (nextDraft === guard.lastDraft) return;
      guard.lastDraft = nextDraft;
      if (nextDraft === '') {
        // 保留 1.3.1 的手动清空行为；发送被接受时仍由 observeSubmission 关闭。
        return;
      }
      closePanel(sessionId);
    }

    function CloseIcon() {
      return h('svg', { viewBox: '0 0 16 16', width: 16, height: 16, fill: 'none', 'aria-hidden': 'true', focusable: 'false' },
        h('path', { d: 'M4 4l8 8M12 4l-8 8', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }));
    }

    function CopyIcon() {
      return h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': 'true', focusable: 'false' },
        h('rect', { x: 5.3, y: 5.3, width: 7.2, height: 8, rx: 1.5, stroke: 'currentColor', strokeWidth: 1.3 }),
        h('path', { d: 'M10.6 5.3V4.1A1.1 1.1 0 0 0 9.5 3H4.1A1.1 1.1 0 0 0 3 4.1v4.9a1.1 1.1 0 0 0 1.1 1.1h1.2', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' }));
    }

    function RollbackIcon() {
      return h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': 'true', focusable: 'false' },
        h('path', { d: 'M5 3.2 2.4 5.8 5 8.4M2.7 5.8h6.5a3.3 3.3 0 0 1 0 6.6H7', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round' }));
    }

    function ReplaceIcon() {
      return h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': 'true', focusable: 'false' },
        h('path', { d: 'M3 5.5h9m-2.5-2.5L12 5.5 9.5 8M13 10.5H4m2.5-2.5L4 10.5 6.5 13', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round' }));
    }

    function SparkIcon() {
      return h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': 'true', focusable: 'false' },
        h('path', { d: 'M8 2l1.15 4.1L13.2 7.2l-4.05 1.1L8 12.4 6.85 8.3 2.8 7.2l4.05-1.1z', fill: 'currentColor' }),
        h('path', { d: 'M12.8 2.2v2.4M11.6 3.4h2.4', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round' }));
    }

    function AlertIcon() {
      return h('svg', { viewBox: '0 0 16 16', width: 15, height: 15, fill: 'none', 'aria-hidden': 'true', focusable: 'false' },
        h('circle', { cx: 8, cy: 8, r: 5.7, stroke: 'currentColor', strokeWidth: 1.3 }),
        h('path', { d: 'M8 4.9v3.6', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }),
        h('circle', { cx: 8, cy: 11, r: 0.75, fill: 'currentColor' }));
    }

    /** 所有状态共用的卡片外壳：标题、指令标签、内容、操作栏。 */
    function PanelShell({ sessionId, state, badge, badgeClass, dataState, children, footer, layout }) {
      const safeId = String(sessionId || '').replace(/[^A-Za-z0-9_-]/g, '');
      const floating = Boolean(layout);
      const cardStyle = floating ? (layout.placement === 'above'
        ? { left: layout.left, width: layout.width, maxHeight: layout.maxHeight, bottom: layout.bottom }
        : { left: layout.left, width: layout.width, maxHeight: layout.maxHeight, top: layout.top }) : undefined;
      return h('div', {
        className: floating
          ? `dsh-po-card dsh-po-floating${layout.portaled ? ' dsh-po-portaled' : ''}`
          : 'dsh-po-card dsh-po-legacy',
        'data-prompt-optimizer': dataState,
        ...(floating ? {
          'data-placement': layout.placement,
          'data-width': layout.widthClass,
          'data-height': layout.heightClass,
        } : {}),
        style: cardStyle,
        role: 'group', 'aria-label': '提示词优化',
      },
        h('div', { className: 'dsh-po-head' },
          h('span', { className: 'dsh-po-mark', 'aria-hidden': 'true' },
            h(OrbitIcon, { idSuffix: 'panel-' + safeId })),
          h('span', { className: 'dsh-po-title' }, '提示词优化'),
          h('span', { className: `dsh-po-badge ${badgeClass || ''}`.trim() }, badge),
          h('button', {
            type: 'button', className: 'dsh-po-iconBtn dsh-po-close',
            title: '关闭提示词优化窗口', 'aria-label': '关闭提示词优化窗口',
            onClick: () => closePanel(sessionId),
          }, h(CloseIcon)),
        ),
        state.commandToken ? h('div', { className: 'dsh-po-commandRow' },
          h('span', null, '保留指令'),
          h('code', { className: 'dsh-po-commandChip' }, state.commandToken),
          h('span', { className: 'dsh-po-commandHint' }, '不参与优化，替换时自动带回'),
        ) : null,
        h('div', { className: 'dsh-po-content' }, children),
        footer || null,
      );
    }

    /** 结果卡片：正文只呈现优化后的提示词，不附解释、对比或建议。 */
    function ResultPanel({ sessionId, state, inputActions, draft, currentCommandToken, busy, layout }) {
      const canRollback = state.history.some(item => item.applied && !item.rolledBack);
      return h(PanelShell, {
        sessionId, state, badge: '已完成', badgeClass: 'dsh-po-badgeSuccess', dataState: 'result', layout,
        footer: h('div', { className: 'dsh-po-foot' },
          h('button', {
            type: 'button', className: 'dsh-po-btn dsh-po-btnPrimary', disabled: busy,
            title: '用优化结果替换原提示词',
            onClick: () => replaceDraft(sessionId, inputActions, state.optimized, draft, currentCommandToken),
          }, h(ReplaceIcon), h('span', null, '替换原提示词')),
          h('div', { className: 'dsh-po-footRight' },
            h('button', {
              type: 'button', className: 'dsh-po-btn',
              title: '复制优化后的提示词',
              onClick: () => { void copyText(state.optimized); },
            }, h(CopyIcon), h('span', null, '复制优化结果')),
            h('button', {
              type: 'button', className: 'dsh-po-btn',
              title: '复制优化前的提示词',
              onClick: () => { void copyText(state.source); },
            }, h(CopyIcon), h('span', null, '复制原提示词')),
            h('button', {
              type: 'button', className: 'dsh-po-btn', disabled: !canRollback || busy,
              title: '恢复优化前版本',
              onClick: () => rollback(sessionId, inputActions),
            }, h(RollbackIcon), h('span', null, '回退')),
          ),
        ),
      },
        state.error ? h('div', { className: 'dsh-po-errorBox', role: 'alert' }, h(AlertIcon), h('span', null, state.error)) : null,
        state.notice ? h('div', { className: 'dsh-po-notice', role: 'status' }, state.notice) : null,
        h('div', { className: 'dsh-po-resultSurface' }, h('div', { className: 'dsh-po-body' }, state.optimized)),
      );
    }

    /** 指定提示词卡片：可输入 / 粘贴或从最近用户消息中选取。 */
    function SpecifyPanel({ sessionId, state, inputActions, nodes, busy, layout }) {
      const [selected, setSelected] = useState('');
      const recent = useMemo(() => {
        const items = [];
        for (const node of Array.isArray(nodes) ? nodes : []) {
          if (node?.kind !== 'user') continue;
          const text = textOfNode(node);
          if (text && !items.includes(text)) items.push(text);
        }
        return items.slice(-10).reverse();
      }, [nodes]);
      const context = useMemo(() => contextOfNodes(nodes), [nodes]);
      return h(PanelShell, {
        sessionId, state, badge: '指定提示词', badgeClass: 'dsh-po-badgeMuted', dataState: 'specify', layout,
        footer: h('div', { className: 'dsh-po-foot' },
          recent.length > 0 ? h('select', {
            className: 'dsh-po-select',
            'aria-label': '最近提示词',
            value: selected,
            onChange: (event) => {
              const value = event.target.value;
              setSelected(value);
              if (value) update(sessionId, { specifyText: value });
            },
          }, [h('option', { key: '', value: '' }, '最近提示词…'),
            ...recent.map((text, index) => h('option', { key: index, value: text },
              text.length > 60 ? `${text.slice(0, 59)}…` : text))]) : null,
          h('div', { className: 'dsh-po-footRight' },
            h('button', {
              type: 'button', className: 'dsh-po-btn',
              onClick: () => closePanel(sessionId),
            }, '取消'),
            h('button', {
              type: 'button', className: 'dsh-po-btn dsh-po-btnPrimary',
              disabled: !state.specifyText.trim() || busy,
              onClick: () => { void runOptimize(sessionId, state.specifyText, context); },
            }, h(SparkIcon), h('span', null, '按上下文优化')),
          ),
        ),
      },
        state.error ? h('div', { className: 'dsh-po-errorBox', role: 'alert' }, h(AlertIcon), h('span', null, state.error)) : null,
        state.notice ? h('div', { className: 'dsh-po-notice', role: 'status' }, state.notice) : null,
        h('textarea', {
          className: 'dsh-po-input',
          'aria-label': state.commandToken ? '指令后面的提示词内容' : '要优化的提示词',
          value: state.specifyText,
          placeholder: state.commandToken ? '输入指令后面的提示词内容…' : '输入或粘贴要优化的提示词…',
          onChange: (event) => update(sessionId, { specifyText: event.target.value }),
        }),
      );
    }

    /** 所有状态共享的输入区订阅与提交/草稿观察。 */
    function useOverlayModel({ sessionId, useChat, useInput }) {
      const state = useOptimizerState(sessionId);
      const nodes = useChat(s => s.legacy?.nodes);
      const draft = useInput(s => s.draft);
      const phase = useInput(s => s.phase);
      const currentCommandToken = useInput(s => s.claim?.token || '');
      useEffect(() => {
        observeSubmission(sessionId, phase, draft, state.mode);
      }, [sessionId, phase, draft, state.mode]);
      useEffect(() => {
        observeDraftEdit(sessionId, draft, state.mode);
      }, [sessionId, draft, state.mode]);
      useEffect(() => () => {
        clearPendingSubmit(sessionId);
        clearDraftEdit(sessionId);
      }, [sessionId]);
      const busy = phase === 'adjudicating' || phase === 'submitting' || phase === 'sending';
      return { state, nodes, draft, currentCommandToken, busy };
    }

    /** 所有尺寸和输入状态下都把同一张卡片交给对应布局渲染。 */
    function OverlayCard({ sessionId, inputActions, state, nodes, draft, currentCommandToken, busy, layout }) {
      if (state.mode === 'specify') {
        return h(SpecifyPanel, { sessionId, state, inputActions, nodes, busy, layout });
      }
      if (state.mode === 'done') {
        return h(ResultPanel, { sessionId, state, inputActions, draft, currentCommandToken, busy, layout });
      }
      if (state.mode === 'loading') {
        return h(PanelShell, {
          sessionId, state, badge: '优化中', badgeClass: 'dsh-po-badgeBusy', dataState: 'status', layout,
        },
          h('div', { className: 'dsh-po-loading', role: 'status', 'aria-live': 'polite', 'aria-busy': 'true' },
            h('span', { className: 'dsh-po-spinner', 'aria-hidden': 'true' }),
            h('span', null, '正在结合当前对话优化…'),
          ));
      }
      return h(PanelShell, {
        sessionId, state, badge: '失败', badgeClass: 'dsh-po-badgeError', dataState: 'status', layout,
      },
        h('div', { className: 'dsh-po-errorBox', role: 'alert' },
          h(AlertIcon), h('span', null, state.error || '优化请求失败')));
    }

    /** 与 DSH 的会话布局阶段保持一致：空白会话是居中 hero，其余是停靠的 active 对话。 */
    function conversationShellPhase(session, conversation) {
      if (session === undefined || conversation === undefined) return 'blank';
      const active = (conversation.activeTargets && conversation.activeTargets.size > 0)
        || (!session.blank && !session.awaitingFirstTurn)
        || session.running === true;
      return active ? 'active' : session.promptAttempted ? 'engaging' : 'blank';
    }

    function isHeroConversationLayout(sessionId, session, conversation, summaryBlank) {
      const shellPhase = conversationShellPhase(session, conversation);
      const settling = sessionId !== undefined && shellPhase === 'blank'
        && session?.openState === 'loading' && summaryBlank !== true;
      return sessionId !== undefined && !settling && shellPhase === 'blank'
        && (session?.openState === 'open' || summaryBlank === true);
    }

    /**
     * 当前 DSH：在插槽内留下自己的零高锚点，并按会话阶段选择图层。
     * active 会话的输入区自带合成层；卡片必须 portal 到 body，并排在输入区（z-index:9）之下，
     * 这样输入区里的 /、@ 候选菜单和命令 popup 始终在卡片之上。
     * hero 会话的根节点通过 isolation 创建独立层叠上下文，body 里的 portal 永远高于其中的菜单；
     * 因此 hero 时卡片留在插槽内以 fixed 定位，与菜单共享同一层叠上下文，由菜单自身的 z-index:100 压住卡片。
     */
    function PortalOverlayPanel({
      sessionId, inputActions, useChat, useInput, useDocumentPortal, useDocumentViewport,
      useSession, useConversation, useSessions,
    }) {
      const Portal = useDocumentPortal();
      const viewport = useDocumentViewport();
      const session = useSession(s => s);
      const conversation = useConversation(s => s);
      const summaryBlank = useSessions(s => s?.byId?.[sessionId]?.blank);
      const hero = isHeroConversationLayout(sessionId, session, conversation, summaryBlank);
      const anchorRef = useRef(null);
      const { state, nodes, draft, currentCommandToken, busy } = useOverlayModel({ sessionId, useChat, useInput });
      const active = state.mode !== 'idle';
      const layout = useOverlayGeometry(anchorRef, active, viewport, sessionId);
      if (!active) return null;
      const card = layout ? h(OverlayCard, {
        sessionId, inputActions, state, nodes, draft, currentCommandToken, busy,
        layout: { ...layout, portaled: !hero },
      }) : null;
      return h(React.Fragment, null,
        h('div', {
          ref: anchorRef,
          className: 'dsh-po-anchor',
          'data-prompt-optimizer': 'anchor',
          'aria-hidden': 'true',
        }),
        hero ? card : (card ? h(Portal, null, card) : null),
      );
    }

    /** DSH 未提供文档 portal/视口 hook 时沿用原有的插槽内 CSS 兜底。 */
    function LegacyOverlayPanel({ sessionId, inputActions, useChat, useInput }) {
      const model = useOverlayModel({ sessionId, useChat, useInput });
      if (model.state.mode === 'idle') return null;
      return h(OverlayCard, { sessionId, inputActions, ...model, layout: null });
    }

    // 结果卡片注册一次；有标准 portal、视口与会话阶段 props 时按真实布局分层，否则走旧 CSS 布局。
    function ResultOverlayPanel(props) {
      const required = ['useDocumentPortal', 'useDocumentViewport', 'useSession', 'useConversation', 'useSessions'];
      if (required.every(name => typeof props[name] === 'function')) {
        return h(PortalOverlayPanel, props);
      }
      return h(LegacyOverlayPanel, props);
    }

    /** 选中聊天文本后的浮动条动作。 */
    function SelectionOptimizeAction({ sessionId, readText, clearSelection, dismiss, useChat }) {
      const nodes = useChat(s => s.legacy?.nodes);
      const context = useMemo(() => contextOfNodes(nodes), [nodes]);
      return h('button', {
        type: 'button',
        className: 'dsh-po-inlineBtn',
        title: '按当前对话上下文优化所选提示词',
        onPointerDown: (event) => { event.preventDefault(); },
        onClick: () => {
          const text = readText?.();
          if (!text) { dismiss?.(); return; }
          clearSelection?.();
          dismiss?.();
          void runOptimize(sessionId, text, context);
        },
      }, '优化提示词');
    }

    /** 用户消息操作行里的动作。 */
    function UserMessageOptimizeAction({ sessionId, messageId, useChat }) {
      const nodes = useChat(s => s.legacy?.nodes);
      const context = useMemo(() => contextOfNodes(nodes), [nodes]);
      const text = useMemo(() => {
        for (const node of nodes || []) {
          if (node?.kind === 'user' && node.messageId === messageId) return textOfContent(node.content);
        }
        return '';
      }, [nodes, messageId]);
      if (!text) return null;
      return h('button', {
        type: 'button',
        className: 'dsh-po-inlineBtn',
        title: '按当前对话上下文优化这条提示词',
        onClick: () => { void runOptimize(sessionId, text, context); },
      }, '优化');
    }

    /**
     * D3「准星刻度」图形；几何来自用户选定的 d3-calibrated-orbit.svg。
     * 内联 SVG 而不是外链图片：颜色跟随 currentColor，明暗主题都能自动适配。
     */
    function OrbitIcon({ idSuffix } = {}) {
      const maskId = 'dsh-po-orbit-ticks' + (idSuffix ? '-' + idSuffix : '');
      return h('svg', {
        viewBox: '48 48 416 416',
        width: 18,
        height: 18,
        fill: 'none',
        'aria-hidden': 'true',
        focusable: 'false',
      },
      h('defs', null,
        h('mask', { id: maskId },
          h('rect', { x: 0, y: 0, width: 512, height: 512, fill: '#FFFFFF' }),
          h('g', { fill: 'none', stroke: '#000000', strokeWidth: 10 },
            h('path', { d: 'M 134.8 326 L 78.5 358.5' }),
            h('path', { d: 'M 120.8 219.8 L 58.0 202.9' }),
            h('path', { d: 'M 186.0 134.8 L 153.5 78.5' }),
          ),
        ),
      ),
      h('g', { fill: 'none', stroke: 'currentColor', strokeLinecap: 'butt' },
        h('path', { d: 'M 425.4 226.1 A 172 172 0 1 1 285.9 86.6', strokeWidth: 32, mask: `url(#${maskId})` }),
        h('path', { d: 'M 365.6 246.4 A 110 110 0 1 1 265.6 146.4', strokeWidth: 28 }),
      ),
      h('path', { d: 'M 433 79 L 368 198 L 314 144 Z', fill: 'currentColor' }));
    }

    /** 输入区左侧的圆形提示词优化图标按钮。 */
    function ComposerOptimizeAction({ sessionId, useInput }) {
      const draft = useInput(s => s.draft);
      const claimToken = useInput(s => s.claim?.token || '');
      return h('button', {
        type: 'button',
        className: 'dsh-po-iconBtn',
        title: '优化提示词',
        'aria-label': '优化提示词',
        'data-prompt-optimizer': 'composer',
        onClick: () => openSpecify(sessionId, draft || '', claimToken),
      }, h(OrbitIcon));
    }

    return {
      inject: ['slots'],
      /** 只在离线 smoke 中直接验证纯逻辑；运行时不读取。 */
      __test: {
        splitLeadingCommand,
        observeSubmission,
        observeDraftEdit,
        computeOverlayGeometry,
        overlayCeilingTop,
        geometryKey,
        observeOverlayGeometry,
      },
      apply(ctx) {
        if (typeof ctx.effect === 'function') {
          ctx.effect(() => {
            ensureStyles();
            return () => removeStyles();
          });
        } else {
          ensureStyles();
        }
        ctx.slots.inject('conversation.chat.selection-actions', () => ctx.slots.register(
          { name: 'conversation.chat.selection-actions', id: 'prompt-optimizer.selection', order: 100, label: '优化提示词' },
          SelectionOptimizeAction,
        ));
        ctx.slots.inject('conversation.chat.user-actions', () => ctx.slots.register(
          { name: 'conversation.chat.user-actions', id: 'prompt-optimizer.message', order: 100, label: '优化' },
          UserMessageOptimizeAction,
        ));
        ctx.slots.inject('conversation.input.left', () => ctx.slots.register(
          { name: 'conversation.input.left', id: 'prompt-optimizer.composer', order: 100, label: '优化提示词' },
          ComposerOptimizeAction,
        ));
        ctx.slots.inject('conversation.input.overlay', () => ctx.slots.register(
          { name: 'conversation.input.overlay', id: 'prompt-optimizer.panel', order: -1 },
          ResultOverlayPanel,
        ));
        try {
          console.info('[prompt-optimizer] 已挂载对话内提示词优化入口');
        } catch { /* 无控制台时静默 */ }
      },
    };
  },
});
