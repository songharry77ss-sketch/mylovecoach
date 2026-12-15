/**
 * vercel.json 의 rewrites·headers 를 Cloudflare Worker 에서 그대로 쓰기 위한 변환 (2026-12-15 Vercel → Cloudflare 이전).
 *
 * 주소 규칙의 원본은 계속 vercel.json 하나다 — 규칙을 고치면 Vercel·Cloudflare 둘 다 같이 바뀐다.
 * vercel.json 이 쓰는 모양만 지원한다: `:이름`, `:이름(정규식)`, `(정규식)`, has(type: header).
 * 처리 순서도 Vercel 과 같다: 파일(정적 파일·api 함수)이 먼저, 없을 때만 rewrites 를 위에서부터 하나 고른다(이어 붙이지 않음).
 */

export type VercelRewrite = {
  source: string;
  destination: string;
  has?: { type: string; key: string; value?: string }[];
};

export type VercelHeaderRule = { source: string; headers: { key: string; value: string }[] };

type Compiled = { pattern: RegExp; names: string[] };

/** Vercel 주소 모양(path-to-regexp) → 정규식. vercel.json 에 없는 모양을 만나면 바로 오류를 낸다 */
export function compileSource(source: string): Compiled {
  const names: string[] = [];
  let out = '';
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === ':') {
      const m = /^:([A-Za-z_][A-Za-z0-9_]*)/.exec(source.slice(i));
      if (!m) throw new Error(`주소 규칙을 읽을 수 없어요: ${source}`);
      names.push(m[1]);
      i += m[0].length;
      if (source[i] === '(') {
        const [group, end] = readGroup(source, i);
        out += `(${group})`;
        i = end;
      } else {
        out += '([^/]+)';
      }
    } else if (ch === '(') {
      const [group, end] = readGroup(source, i);
      names.push(`$${names.length + 1}`);
      out += `(${group})`;
      i = end;
    } else {
      out += /[.+*?^${}|[\]\\]/.test(ch) ? `\\${ch}` : ch;
      i += 1;
    }
  }
  return { pattern: new RegExp(`^${out}$`), names };
}

/** source[start] 의 '(' 와 짝인 ')' 까지 안쪽 글과 그 다음 위치 */
function readGroup(source: string, start: number): [string, number] {
  let depth = 0;
  for (let j = start; j < source.length; j += 1) {
    if (source[j] === '\\') {
      j += 1;
      continue;
    }
    if (source[j] === '(') depth += 1;
    if (source[j] === ')') {
      depth -= 1;
      if (depth === 0) return [source.slice(start + 1, j), j + 1];
    }
  }
  throw new Error(`괄호 짝이 맞지 않아요: ${source}`);
}

export type RewriteTarget = { path: string; query: URLSearchParams };

export type RouteTable = {
  rewrite(pathname: string, headers: Headers): RewriteTarget | null;
  headersFor(pathname: string): { key: string; value: string }[];
};

export function buildRoutes(config: { rewrites?: VercelRewrite[]; headers?: VercelHeaderRule[] }): RouteTable {
  const rewrites = (config.rewrites ?? []).map((rule) => {
    for (const cond of rule.has ?? []) {
      if (cond.type !== 'header') throw new Error(`지원하지 않는 has 조건이에요: ${cond.type}`);
    }
    return {
      rule,
      ...compileSource(rule.source),
      has: (rule.has ?? []).map((cond) => ({ key: cond.key, value: cond.value === undefined ? null : new RegExp(`^(?:${cond.value})$`) })),
    };
  });
  const headerRules = (config.headers ?? []).map((rule) => ({ rule, ...compileSource(rule.source) }));

  return {
    rewrite(pathname, headers) {
      for (const r of rewrites) {
        const m = r.pattern.exec(pathname);
        if (!m) continue;
        const ok = r.has.every((cond) => {
          const value = headers.get(cond.key);
          return value !== null && (cond.value === null || cond.value.test(value));
        });
        if (!ok) continue;
        // 긴 이름부터 바꿔야 :c 가 :code 의 앞부분을 먹지 않는다
        const pairs = r.names
          .map((name, idx) => [name, m[idx + 1] ?? ''] as const)
          .filter(([name]) => !name.startsWith('$'))
          .sort((a, b) => b[0].length - a[0].length);
        const fill = (template: string, decode: boolean) =>
          pairs.reduce((acc, [name, value]) => acc.split(`:${name}`).join(decode ? safeDecode(value) : value), template);
        const dest = r.rule.destination;
        const q = dest.indexOf('?');
        // 주소 부분에는 받은 모양 그대로, 질의 부분에는 푼 값으로 (Vercel 도 질의 값은 풀어서 넘긴다)
        const query = new URLSearchParams();
        for (const [key, value] of new URLSearchParams(q === -1 ? '' : dest.slice(q + 1))) query.append(key, fill(value, true));
        return { path: fill(q === -1 ? dest : dest.slice(0, q), false), query };
      }
      return null;
    },
    headersFor(pathname) {
      return headerRules.filter((r) => r.pattern.test(pathname)).flatMap((r) => r.rule.headers);
    },
  };
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
