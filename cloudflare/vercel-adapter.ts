/**
 * Vercel 서버리스 함수(api/*.ts 의 handler(req, res))를 고치지 않고 Cloudflare Workers 에서 돌리는 얇은 어댑터
 * (2026-12-15 Vercel → Cloudflare 이전).
 *
 * api/ 가 실제로 쓰는 것만 흉내 낸다 (2026-12-15 조사):
 *  - req: method · headers(소문자 키) · query(같은 이름이 여럿이면 배열) · body(Vercel 처럼 JSON·폼·글은 풀어서, 나머지는 Buffer)
 *         · on/off('aborted'|'error'|'close') — 손님이 끊으면 'aborted'·'close'
 *  - res: status · setHeader · getHeader · json · send · end · writableEnded · on/off('close'|'finish')
 * 스트리밍(res.write)은 api/ 가 쓰지 않아 넣지 않았다 — 응답은 handler 가 끝난 뒤 한 번에 나간다.
 */

type Listener = (...args: unknown[]) => void;

class Emitter {
  private listeners = new Map<string, Set<Listener>>();
  on(event: string, fn: Listener) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(fn);
    return this;
  }
  off(event: string, fn: Listener) {
    this.listeners.get(event)?.delete(fn);
    return this;
  }
  once(event: string, fn: Listener) {
    const wrap: Listener = (...args) => {
      this.off(event, wrap);
      fn(...args);
    };
    return this.on(event, wrap);
  }
  removeListener(event: string, fn: Listener) {
    return this.off(event, fn);
  }
  emit(event: string, ...args: unknown[]) {
    for (const fn of [...(this.listeners.get(event) ?? [])]) {
      try {
        fn(...args);
      } catch (e) {
        console.error('[adapter] listener', event, e instanceof Error ? e.message : e);
      }
    }
  }
}

export type Query = Record<string, string | string[]>;

/** URLSearchParams → Vercel 의 req.query 모양 (같은 이름이 여럿이면 배열) */
export function queryOf(params: URLSearchParams): Query {
  const out: Query = {};
  for (const [key, value] of params) {
    const prev = out[key];
    out[key] = prev === undefined ? value : Array.isArray(prev) ? [...prev, value] : [prev, value];
  }
  return out;
}

/** Vercel 처럼 본문을 푼다: JSON·폼은 객체, text/* 는 글, 그 밖은 Buffer. 비어 있으면 undefined */
export async function bodyOf(request: Request): Promise<unknown> {
  if (request.method === 'GET' || request.method === 'HEAD') return undefined;
  const raw = new Uint8Array(await request.arrayBuffer());
  if (raw.length === 0) return undefined;
  const type = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  const text = () => new TextDecoder().decode(raw);
  if (type === 'application/json' || type.endsWith('+json')) {
    try {
      return JSON.parse(text());
    } catch {
      // Vercel 은 잘못된 JSON 이면 req.body 를 읽을 때 400 을 낸다 — 여기서는 비워 두고 handler 의 검사에 맡긴다
      return undefined;
    }
  }
  if (type === 'application/x-www-form-urlencoded') return Object.fromEntries(new URLSearchParams(text()));
  if (type.startsWith('text/')) return text();
  return Buffer.from(raw);
}

export type VercelLikeHandler = (req: never, res: never) => unknown;

/**
 * handler 를 한 번 돌리고 그 결과를 Response 로. query 는 주소 규칙(routes.ts)이 붙인 값과 원래 주소의 값을 합친 것.
 */
export async function runVercelHandler(handler: VercelLikeHandler, request: Request, query: Query): Promise<Response> {
  const url = new URL(request.url);
  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });

  const req = Object.assign(new Emitter(), {
    method: request.method,
    url: url.pathname + url.search,
    headers,
    query,
    body: await bodyOf(request),
  });

  let status = 200;
  const outHeaders = new Headers();
  let outBody: BodyInit | null = null;
  let ended = false;
  const res = Object.assign(new Emitter(), {
    get statusCode() {
      return status;
    },
    set statusCode(value: number) {
      status = value;
    },
    get writableEnded() {
      return ended;
    },
    get headersSent() {
      return ended;
    },
    status(code: number) {
      status = code;
      return res;
    },
    setHeader(name: string, value: string | number | readonly string[]) {
      outHeaders.delete(name);
      for (const v of Array.isArray(value) ? value : [value]) outHeaders.append(name, String(v));
      return res;
    },
    getHeader(name: string) {
      return outHeaders.get(name) ?? undefined;
    },
    removeHeader(name: string) {
      outHeaders.delete(name);
    },
    end(data?: unknown) {
      if (ended) return res;
      if (data !== undefined && data !== null) outBody = toBody(data);
      ended = true;
      res.emit('finish');
      return res;
    },
    json(value: unknown) {
      if (!outHeaders.has('content-type')) outHeaders.set('content-type', 'application/json; charset=utf-8');
      return res.end(JSON.stringify(value));
    },
    send(value: unknown) {
      if (value === undefined || value === null) return res.end();
      if (typeof value === 'string') {
        if (!outHeaders.has('content-type')) outHeaders.set('content-type', 'text/html; charset=utf-8');
        return res.end(value);
      }
      if (value instanceof Uint8Array || value instanceof ArrayBuffer) {
        if (!outHeaders.has('content-type')) outHeaders.set('content-type', 'application/octet-stream');
        return res.end(value);
      }
      return res.json(value);
    },
    redirect(statusOrUrl: number | string, maybeUrl?: string) {
      const [code, location] = typeof statusOrUrl === 'number' ? [statusOrUrl, maybeUrl ?? '/'] : [307, statusOrUrl];
      status = code;
      outHeaders.set('location', location);
      return res.end();
    },
  });

  // 손님이 끊으면 Node 처럼 req 'aborted' 와 res 'close' (api/coach.ts 가 AI 호출을 멈추는 데 쓴다)
  const onAbort = () => {
    req.emit('aborted');
    if (!ended) res.emit('close');
  };
  request.signal?.addEventListener?.('abort', onAbort);

  try {
    await (handler as (req: unknown, res: unknown) => unknown)(req, res);
  } catch (e) {
    console.error('[adapter] handler threw', e instanceof Error ? e.stack ?? e.message : e);
    if (!ended) {
      status = 500;
      outHeaders.set('content-type', 'application/json; charset=utf-8');
      outBody = JSON.stringify({ error: '서버 오류가 났어요. 잠시 후 다시 시도해주세요.' });
      ended = true;
    }
  } finally {
    request.signal?.removeEventListener?.('abort', onAbort);
  }
  res.emit('close');

  const bodyless = request.method === 'HEAD' || status === 204 || status === 304;
  return new Response(bodyless ? null : outBody, { status, headers: outHeaders });
}

function toBody(data: unknown): BodyInit {
  if (typeof data === 'string') return data;
  if (data instanceof Uint8Array) return data as unknown as BodyInit;
  if (data instanceof ArrayBuffer) return data;
  return String(data);
}
