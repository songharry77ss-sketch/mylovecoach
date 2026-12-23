import { ageBand, detailLines, fmtDuration, genderLabel, inline, median, revenueTotalLine, sessionStats, sourceLabel, tally, type DeviceRow, type SaleLite } from '../../api/_report-detail';

const dev = (over: Partial<DeviceRow>): DeviceRow => ({ device_id: 'd', platform: 'ios', app_version: '1.7.0', first_seen_at: '2026-11-19T00:00:00Z', source: 'ios', source_detail: { channel: 'ios' }, gender: null, age: null, user_id: null, ...over });

describe('리포트 상세 — 이름 붙이기', () => {
  it('들어온 경로', () => {
    expect(sourceLabel(dev({ source_detail: { channel: 'android', source: 'google-ads' } }))).toBe('구글 광고');
    expect(sourceLabel(dev({ source_detail: { channel: 'ios', source: 'apple-ads' } }))).toBe('애플 검색 광고');
    expect(sourceLabel(dev({ source_detail: { channel: 'android', source: 'go-insta' } }))).toBe('홍보 링크 insta');
    expect(sourceLabel(dev({ platform: 'web', source_detail: { channel: 'web', referrer: 'm.search.naver.com' } }))).toBe('m.search.naver.com 에서');
    expect(sourceLabel(dev({}))).toBe('앱스토어 (광고 아님)');
    expect(sourceLabel(dev({ platform: 'android', source_detail: null }))).toBe('Play 스토어 (광고 아님)');
  });

  it('나이·성별', () => {
    expect([genderLabel('female'), genderLabel('male'), genderLabel('other'), genderLabel(null)]).toEqual(['여', '남', '선택 안 함', '선택 안 함']);
    expect([ageBand(17), ageBand(22), ageBand(27), ageBand(33), ageBand(45), ageBand(null), ageBand(0)]).toEqual(['10대', '20대 초반', '20대 후반', '30대', '40대 이상', '미입력', '미입력']);
  });

  it('체류 시간 표시', () => {
    expect([fmtDuration(42_000), fmtDuration(192_000), fmtDuration(3_900_000), fmtDuration(null)]).toEqual(['42초', '3분 12초', '1시간 5분', '확인 못 함']);
  });
});

describe('리포트 상세 — 세기', () => {
  it('많은 순으로 한 줄에, 여섯 개가 넘으면 「그 밖」으로 묶는다', () => {
    expect(inline(tally([dev({}), dev({}), dev({ platform: 'android' })], (r) => r.platform ?? ''))).toBe('ios 2 · android 1');
    expect(inline([['a', 9], ['b', 8], ['c', 7], ['d', 6], ['e', 5], ['<f>', 4], ['g', 3], ['h', 2]])).toBe('a 9 · b 8 · c 7 · d 6 · e 5 · &lt;f&gt; 4 · 그 밖 5');
    expect(inline([])).toBe('없음');
  });

  it('가운데값', () => {
    expect([median([]), median([5]), median([9, 1, 5]), median([4, 1, 9, 6])]).toEqual([null, 5, 5, 5]);
  });

  it('세션은 0초·3시간 넘는 것을 빼고 평균·가운데값·기기당 시간을 낸다', () => {
    const s = sessionStats([
      { device_id: 'a', platform: 'ios', duration_ms: 60_000 },
      { device_id: 'a', platform: 'ios', duration_ms: 120_000 },
      { device_id: 'b', platform: 'android', duration_ms: '300000' },
      { device_id: 'c', platform: 'android', duration_ms: 0 },
      { device_id: 'd', platform: 'android', duration_ms: 5 * 60 * 60 * 1000 },
    ]);
    expect(s).toEqual({ avgMs: 160_000, medianMs: 120_000, perDeviceMs: 240_000 });
  });
});

describe('리포트 상세 — 글', () => {
  const monthStart = new Date('2026-11-01T00:00:00+09:00');
  const allSales: SaleLite[] = [
    { store: 'google', kind: 'purchase', amount: 2700, currency: 'KRW', created_at: '2026-10-31T11:31:00Z' },
    { store: 'apple', kind: 'purchase', amount: 3900, currency: 'KRW', created_at: '2026-11-17T09:09:00Z' },
    { store: 'apple', kind: 'purchase', amount: 2900, currency: 'KRW', created_at: '2026-11-18T07:33:00Z' },
  ];

  it('이번 달·누적 매출은 한 줄로', () => {
    expect(revenueTotalLine({ allSales, monthStart })).toBe(' · 이번 달 ₩6,800 (2건) · 누적 ₩9,500 (3건)');
    expect(revenueTotalLine({ allSales: [...allSales, { ...allSales[0], kind: 'refund' }], monthStart })).toContain('누적 ₩9,500 (3건, 환불 1건)');
    expect(revenueTotalLine({ allSales: null, monthStart })).toBe(' · 누적 매출 확인 못 함');
  });

  it('기기·경로·나이·성별·머문 시간·누적이 한 줄씩 들어간다', () => {
    const news = [
      dev({ device_id: '1', gender: 'female', age: 23, user_id: 'u1' }),
      dev({ device_id: '2', platform: 'android', source_detail: { channel: 'android', source: 'google-ads' }, gender: 'male', age: 27 }),
      dev({ device_id: '3', platform: 'android', source_detail: { channel: 'android', source: 'google-ads' } }),
    ];
    expect(detailLines({ allSales, monthStart, memberDevices: [news[0]] }, news, [{ device_id: '1', platform: 'ios', duration_ms: 200_000 }])).toEqual([
      '📱 새 기기 — 안드로이드 2 · 아이폰 1',
      '🧭 들어온 경로 — 구글 광고 2 · 앱스토어 (광고 아님) 1',
      '👤 성별 — 남 1 · 선택 안 함 1 · 여 1',
      '🎂 나이 — 20대 초반 1 · 20대 후반 1 · 미입력 1',
      '⏱ 머문 시간 — 한 번에 3분 20초 (가운데값 3분 20초), 한 사람이 하루에 3분 20초',
      '👥 누적 회원 (앱 기록이 있는 1명)',
      ' · 아이폰 1',
      ' · 앱스토어 (광고 아님) 1',
      ' · 성별 여 1',
      ' · 나이 20대 초반 1',
      '💰 누적 매출 — iOS ₩6,800 (2건) · Android ₩2,700 (1건). 스토어 수수료·부가세를 빼기 전 금액',
    ]);
  });

  it('읽지 못한 누적은 빼고, 어제 아무도 없던 날도 깨지지 않는다', () => {
    const lines = detailLines({ allSales: null, monthStart, memberDevices: null }, [], []);
    expect(lines[0]).toBe('📱 새 기기 — 없음');
    expect(lines).toHaveLength(5);
  });
});
