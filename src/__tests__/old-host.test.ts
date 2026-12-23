/**
 * 막힌 옛 주소(2026-12-19 이전 전의 Vercel 주소)가 코드에 다시 들어오면 실패한다. 지금 주소는 https://lovecoach.craving.win
 * 서버를 옮긴 뒤에도 공유 링크·검색 태그·사이트맵·도구 기본값에 옛 주소가 남아 있어서, 12-20 옛 주소가 402 로 막히자
 * 앱에서 보낸 링크와 새 사이트의 canonical·미리보기 그림이 모두 죽은 주소를 가리켰다 (12-23 에 모두 바꿈)
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
/** 정규식 안에 적힌 모양(점 앞의 역슬래시)까지 잡는다 */
const OLD_HOST = /mylovecoach\\*\.vercel\\*\.app/i;

/** 옛 주소가 있어도 되는 파일과 그 까닭 */
const ALLOWED = [
  'api/_kkti-share.ts', // 이미 퍼진 옛 공유 링크가 다시 열릴 때 받아들이는 주소 목록
  'src/__tests__/kkti-share-api.test.ts', // 위 목록을 확인하는 시험
  'src/lib/config.ts', // 1.6.3 까지의 앱이 부르던 주소라는 설명
  'tools/uptime-check.py', // 옛 주소가 아직 막혀 있는지 보는 감시 (OLD_BASE)
  'tools/asc-version.mjs', // 스토어 등록 정보의 옛 주소를 새 주소로 바꾸는 도구의 설명
  'tools/play-swap-host.mjs', // 위와 같음 (플레이)
];

function textFiles(dir: string): string[] {
  return readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) return textFiles(rel);
    return /\.(tsx?|[cm]?js|json|html|txt|md|py|sh|css|ya?ml)$/.test(e.name) ? [rel] : [];
  });
}

it('옛 주소는 까닭이 적힌 파일에만 있다', () => {
  const files = ['src', 'api', 'site', 'tools'].flatMap(textFiles);
  expect(files.length).toBeGreaterThan(400);
  const hits = files
    .filter((f) => !ALLOWED.includes(f))
    .flatMap((f) => readFileSync(path.join(ROOT, f), 'utf8').split('\n').flatMap((line, i) => (OLD_HOST.test(line) ? [`${f}:${i + 1}`] : [])));
  expect(hits).toEqual([]);
});
