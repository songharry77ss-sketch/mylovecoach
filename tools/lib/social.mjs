// 인스타·쓰레드 자동 게시의 계산 부분 (네트워크 없음 — social.test.mjs 가 검사한다).
// 게시할 내용은 social-queue 가지의 marketing/social/queue.json 에 있고, tools/social-post.mjs 가 읽어 올린다.
// 자세한 흐름: docs/SOCIAL_AUTOPOST.md
import { inWindow } from './learn.mjs';

export const REPO = 'songharry77ss-sketch/mylovecoach';
/*
 * 언제 올리나 — GitHub 예약 실행은 이 저장소에서 「매시간」으로 걸어도 하루 3~4번만, 아무 때나 돈다
 * (2026-11-10: 11:10 · 18:55 · 02:54 · 08:26 KST). 그것만으로는 글이 4일까지 밀려서, 10분마다 도는 서비스 감시(uptime.yml)가
 * 게시 칸(POST_TIMES)마다 깨운다(2026-12-23). 어느 쪽이 부르든 규칙은 같다:
 *   · 오전 7시~자정(POST_HOURS)에 도는 실행에서만 올리고 — 새벽에 올라가지 않게,
 *   · 예정 시각(at)부터 올린다. 항목에 early(0~EARLY_MAX 시간)가 있으면 그만큼 일찍 (예: 21:00 · early 3 → 18시 이후).
 *     2026-12-30 까지는 9시간 전부터 열어 뒀다 — 하루 여덟 번 깨우면 저녁 글이 낮 칸으로 당겨져서(12-31 21:00 카운트다운 글이 12:30 에) 바꿨다,
 *   · 하루(한국 날짜)에 피드 글은 채널마다 FEED_PER_DAY 개까지 — 2026-12-30 「릴스 100편 자동으로」: 여덟 칸(POST_TIMES).
 *     토요일 자동 생산은 그중 둘(FEED_TIMES)만 채운다. 21:00 글은 늦어도 21:30 칸에 올라간다,
 *   · 한 번 실행에 피드 글은 채널마다 하나, 직전 피드 글과 MIN_GAP_HOURS 는 띄운다 — 두 글이 연달아 붙어 나가지 않게,
 *   · from·until(YYYY-MM-DD)이 있으면 그 날짜 안에서만 — 크리스마스·새해 글이 때를 지나 올라가지 않게,
 *   · 순서는 때가 끝나 가는 글(until 이 SEASON_SOON_DAYS 일 안) → 오늘 글 → 밀린 글. 밀린 글은 오늘 글이 없는 칸에만 들어간다
 *     — 밀린 글부터 올리면 한 번 빠질 때마다 그 뒤 글이 모두 밀렸다(2026-12),
 *   · 예정일에서 STALE_DAYS 넘게 지난 항목은 버린다.
 *   · after(다른 항목 id)가 있으면 그 항목이 먼저 올라간 뒤에만 — 릴스 스토리가 릴스보다 먼저 나가지 않게. 이어지는 시리즈의 다음 화에도 쓴다.
 * 스토리는 하루 개수·간격에 세지 않는다. 딸린 스토리(after)는 피드와 같은 실행에서 나간다.
 */
export const POST_HOURS = [7, 24];
/** 게시 칸 — uptime.yml 의 깨우기 목록과 같아야 한다 (social.test.mjs 가 견준다) */
export const POST_TIMES = ['08:00', '10:30', '12:30', '15:30', '18:00', '20:00', '21:30', '23:00'];
export const FEED_PER_DAY = 8;
/** 토요일 자동 생산(tools/social-make)이 채우는 칸 — 여덟 칸을 다 채우지 않게 따로 둔다 */
export const FEED_TIMES = ['12:30', '21:00'];
export const EARLY_HOURS = 0;
export const EARLY_MAX = 9;
export const MIN_GAP_HOURS = 1.25;
export const STALE_DAYS = 7;
export const SEASON_SOON_DAYS = 2;
const HOUR = 3600_000;
const DAY = 24 * HOUR;
const STORY_LEAD = 5 * 60_000;

export const CHANNELS = ['instagram', 'threads'];
export const KINDS = {
  instagram: ['carousel', 'image', 'reel', 'story'],
  threads: ['text', 'image', 'carousel'],
};

/** 「2026-11-04 21:00」(한국 시간) → Date */
export function kst(at) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(String(at ?? '').trim());
  if (!m) throw new Error(`시간 형식이 잘못됐어요: "${at}" (예: 2026-11-04 21:00)`);
  const [, y, mo, d, h, mi] = m.map(Number);
  return new Date(Date.UTC(y, mo - 1, d, h - 9, mi));
}

/**
 * GitHub 원본(raw) 주소 — 커밋에 고정돼 바뀌지 않는다. 그림은 image/jpeg 로, 영상은 application/octet-stream 으로 나간다(인스타가 받는다 — 11월부터 이렇게 올림).
 * jsDelivr 는 쓰지 않는다: 게시 가지가 커지면 막는다(2026-11-14~17 에 20MB 를 넘자 새 커밋의 mp4 를 404 로 줌). 하루 여덟 편이면 가지가 훨씬 커져서 그림도 원본에서(2026-12-30)
 */
export function mediaUrl(path, ref) {
  if (!/^[0-9a-f]{7,40}$/.test(String(ref))) throw new Error(`커밋 해시가 필요해요: "${ref}"`);
  const clean = String(path).replace(/^\/+/, '');
  if (clean.includes('..')) throw new Error(`잘못된 경로: ${path}`);
  return `https://raw.githubusercontent.com/${REPO}/${ref}/${clean.split('/').map(encodeURIComponent).join('/')}`;
}

/** 같은 글인지 볼 때 — 줄 끝 공백·연속 빈 줄 차이는 무시 */
export const normalizeText = (text) => String(text ?? '').replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

const LIMITS = {
  // 해시태그: 2025-12 부터 게시물당 5개까지 (인스타 발표)
  instagram: { caption: 2200, hashtags: 5, carousel: [2, 10] },
  threads: { caption: 500, links: 5, carousel: [2, 20] },
};

const DAY_FORM = /^\d{4}-\d{2}-\d{2}$/;

/** 끝나는 날(until)이 코앞인 시즌 글인지 */
const endsSoon = (entry, now) => entry.until !== undefined && kst(`${entry.until} 23:59`).getTime() - now.getTime() <= SEASON_SOON_DAYS * DAY;

/** 캡션 투표 보기 → 인스타 API 의 poll_attachment 값. 캡션이 곧 질문이 된다 */
export const pollAttachment = (options) => JSON.stringify(Object.fromEntries(options.map((o, i) => [`option_${'abcd'[i]}`, o.trim()])));

/** 캡션 투표 보기의 문제 (없으면 null). 한도는 공식 문서(Content publishing → Caption add-ons): 보기 2~4개, 하나에 25자, JSON 전체 200자 */
export function pollProblem(options) {
  if (!Array.isArray(options) || options.length < 2 || options.length > 4 || options.some((o) => typeof o !== 'string' || !o.trim() || [...o.trim()].length > 25)) return 'poll 은 25자 안의 보기 2~4개';
  return pollAttachment(options).length > 200 ? 'poll 보기를 모두 합친 값이 200자를 넘어요' : null;
}

/** 항목 하나를 검사해 문제 목록을 돌려준다 (비어 있으면 통과) */
export function problems(entry) {
  const out = [];
  const say = (m) => out.push(`${entry?.id ?? '(id 없음)'}: ${m}`);
  if (!entry || typeof entry !== 'object') return ['항목이 객체가 아니에요'];
  if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(String(entry.id ?? ''))) say('id 는 영어 소문자·숫자·- 로');
  if (!CHANNELS.includes(entry.channel)) say(`channel 은 ${CHANNELS.join('·')} 중 하나`);
  else if (!KINDS[entry.channel].includes(entry.kind)) say(`${entry.channel} 의 kind 는 ${KINDS[entry.channel].join('·')} 중 하나`);
  try {
    kst(entry.at);
  } catch (e) {
    say(e.message);
  }
  if (entry.after !== undefined && (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(String(entry.after)) || entry.after === entry.id)) say('after 는 먼저 올라가야 할 다른 항목의 id');
  if (entry.early !== undefined && !(typeof entry.early === 'number' && entry.early >= 0 && entry.early <= EARLY_MAX)) say(`early 는 0~${EARLY_MAX} (예정 시각 몇 시간 전부터 올릴지)`);
  for (const k of ['from', 'until']) if (entry[k] !== undefined && !DAY_FORM.test(String(entry[k]))) say(`${k} 는 YYYY-MM-DD`);
  const feedPost = entry.channel === 'instagram' && ['carousel', 'image', 'reel'].includes(entry.kind);
  if (entry.poll !== undefined) {
    const wrong = pollProblem(entry.poll);
    if (!feedPost) say('투표(poll)는 인스타 피드·릴스에만');
    else if (wrong) say(wrong);
    else if (!normalizeText(entry.caption)) say('투표에는 글(caption)이 있어야 해요 — 글이 질문이 돼요');
  }
  if (entry.collaborators !== undefined) {
    const c = entry.collaborators;
    if (!feedPost) say('공동 게시(collaborators)는 인스타 피드·릴스에만');
    else if (!Array.isArray(c) || !c.length || c.length > 3 || c.some((u) => !/^[a-z0-9._]{1,30}$/i.test(String(u)))) say('collaborators 는 인스타 아이디 1~3개');
  }
  if (entry.ai !== undefined && typeof entry.ai !== 'boolean') say('ai(AI 로 만든 장면 표시)는 true/false');
  const media = Array.isArray(entry.media) ? entry.media : [];
  const text = normalizeText(entry.caption);
  const limit = LIMITS[entry.channel];
  if (!limit) return out;
  if ([...text].length > limit.caption) say(`글이 너무 길어요 (${[...text].length}/${limit.caption}자)`);
  if (limit.hashtags && (text.match(/#[^\s#]+/g) ?? []).length > limit.hashtags) say(`해시태그는 ${limit.hashtags}개까지`);
  if (limit.links && (text.match(/https?:\/\//g) ?? []).length > limit.links) say(`링크는 ${limit.links}개까지`);
  if (entry.kind === 'carousel') {
    const [min, max] = limit.carousel;
    if (media.length < min || media.length > max) say(`캐러셀은 ${min}~${max}장 (지금 ${media.length}장)`);
  }
  if (entry.kind === 'image' && media.length !== 1) say('사진 글은 그림 1장');
  if (entry.kind === 'reel' && (media.length !== 1 || !/\.mp4$/i.test(media[0] ?? ''))) say('릴스는 mp4 1개');
  // 스토리: 그림(jpg) 또는 영상(mp4) 1개. 글(caption)은 API 가 쓰지 않는다. 링크·투표 스티커는 API 로 못 붙인다
  if (entry.kind === 'story' && (media.length !== 1 || !/\.(jpe?g|mp4)$/i.test(media[0] ?? ''))) say('스토리는 jpg 또는 mp4 1개');
  if (entry.kind === 'text' && media.length) say('글만 올리는 항목에는 그림을 넣지 않아요');
  if (entry.kind === 'text' && !text) say('글이 비었어요');
  // 인스타 API 는 그림을 JPEG 로만 받는다
  if (entry.channel === 'instagram' && ['carousel', 'image'].includes(entry.kind) && media.some((m) => !/\.jpe?g$/i.test(m))) say('인스타 그림은 .jpg 만');
  if (!['reel', 'story'].includes(entry.kind) && media.some((m) => /\.mp4$/i.test(m)) && entry.channel === 'instagram') say('영상은 reel 이나 story 로');
  if (entry.cover !== undefined && (entry.kind !== 'reel' || !/\.jpe?g$/i.test(String(entry.cover)))) say('cover(표지)는 릴스에만, .jpg 로');
  if (entry.audio !== undefined) audioProblems(entry, say);
  return out;
}

/**
 * 릴스 음원 항목 검사. 모양: { id?, search?: "곡" | ["곡", …], trending?: true, audioVolume?, videoVolume?, minSeconds?, required? }
 * 고르는 순서: id → search 를 차례로 → trending(지금 인기 음원). required 가 아니면 못 찾았을 때 음원 없이 올린다.
 */
function audioProblems(entry, say) {
  const a = entry.audio;
  if (entry.channel !== 'instagram' || entry.kind !== 'reel') return say('음원(audio)은 인스타 릴스에만');
  if (!a || typeof a !== 'object' || Array.isArray(a)) return say('audio 는 { id · search · trending } 객체');
  const searches = a.search === undefined ? [] : [].concat(a.search);
  if (a.id === undefined && !searches.length && a.trending !== true) say('audio 에 id · search · trending 중 하나는 있어야 해요');
  if (a.id !== undefined && !/^\d{5,25}$/.test(String(a.id))) say('audio.id 는 숫자 (「인스타 음원 찾기」 실행에서 나온 값)');
  if (searches.length > 5 || searches.some((q) => typeof q !== 'string' || !q.trim() || q.length > 100)) say('audio.search 는 글자(100자 안) 1~5개');
  if (a.trending !== undefined && typeof a.trending !== 'boolean') say('audio.trending 은 true/false');
  for (const k of ['audioVolume', 'videoVolume']) if (a[k] !== undefined && !(Number.isInteger(a[k]) && a[k] >= 1 && a[k] <= 100)) say(`audio.${k} 는 1~100 정수`);
  if (a.minSeconds !== undefined && !(Number.isFinite(a.minSeconds) && a.minSeconds > 0 && a.minSeconds <= 90)) say('audio.minSeconds 는 1~90 (초)');
  if (a.required !== undefined && typeof a.required !== 'boolean') say('audio.required 는 true/false');
}

/** 인스타 토큰 종류 — 'instagram'(인스타 로그인, 토큰이 IG 로 시작) | 'facebook'(페이스북 로그인). override(IG_API)가 있으면 그것 */
export function igApiFor(token, override) {
  if (override === 'instagram' || override === 'facebook') return override;
  if (override) throw new Error(`IG_API 는 instagram 또는 facebook 이어야 해요: "${override}"`);
  return /^IG/.test(String(token ?? '')) ? 'instagram' : 'facebook';
}

const squash = (s) => String(s ?? '').toLowerCase().replace(/[\s()[\]·.,'"!?~_-]+/g, '');

/**
 * 음원 고르기 — 찾기 결과에서 쓸 한 곡 (없으면 null).
 * query 가 있으면 제목·가수에 검색어 낱말이 모두 들어간 첫 곡, 없으면(인기 음원) 첫 곡.
 * avoid: 빼고 고를 음원 id (최근에 쓴 곡), minSeconds: 이보다 짧은 곡은 뺀다 (영상 길이).
 */
export function pickAudio(list, { query, avoid = new Set(), minSeconds } = {}) {
  const words = String(query ?? '').split(/\s+/).map(squash).filter(Boolean);
  return (
    (list ?? []).find((a) => {
      if (!a?.id || avoid.has(String(a.id))) return false;
      if (minSeconds && a.durationMs && a.durationMs < minSeconds * 1000) return false;
      const hay = squash(`${a.title} ${a.artist}`);
      return words.every((w) => hay.includes(w));
    }) ?? null
  );
}

/** 최근 n개 게시물에 쓴 음원 id — 인기 음원에서 고를 때 같은 곡이 이어지지 않게 */
export const recentAudioIds = (posted, n = 5) =>
  new Set(
    (posted?.posts ?? [])
      .filter((p) => p?.audio?.id)
      .slice(-n)
      .map((p) => String(p.audio.id)),
  );

/** 큐 전체 검사 — id 중복까지 */
export function queueProblems(queue) {
  const entries = Array.isArray(queue?.entries) ? queue.entries : null;
  if (!entries) return ['queue.json 에 entries 배열이 없어요'];
  const out = entries.flatMap(problems);
  const seen = new Set();
  for (const e of entries) {
    if (seen.has(e.id)) out.push(`${e.id}: id 가 겹쳐요`);
    seen.add(e.id);
  }
  for (const e of entries) if (e.after !== undefined && !seen.has(e.after)) out.push(`${e.id}: after 의 ${e.after} 가 큐에 없어요`);
  return out;
}

/** 한국 날짜 「2026-11-10」 */
export const kstDay = (date) => new Date(date.getTime() + 9 * HOUR).toISOString().slice(0, 10);
/** 한국 시각 「2026-11-10 21:01」 (큐의 at 모양) */
const kstMinute = (date) => new Date(date.getTime() + 9 * HOUR).toISOString().slice(0, 16).replace('T', ' ');
const kstHour = (date) => new Date(date.getTime() + 9 * HOUR).getUTCHours();

/**
 * 지금 올릴 항목 — 맨 위 「언제 올리나」 규칙대로. 허락(approved: true)받고 아직 안 올린 것만.
 * posted: posted.json 내용({ posts: [{ id, channel, at }] }). 오늘 몇 개 올렸는지도 여기서 센다.
 *         id 집합(Set)만 주면 하루 개수는 세지 않는다.
 */
export function dueEntries(queue, now, posted = { posts: [] }) {
  const records = posted instanceof Set ? [...posted].map((id) => ({ id })) : (posted?.posts ?? []);
  const done = new Set(records.map((p) => p.id));
  const hour = kstHour(now);
  if (hour < POST_HOURS[0] || hour >= POST_HOURS[1]) return [];

  const entries = queue.entries ?? [];
  const byId = new Map(entries.map((e) => [e.id, e]));
  const today = kstDay(now);
  const used = {};
  const lastFeed = {};
  for (const p of records) {
    if (!p.at) continue;
    const e = byId.get(p.id);
    if ((e?.kind ?? p.kind) === 'story') continue;
    const ch = p.channel ?? e?.channel;
    lastFeed[ch] = Math.max(lastFeed[ch] ?? 0, new Date(p.at).getTime());
    if (kstDay(new Date(p.at)) === today) used[ch] = (used[ch] ?? 0) + 1;
  }

  const t = now.getTime();
  // 딸린 스토리(at 이 피드 1분 뒤)는 피드의 early 를 따르고 몇 분 먼저 연다 — 정각에 깨어난 실행에서 피드만 나가고 스토리가 다음 칸까지 밀리지 않게
  const opensAt = (e) => {
    const feed = e.kind === 'story' ? byId.get(e.after) : undefined;
    return kst(e.at).getTime() - (e.early ?? feed?.early ?? EARLY_HOURS) * HOUR - (feed ? STORY_LEAD : 0);
  };
  const isToday = (e) => kstDay(kst(e.at)) === today;
  const turn = (e) => (endsSoon(e, now) ? 0 : isToday(e) ? 1 : 2); // 2 = 밀린 글
  const waiting = entries.filter((x) => x.approved === true && !done.has(x.id) && inWindow(x, today));
  // 오늘 더 늦게 나갈 글(early 로 저녁에만 나가는 것) — 낮에 도는 실행이 밀린 글로 그 칸을 먼저 쓰지 않게 자리를 남겨 둔다
  const tonight = waiting.filter((x) => x.kind !== 'story' && isToday(x) && t < opensAt(x));
  const out = [];
  const fedThisRun = new Set();
  for (const e of waiting
    .filter((x) => t >= opensAt(x) && t - kst(x.at).getTime() <= STALE_DAYS * DAY)
    .sort((a, b) => turn(a) - turn(b) || kst(a.at) - kst(b.at))) {
    // 먼저 올라가야 할 항목이 이미 올라갔거나, 이번 실행에서 앞서 올라갈 때만 (게시 단계에서 실패하면 다시 거른다)
    if (e.after && !done.has(e.after) && !out.some((x) => x.id === e.after)) continue;
    if (e.kind !== 'story') {
      const kept = turn(e) === 2 ? tonight.filter((x) => x.channel === e.channel) : [];
      if ((used[e.channel] ?? 0) + kept.length >= FEED_PER_DAY) continue;
      if (kept.some((x) => kst(x.at).getTime() - t < MIN_GAP_HOURS * HOUR)) continue;
      if (fedThisRun.has(e.channel) || t - (lastFeed[e.channel] ?? 0) < MIN_GAP_HOURS * HOUR) continue;
      used[e.channel] = (used[e.channel] ?? 0) + 1;
      fedThisRun.add(e.channel);
    }
    out.push(e);
  }
  return out;
}

/** 다음 한국 날짜 */
export const nextKstDay = (day) => kstDay(new Date(kst(`${day} 12:00`).getTime() + DAY));

/** 그 시각의 글이 나가는 칸 — 21:00 글은 21:30 칸 */
const slotOf = (at) => POST_TIMES.find((x) => x >= at.slice(-5)) ?? POST_TIMES.at(-1);

/**
 * 밀린 일정 다시 잡기 — 예정 시각이 지났는데 안 올라간 피드만, 예정 순서대로 지금 뒤의 빈 칸(날마다 POST_TIMES)으로 옮긴다. 딸린 스토리(after)도 같이.
 * 앞날 항목은 건드리지 않는다 — 예전엔 하루 하나씩 다시 깔아서, 하루 둘로 짠 일정에서 「허락」을 누르면 크리스마스·새해 글까지 며칠씩 뒤로 밀렸다.
 * 바뀐 항목 [{ id, from, to }] 를 돌려준다 (entries 를 직접 고친다)
 */
export function reschedule(queue, now, posted = { posts: [] }) {
  const done = new Set((posted?.posts ?? []).map((p) => p.id));
  const entries = queue.entries ?? [];
  const changed = [];
  for (const channel of CHANNELS) {
    const feed = entries.filter((e) => e.channel === channel && e.kind !== 'story').sort((a, b) => kst(a.at) - kst(b.at));
    const late = feed.filter((e) => !done.has(e.id) && kst(e.at) <= now);
    const taken = feed.filter((e) => !late.includes(e)).map((e) => String(e.at));
    let day = kstDay(now);
    for (const e of late) {
      let time;
      for (;;) {
        const busy = taken.filter((at) => at.startsWith(day)).map(slotOf);
        time = busy.length < FEED_PER_DAY ? POST_TIMES.find((x) => !busy.includes(x) && kst(`${day} ${x}`) > now) : undefined;
        if (time) break;
        day = nextKstDay(day);
      }
      if (!inWindow(e, day)) continue; // 때가 지난 시즌 글은 옮겨도 올라가지 않는다
      const to = `${day} ${time}`;
      taken.push(to);
      changed.push({ id: e.id, from: e.at, to });
      e.at = to;
      for (const s of entries) if (s.after === e.id && s.kind === 'story' && !done.has(s.id)) s.at = kstMinute(new Date(kst(to).getTime() + 60_000));
    }
  }
  return changed;
}

/** 계정 확인 — 다른 계정 토큰으로 잘못 올리는 일을 막는다 */
export function assertAccount(channel, username, expected) {
  if (!expected) return;
  if (String(username ?? '').toLowerCase() !== String(expected).toLowerCase()) {
    throw new Error(`${channel} 토큰이 ${username || '(알 수 없음)'} 계정 것이에요. ${expected} 계정 토큰이어야 해요`);
  }
}
