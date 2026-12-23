/**
 * 실험실 시계 — 장면을 언제 열어도 같은 시각에서 시작한다. 고치기 전·뒤 사진을 나란히 놓고 볼 수 있게
 * (「내일 오후 8:41까지」·특가 남은 시간·날짜 줄이 찍을 때마다 달라지지 않는다). 그 뒤로는 평소처럼 흐른다.
 * 무작위로 고르는 것(채팅방 질문 칩 등)도 늘 같은 순서로 나온다. 장면 값이 지금 시각을 읽기 전에 불러와야 한다.
 */
const START = Date.parse('2026-12-23T20:41:00+09:00');
const RealDate = Date;
const shift = START - RealDate.now();

globalThis.Date = new Proxy(RealDate, {
  construct: (target, args) => Reflect.construct(target, args.length ? args : [target.now() + shift]),
  get: (target, key) => (key === 'now' ? () => target.now() + shift : Reflect.get(target, key)),
});

let seed = 7;
Math.random = () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

export {};
