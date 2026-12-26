/**
 * dsh-prompt-optimizer — Client 半边。
 *
 * 嵌入对话窗口的提示词优化交互：
 *  - 在聊天消息中选中文本 → 浮动条「优化提示词」
 *  - 用户消息操作行 → 「优化」
 *  - 输入区左侧 → 「优化提示词」（可优化当前草稿，或指定任意提示词 / 选择最近用户消息）
 *  - 优化结果通过 conversation.input.overlay 直接展示在对话窗口输入区上方：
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
    const { useCallback, useEffect, useMemo, useState, useSyncExternalStore } = React;

    const API = '/api/prompt-optimizer/optimize';
    const MAX_HISTORY = 20;
    const MAX_CONTEXT_MESSAGES = 12;
    const MAX_MESSAGE_CHARS = 1200;
    const MAX_CONTEXT_CHARS = 8000;
    const EMPTY_STATE = Object.freeze({
      mode: 'idle',
      source: '',
      optimized: '',
      error: '',
      notice: '',
      specifyText: '',
      history: [],
      requestId: 0,
    });
    const states = new Map();
    const listeners = new Set();
    const controllers = new Map();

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

    /** 一次性注入主题令牌样式；不写死随主题变化的颜色。 */
    let stylesInjected = false;
    function ensureStyles() {
      if (stylesInjected || typeof document === 'undefined') return;
      stylesInjected = true;
      const style = document.createElement('style');
      style.setAttribute('data-dsh-prompt-optimizer', '');
      style.textContent = `
.dsh-po-card{position:absolute;bottom:calc(100% + 4px);left:0;right:0;z-index:100;display:flex;flex-direction:column;
  box-sizing:border-box;max-width:100%;max-height:min(360px,70vh);border-radius:var(--dsw-radius-md,10px);
  border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.28));box-shadow:var(--dsw-elevation-prominent,0 8px 28px rgba(0,0,0,.22));
  background:var(--dsw-alias-bg-l1,var(--dsw-alias-bg-elevated,canvas));color:var(--dsw-alias-label-primary,CanvasText);
  font-family:inherit;overflow:hidden;--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2);}
.dsh-po-bar{display:flex;align-items:center;flex-wrap:wrap;gap:4px;padding:6px 8px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.2));}
.dsh-po-title{font-size:11px;color:var(--dsw-alias-label-tertiary,CanvasText);margin-right:auto;user-select:none;}
.dsh-po-btn{appearance:none;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;
  color:var(--dsw-alias-label-secondary,CanvasText);font-size:11px;line-height:1.4;padding:4px 7px;cursor:pointer;white-space:nowrap;}
.dsh-po-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14));color:var(--dsw-alias-label-primary,CanvasText);}
.dsh-po-btn:disabled{opacity:.45;cursor:default;}
.dsh-po-btnPrimary{color:var(--dsw-alias-label-primary,CanvasText);background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14));}
.dsh-po-body{margin:0;padding:10px 12px;overflow:auto;white-space:pre-wrap;word-break:break-word;
  font-size:13px;line-height:1.6;color:var(--dsw-alias-label-primary,CanvasText);}
.dsh-po-status{padding:10px 12px;font-size:12px;color:var(--dsw-alias-label-secondary,CanvasText);}
.dsh-po-error{padding:10px 12px;font-size:12px;color:var(--dsw-alias-label-danger,#e5484d);}
.dsh-po-input{display:block;box-sizing:border-box;width:100%;min-height:92px;max-height:220px;resize:vertical;
  padding:10px 12px;border:0;outline:none;background:transparent;color:var(--dsw-alias-label-primary,CanvasText);
  font:inherit;font-size:13px;line-height:1.6;}
.dsh-po-select{max-width:180px;border:0;border-radius:var(--dsw-radius-sm,6px);padding:3px 4px;font-size:11px;
  background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12));color:var(--dsw-alias-label-secondary,CanvasText);}
.dsh-po-inlineBtn{appearance:none;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;
  color:var(--dsw-alias-label-secondary,CanvasText);font-size:11px;line-height:1.4;padding:2px 5px;cursor:pointer;white-space:nowrap;}
.dsh-po-inlineBtn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14));color:var(--dsw-alias-label-primary,CanvasText);}
.dsh-po-inlineBtn:disabled{opacity:.45;cursor:default;}
.dsh-po-iconBtn{appearance:none;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;
  box-sizing:border-box;width:28px;height:28px;padding:0;border:0;border-radius:999px;background:transparent;cursor:pointer;
  color:var(--dsw-alias-label-secondary,CanvasText);transition:background-color .12s ease,color .12s ease;}
.dsh-po-iconBtn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14));color:var(--dsw-alias-label-primary,CanvasText);}
.dsh-po-iconBtn:active:not(:disabled){background:var(--dsw-alias-interactive-bg-active,rgba(128,128,128,.2));}
.dsh-po-iconBtn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,currentColor);outline-offset:1px;}
.dsh-po-iconBtn:disabled{opacity:.45;cursor:default;}
.dsh-po-iconBtn svg{display:block;width:18px;height:18px;}
`;
      document.head.appendChild(style);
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

    function closePanel(sessionId) {
      cancelActive(sessionId);
      update(sessionId, { mode: 'idle', error: '', notice: '' });
    }

    function openSpecify(sessionId, draft) {
      cancelActive(sessionId);
      update(sessionId, {
        mode: 'specify',
        error: '',
        notice: '',
        // 每次打开都以当前输入框草稿为准；不能回退到上一次优化残留的 specifyText，
        // 否则用户改了草稿再点图标，会看到上一轮提示词。
        specifyText: typeof draft === 'string' ? draft : '',
      });
    }

    function replaceDraft(sessionId, inputActions, text, draftBeforeApply) {
      const state = stateOf(sessionId);
      if (!state.history.length) return;
      if (typeof inputActions?.setDraft !== 'function') {
        update(sessionId, { error: '当前输入区不可用，无法替换草稿' });
        return;
      }
      try {
        inputActions.setDraft(text);
      } catch {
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
        : { ...entry, applied: true, rolledBack: false, draftBeforeApply };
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
      try {
        inputActions.setDraft(restore);
      } catch {
        update(sessionId, { error: '当前输入区不可用，无法回退' });
        return;
      }
      const nextHistory = history.map((item, i) => i === index ? { ...item, rolledBack: true, applied: false } : item);
      update(sessionId, { error: '', notice: '已回退到优化前版本', specifyText: entry.source, history: nextHistory });
    }

    /** 结果卡片：正文只呈现优化后的提示词，不附解释、对比或建议。 */
    function ResultPanel({ sessionId, state, inputActions, useInput }) {
      const draft = useInput(s => s.draft);
      const canRollback = state.history.some(item => item.applied && !item.rolledBack);
      return h('div', { className: 'dsh-po-card', 'data-prompt-optimizer': 'result' },
        h('div', { className: 'dsh-po-bar' },
          h('button', {
            type: 'button', className: 'dsh-po-btn dsh-po-btnPrimary',
            title: '用优化结果替换原提示词',
            onClick: () => replaceDraft(sessionId, inputActions, state.optimized, draft),
          }, '替换原提示词'),
          h('button', {
            type: 'button', className: 'dsh-po-btn',
            title: '复制优化后的提示词',
            onClick: () => { void copyText(state.optimized); },
          }, '复制优化结果'),
          h('button', {
            type: 'button', className: 'dsh-po-btn',
            title: '复制优化前的提示词',
            onClick: () => { void copyText(state.source); },
          }, '复制原提示词'),
          h('button', {
            type: 'button', className: 'dsh-po-btn', disabled: !canRollback,
            title: '恢复优化前版本',
            onClick: () => rollback(sessionId, inputActions),
          }, '回退'),
          h('button', {
            type: 'button', className: 'dsh-po-btn',
            title: '关闭',
            onClick: () => closePanel(sessionId),
          }, '关闭'),
        ),
        state.error ? h('div', { className: 'dsh-po-error' }, state.error) : null,
        state.notice ? h('div', { className: 'dsh-po-status' }, state.notice) : null,
        h('div', { className: 'dsh-po-body' }, state.optimized),
      );
    }

    /** 指定提示词卡片：可输入 / 粘贴或从最近用户消息中选取。 */
    function SpecifyPanel({ sessionId, state, inputActions, nodes }) {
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
      return h('div', { className: 'dsh-po-card', 'data-prompt-optimizer': 'specify' },
        h('div', { className: 'dsh-po-bar' },
          h('span', { className: 'dsh-po-title' }, '指定提示词'),
          recent.length > 0 ? h('select', {
            className: 'dsh-po-select',
            value: selected,
            onChange: (event) => {
              const value = event.target.value;
              setSelected(value);
              if (value) update(sessionId, { specifyText: value });
            },
          }, [h('option', { key: '', value: '' }, '最近提示词…'),
            ...recent.map((text, index) => h('option', { key: index, value: text },
              text.length > 60 ? `${text.slice(0, 59)}…` : text))]) : null,
          h('button', {
            type: 'button', className: 'dsh-po-btn dsh-po-btnPrimary',
            disabled: !state.specifyText.trim() || state.mode === 'loading',
            onClick: () => { void runOptimize(sessionId, state.specifyText, context); },
          }, '按上下文优化'),
          h('button', {
            type: 'button', className: 'dsh-po-btn',
            onClick: () => closePanel(sessionId),
          }, '取消'),
        ),
        h('textarea', {
          className: 'dsh-po-input',
          value: state.specifyText,
          placeholder: '输入或粘贴要优化的提示词…',
          onChange: (event) => update(sessionId, { specifyText: event.target.value }),
        }),
      );
    }

    // 结果卡片注册一次；标题栏只在 loading / error 时出现，done 时只有操作按钮与优化结果正文。
    function ResultOverlayPanel({ sessionId, inputActions, useChat, useInput }) {
      useEffect(() => { ensureStyles(); }, []);
      const state = useOptimizerState(sessionId);
      const nodes = useChat(s => s.legacy?.nodes);
      if (state.mode === 'idle') return null;
      if (state.mode === 'specify') {
        return h(SpecifyPanel, { sessionId, state, inputActions, nodes });
      }
      if (state.mode === 'done') {
        return h(ResultPanel, { sessionId, state, inputActions, useInput });
      }
      return h('div', { className: 'dsh-po-card', 'data-prompt-optimizer': 'status' },
        h('div', { className: 'dsh-po-bar' },
          h('span', { className: 'dsh-po-title' }, '提示词优化'),
          h('button', { type: 'button', className: 'dsh-po-btn', onClick: () => closePanel(sessionId) }, '关闭'),
        ),
        state.mode === 'loading'
          ? h('div', { className: 'dsh-po-status' }, '优化中…')
          : h('div', { className: 'dsh-po-error' }, state.error),
      );
    }

    /** 选中聊天文本后的浮动条动作。 */
    function SelectionOptimizeAction({ sessionId, readText, clearSelection, dismiss, useChat }) {
      useEffect(() => { ensureStyles(); }, []);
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
      useEffect(() => { ensureStyles(); }, []);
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
    function OrbitIcon() {
      return h('svg', {
        viewBox: '48 48 416 416',
        width: 18,
        height: 18,
        fill: 'none',
        'aria-hidden': 'true',
        focusable: 'false',
      },
      h('defs', null,
        h('mask', { id: 'dsh-po-orbit-ticks' },
          h('rect', { x: 0, y: 0, width: 512, height: 512, fill: '#FFFFFF' }),
          h('g', { fill: 'none', stroke: '#000000', strokeWidth: 10 },
            h('path', { d: 'M 134.8 326 L 78.5 358.5' }),
            h('path', { d: 'M 120.8 219.8 L 58.0 202.9' }),
            h('path', { d: 'M 186.0 134.8 L 153.5 78.5' }),
          ),
        ),
      ),
      h('g', { fill: 'none', stroke: 'currentColor', strokeLinecap: 'butt' },
        h('path', { d: 'M 425.4 226.1 A 172 172 0 1 1 285.9 86.6', strokeWidth: 32, mask: 'url(#dsh-po-orbit-ticks)' }),
        h('path', { d: 'M 365.6 246.4 A 110 110 0 1 1 265.6 146.4', strokeWidth: 28 }),
      ),
      h('path', { d: 'M 433 79 L 368 198 L 314 144 Z', fill: 'currentColor' }));
    }

    /** 输入区左侧的 WorkBuddy 风格圆形图标按钮。 */
    function ComposerOptimizeAction({ sessionId, useInput }) {
      useEffect(() => { ensureStyles(); }, []);
      const draft = useInput(s => s.draft);
      return h('button', {
        type: 'button',
        className: 'dsh-po-iconBtn',
        title: '优化提示词',
        'aria-label': '优化提示词',
        'data-prompt-optimizer': 'composer',
        onClick: () => openSpecify(sessionId, draft || ''),
      }, h(OrbitIcon));
    }

    return {
      inject: ['slots'],
      apply(ctx) {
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
          { name: 'conversation.input.overlay', id: 'prompt-optimizer.panel', order: 100 },
          ResultOverlayPanel,
        ));
        try {
          console.info('[prompt-optimizer] 已挂载对话内提示词优化入口');
        } catch { /* 无控制台时静默 */ }
      },
    };
  },
});
