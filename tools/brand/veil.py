"""잠긴 답의 흐린 글자 그림을 만든다 (assets/images/veil/*.png) — python tools/brand/veil.py

실제 글을 흐리게 그리지 않고, 뜻 없는 낱말을 미리 흐려 둔 그림을 길이만 맞춰 늘어놓는다(components/coach/veil.tsx).
글자 그림자로 흐리는 방식은 아이폰에서 글자색이 투명하면 그림자도 사라질 수 있고, 화면 코드에 글이 남기도 쉽다.
- words-light·words-dark: 한 줄 그림에 1~7글자 낱말이 차례로 들어 있다. 칸 너비 = 글자 수 × UNIT + 양옆 PAD
- score: 관심도 숫자 자리 (마음 색). 특정 숫자로 읽히면 거짓말이 되므로 00~99 를 모두 겹친 모양을 흐린다
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = Path(__file__).resolve().parents[2] / 'assets' / 'images' / 'veil'
FONT = 'C:/Windows/Fonts/malgun.ttf'
BOLD = 'C:/Windows/Fonts/malgunbd.ttf'
SCALE = 2
# components/coach/veil.tsx 의 값과 같아야 한다 (pt)
UNIT, PAD, LINE = 14.4, 8, 24
# 읽으려 해도 뜻이 안 나오는 글자들 — 흐린 그림을 알아보고 실제 답으로 오해하지 않게
WORDS = ['묘', '랄든', '뎌롤빈', '즐켜맏우', '덕님를라꺼', '릴햔서뇰민길', '밤려츨도넌씨룰']


def shade(mask: Image.Image, blur: float, color: tuple[int, int, int], alpha: float) -> Image.Image:
    soft = mask.filter(ImageFilter.GaussianBlur(blur * SCALE)).point(lambda v: min(255, int(v * alpha)))
    out = Image.new('RGBA', mask.size, (*color, 0))
    out.putalpha(soft)
    return out


def words() -> Image.Image:
    width = sum(UNIT * (i + 1) + PAD * 2 for i in range(len(WORDS)))
    mask = Image.new('L', (round(width * SCALE), (LINE + PAD * 2) * SCALE))
    draw = ImageDraw.Draw(mask)
    x = 0.0
    for i, word in enumerate(WORDS):
        cell = UNIT * (i + 1) + PAD * 2
        # 글자 폭이 칸(글자 수 × UNIT)에 꼭 맞는 크기로
        size = 16 * SCALE * UNIT * (i + 1) * SCALE / ImageFont.truetype(FONT, 16 * SCALE).getlength(word)
        font = ImageFont.truetype(FONT, round(size))
        draw.text(((x + cell / 2) * SCALE, (PAD + LINE / 2) * SCALE), word, font=font, fill=255, anchor='mm')
        x += cell
    return mask


def score() -> Image.Image:
    font = ImageFont.truetype(BOLD, 28 * SCALE)
    mean = Image.new('L', ((60 + PAD * 2) * SCALE, (34 + PAD * 2) * SCALE))
    for n in range(10):
        one = Image.new('L', mean.size)
        ImageDraw.Draw(one).text((mean.width / 2, mean.height / 2), f'{n}{n}%', font=font, fill=255, anchor='mm')
        mean = Image.blend(mean, one, 1 / (n + 1))
    return mean


OUT.mkdir(parents=True, exist_ok=True)
w = words()
shade(w, 3.9, (0x14, 0x15, 0x18), 1.3).save(OUT / 'words-light.png', optimize=True)
shade(w, 3.9, (0xF3, 0xF3, 0xF5), 1.3).save(OUT / 'words-dark.png', optimize=True)
shade(score(), 5.4, (0xE8, 0x43, 0x6A), 1.5).save(OUT / 'score.png', optimize=True)
