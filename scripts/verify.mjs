/**
 * 交付包自检：不依赖网络或真实 dsh 运行时。
 * 用法：node scripts/verify.mjs [--profile desktop]
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
let ok = 0;
function check(label, fn) {
  fn();
  ok += 1;
  console.log(`  ✓ ${label}`);
}

console.log('[prompt-optimizer] delivery verify');

check('Node 版本 >= 22', () => {
  const major = Number(process.versions.node.split('.')[0]);
  assert.ok(major >= 22, `Node ${process.versions.node} 过低，需 >= 22`);
});

const required = [
  'index.js', 'client.js', 'lib/optimizer.js', 'cordis.patch.yml', 'package.json',
  'icon.svg', 'config/optimizer.defaults.json', 'tools/smoke.mjs',
  'scripts/install.ps1', 'scripts/install.sh', 'scripts/uninstall.ps1', 'scripts/uninstall.sh',
  'ENV-CHECKLIST.md', 'REPLACE-GUIDE.md', 'INSTALL.md', 'README.md',
];
for (const file of required) {
  check(`文件存在: ${file}`, () => assert.ok(existsSync(join(ROOT, file)), `缺少 ${file}`));
}

for (const file of ['index.js', 'client.js', 'lib/optimizer.js', 'tools/smoke.mjs']) {
  check(`语法检查: ${file}`, () => {
    execFileSync(process.execPath, ['--check', join(ROOT, file)], { stdio: 'pipe' });
  });
}

const pkg = JSON.parse(read('package.json'));
const defaults = JSON.parse(read('config/optimizer.defaults.json'));
const patch = read('cordis.patch.yml');
const host = read('lib/optimizer.js');
const client = read('client.js');

check('依赖清单无外部运行时依赖', () => {
  assert.ok(pkg.dependencies && Object.keys(pkg.dependencies).length === 0);
});

check('package.json 与 cordis.patch.yml 的插件名一致', () => {
  assert.match(patch, new RegExp(`^\\s*-\\s+id:\\s*${pkg.name}\\s*$`, 'm'));
  assert.match(patch, new RegExp(`^\\s+name:\\s*${pkg.name}\\s*$`, 'm'));
});

check('cordis.patch.yml 覆盖全部默认配置键', () => {
  for (const key of Object.keys(defaults)) {
    if (key.startsWith('_')) continue;
    assert.match(patch, new RegExp(`^\\s*${key}:`, 'm'), `cordis.patch.yml 缺少配置键 ${key}`);
  }
});

check('Host 路由与 Client API 一致', () => {
  const hostRoute = /ROUTE_PATH\s*=\s*['"]([^'"]+)['"]/.exec(host)?.[1];
  const clientRoute = /const\s+API\s*=\s*['"]([^'"]+)['"]/.exec(client)?.[1];
  assert.ok(hostRoute && clientRoute, '未找到路由常量');
  assert.equal(hostRoute, clientRoute);
});

check('Client 注册 4 个对话内入口', () => {
  for (const slot of [
    'conversation.chat.selection-actions',
    'conversation.chat.user-actions',
    'conversation.input.left',
    'conversation.input.overlay',
  ]) {
    assert.ok(client.includes(slot), `缺少 slot ${slot}`);
  }
});

check('内置提示词改写标准保留核心约束并要求实质性改进', () => {
  for (const phrase of [
    'Prompt Engineering Expert',
    'substantive improvement',
    'instead of returning it unchanged',
    'exact same language',
    'Output only the enhanced prompt',
    '800 characters',
  ]) {
    assert.ok(host.includes(phrase), `缺少改写标准: ${phrase}`);
  }
});

check('默认推理强度不降级、路由跟随会话', () => {
  assert.match(host, /reasoningEffort:\s*'auto'/);
  assert.match(host, /routePriority:\s*'session'/);
});

check('逻辑自检 tools/smoke.mjs 通过', () => {
  execFileSync(process.execPath, [join(ROOT, 'tools/smoke.mjs')], { stdio: 'pipe' });
});

const profileArg = process.argv.indexOf('--profile');
if (profileArg >= 0 && process.argv[profileArg + 1]) {
  const profile = process.argv[profileArg + 1];
  const profileDir = join(homedir(), '.dsh', 'profiles', profile);
  const profilePkgPath = join(profileDir, 'package.json');
  check(`目标 profile 存在: ${profile}`, () => assert.ok(existsSync(profilePkgPath), profilePkgPath));
  const profilePkg = JSON.parse(readFileSync(profilePkgPath, 'utf8'));
  check(`profile 已安装 ${pkg.name}`, () => {
    assert.ok(profilePkg.dependencies?.[pkg.name], `dependencies 中无 ${pkg.name}`);
  });
  check(`profile bundle 已包含 ${pkg.name}`, () => {
    const bundles = profilePkg.dsh?.profile?.bundles || [];
    assert.ok(bundles.includes(pkg.name), `dsh.profile.bundles 中无 ${pkg.name}`);
  });
}

console.log(`\n全部通过：${ok} 项。`);
