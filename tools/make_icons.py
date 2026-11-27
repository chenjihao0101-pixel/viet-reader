"""Generate simple PWA PNG icons (book + Đ) with Pillow."""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets"
OUT.mkdir(exist_ok=True)
S = 1024


def rounded_rect(draw, box, radius, fill):
    draw.rounded_rectangle(box, radius=radius, fill=fill)


def make(size):
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # warm terracotta field
    rounded_rect(d, (0, 0, S, S), 230, (196, 71, 43, 255))
    d.ellipse((650, -140, 1180, 390), fill=(255, 255, 255, 14))
    d.ellipse((-180, 700, 430, 1250), fill=(255, 255, 255, 12))

    # open book
    cream = (255, 250, 240, 255)
    edge = (233, 216, 194, 255)
    d.rounded_rectangle((190, 245, 520, 790), radius=40, fill=cream)
    d.rounded_rectangle((505, 245, 835, 790), radius=40, fill=(248, 237, 222, 255))
    d.rectangle((500, 250, 525, 785), fill=edge)
    d.line((215, 745, 470, 700), fill=(214, 190, 162, 255), width=8)
    d.line((552, 700, 810, 745), fill=(214, 190, 162, 255), width=8)
    d.line((215, 690, 470, 645), fill=(224, 204, 180, 255), width=6)
    d.line((552, 645, 810, 690), fill=(224, 204, 180, 255), width=6)

    font_path = Path("C:/Windows/Fonts/segoeuib.ttf")
    font = ImageFont.truetype(str(font_path), 300)
    d.text((512, 520), "Đ", font=font, fill=(184, 69, 43, 255), anchor="mm")

    img = img.resize((size, size), Image.LANCZOS)
    img.save(OUT / f"icon-{size}.png", optimize=True)


for s in (192, 512):
    make(s)
print("wrote assets/icon-192.png and assets/icon-512.png")
