// Vercel 의 운영 환경변수를 Cloudflare Worker 비밀로 옮긴다 (2026-12-15 Vercel → Cloudflare 이전, docs/CLOUDFLARE.md).
// GitHub Actions(cloudflare.yml)에서만 돈다 — 값은 화면·로그에 내지 않고 이름만 적는다.
//
// 1) vercel env pull 로 운영 값을 받는다. Vercel 의 「Sensitive」 값은 비어서 오거나, 새 CLI(69.x)에서는 글자 「[SENSITIVE]」로 온다.
//    2026-12-19 이전 실행이 그 글자를 그대로 Worker 에 넣어 비즈라우터·텔레그램 등 10개가 망가졌다 — 둘 다 빈 값으로 본다.
// 2) 빈 값은 같은 이름의 실행 환경변수(= GitHub 시크릿·변수, cloudflare.yml 의 env)로 채운다.
// 3) wrangler secret bulk 로 Worker 에 넣는다. 그래도 빈 값은 이름만 알려 주고 넣지 않는다(있던 값을 지우지 않게).
//
// 4) --prefer-env 로 준 이름은 Vercel 값이 있어도 GitHub 쪽 값을 먼저 쓴다. vercel.yml 이 배포 때마다 GitHub 값으로 Vercel 을 덮으므로
//    GitHub 값이 기준이다(2026-12-19: Vercel 에서 받은 앱 토큰으로는 401 이 났다).
//
// node tools/cf-secrets.mjs --project mylovecoach --worker lovecoach [--set CF_CRONS=on] [--prefer-env COACH_APP_TOKEN,EXPO_PUBLIC_API_TOKEN]
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

const args = process.argv.slice(2);
const arg = (name) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? undefined : args[i + 1];
};
const project = arg('project');
const worker = arg('worker');
if (!project || !worker) throw new Error('사용법: node tools/cf-secrets.mjs --project <vercel 프로젝트> --worker <Worker 이름>');
for (const name of ['VERCEL_TOKEN', 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID']) {
  if (!process.env[name]) throw new Error(`${name} 가 없어요`);
}

const scope = process.env.VERCEL_SCOPE ? ['--scope', process.env.VERCEL_SCOPE] : [];
const work = mkdtempSync(path.join(tmpdir(), 'cf-secrets-'));
const envFile = path.join(work, '.env.production');
const jsonFile = path.join(work, 'secrets.json');
try {
  const vercel = (...a) => execFileSync('npx', ['--yes', 'vercel@latest', ...a, '--token', process.env.VERCEL_TOKEN, ...scope], { cwd: work, stdio: ['ignore', 'ignore', 'inherit'] });
  vercel('link', '--yes', '--project', project);
  vercel('env', 'pull', envFile, '--environment', 'production', '--yes');

  const values = {};
  for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (!m) continue;
    let value = m[2];
    if (value.startsWith('"') && value.endsWith('"')) value = JSON.parse(value);
    values[m[1]] = value;
  }
  // Vercel 이 스스로 넣는 값은 옮기지 않는다
  for (const name of Object.keys(values)) if (/^(VERCEL|TURBO|NX)_/.test(name)) delete values[name];

  // Sensitive 자리표시(「[SENSITIVE]」 등)는 값이 아니다 — 빈 값으로 바꿔, 아래에서 GitHub 값으로 채우거나 넣지 않는다
  const PLACEHOLDER = /^\[(SENSITIVE|REDACTED|HIDDEN)\]$/i;
  for (const [name, value] of Object.entries(values)) if (PLACEHOLDER.test(value.trim())) values[name] = '';

  const filled = [];
  for (const [name, value] of Object.entries(values)) {
    if (value === '' && process.env[name]) {
      values[name] = process.env[name];
      filled.push(name);
    }
  }
  const preferred = [];
  for (const name of (arg('prefer-env') ?? '').split(',').map((n) => n.trim()).filter(Boolean)) {
    if (process.env[name]) {
      values[name] = process.env[name];
      preferred.push(name);
    }
  }
  // 덧붙일 값 (--set NAME=value) — 공개해도 되는 스위치만 (예: CF_CRONS=on)
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] !== '--set') continue;
    const [name, ...rest] = args[i + 1].split('=');
    values[name] = rest.join('=');
  }

  const empty = Object.keys(values).filter((name) => values[name] === '' || PLACEHOLDER.test(values[name].trim()));
  for (const name of empty) delete values[name];
  writeFileSync(jsonFile, JSON.stringify(values), { mode: 0o600 });
  execFileSync('npx', ['wrangler', 'secret', 'bulk', jsonFile, '--name', worker], { stdio: ['ignore', 'ignore', 'inherit'] });

  console.log(`Worker ${worker} 에 비밀 ${Object.keys(values).length}개를 넣었어요: ${Object.keys(values).sort().join(', ')}`);
  if (filled.length) console.log(`Vercel 에서 비어 와 GitHub 시크릿으로 채운 것: ${filled.sort().join(', ')}`);
  if (preferred.length) console.log(`GitHub 시크릿 값을 먼저 쓴 것: ${preferred.sort().join(', ')}`);
  if (empty.length) console.log(`::warning::값이 없어 넣지 않은 것(직접 넣어야 함): ${empty.sort().join(', ')}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
