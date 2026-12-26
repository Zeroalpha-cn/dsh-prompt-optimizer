/**
 * dsh-prompt-optimizer — Host 半边。
 *
 * 只做一件事：注册 /api/prompt-optimizer/optimize，读取当前会话上下文与模型路由，
 * 调用宿主的 ctx.llm 按严格提示词优化标准生成结果，并把结果作为纯文本返回给客户端。
 *
 * 不写盘、不改会话日志、不注入 system prompt、不干扰任何主流程。
 */

import { ROUTE_PATH, createOptimizeHandler, makeLogger, normalizeConfig } from './lib/optimizer.js';

export const name = 'dsh-prompt-optimizer';
export const inject = ['connection', 'llm', 'sessions'];

export function apply(ctx, config = {}) {
  const resolved = normalizeConfig(config);
  const log = makeLogger(resolved, ctx);
  ctx.effect(
    () => ctx.connection.fetch.register({
      path: ROUTE_PATH,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: createOptimizeHandler(ctx, resolved, log),
    }),
    'dsh-prompt-optimizer: optimize route',
  );
  log('info', 'route registered', { path: ROUTE_PATH, enabled: resolved.enabled });
}

export {
  ROUTE_PATH,
  SYSTEM_PROMPT,
  OptimizerError,
  normalizeConfig,
  cleanOutput,
  buildUserInput,
  collectContextFromEvents,
  collectContextFromMessages,
  normalizeClientContext,
  resolveRoute,
  resolveReasoningControls,
  optimizePrompt,
} from './lib/optimizer.js';
