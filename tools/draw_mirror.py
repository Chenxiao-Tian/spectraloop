"""Regenerate the README banner from the two published Imazapyr spectra."""

import json
from html import escape
from math import sqrt
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BLUE, ORANGE = "#4057df", "#e57538"
INK, MUTED = "#202a3c", "#5a6881"
X0, X1, ZERO, HEIGHT = 550, 1256, 207, 108


def xpos(mass):
    return X0 + (mass - 40) * (X1 - X0) / 240


def label(x, y, value, size, color=INK, weight=400, anchor="start", spacing=0):
    return (f'<text x="{x:.2f}" y="{y:.2f}" font-size="{size}" fill="{color}" '
            f'font-weight="{weight}" text-anchor="{anchor}" letter-spacing="{spacing}">'
            f'{escape(str(value))}</text>')


def line(x1, y1, x2, y2, color, width=1):
    return (f'<line x1="{x1:.2f}" y1="{y1:.2f}" x2="{x2:.2f}" y2="{y2:.2f}" '
            f'stroke="{color}" stroke-width="{width}"/>')


def draw():
    items = json.loads((ROOT / "data/spectra.json").read_text(encoding="utf-8"))
    table = {item["id"]: item for item in items}
    top, bottom = table["AG000036"], table["AG000034"]
    assert top["key"] == bottom["key"] and top["ce"] == 40 and bottom["ce"] == 20
    art = [
        '<svg xmlns="http://www.w3.org/2000/svg" width="1300" height="408" '
        'viewBox="0 0 1300 408" font-family="Helvetica, Arial, sans-serif" '
        'role="img" aria-labelledby="title desc">',
        '<title id="title">SpectraLoop · Imazapyr mirror spectrum</title>',
        '<desc id="desc">Measured MassBank spectra AG000036 above and AG000034 below. '
        'Heights are square roots of within-spectrum base-peak-normalized intensities. '
        'Data by Rennie E and McEachran A, Agilent Technologies. CC BY.</desc>',
        '<rect x="1" y="1" width="1298" height="406" rx="22" fill="#fff" '
        'stroke="#e0e6f0" stroke-width="2"/>',
        line(469, 41, 469, 367, "#dfe5ef"),
        '<rect x="42" y="46" width="52" height="52" rx="14" fill="#4057df"/>',
        '<g stroke-linecap="round">',
    ]
    for i, height in enumerate((6, 17, 32, 12, 23, 6)):
        x = 53 + 6 * i
        art.append(line(x, 72 - height / 2, x, 72 + height / 2, "#fff", 3.4))
    art += [
        '</g>',
        label(113, 78, "AI FOR AI", 17, BLUE, 700, spacing=3.2),
        label(40, 186, "SpectraLoop", 63, INK, 700, spacing=-2.5),
        label(44, 242, "Cross-condition MS/MS retrieval", 24),
        label(44, 278, "with a case-by-case model audit.", 24),
        label(44, 361, "MassBank  ·  Agilent Technologies  ·  CC BY", 16, MUTED),
        label(507, 52, top["name"], 24, INK, 700),
        label(507, 362, "√(I / Imax)", 15, MUTED),
        label(X1, 362, "m/z", 17, MUTED, 600, "end"),
    ]
    for mass in range(40, 281, 40):
        x = xpos(mass)
        art += [line(x, 80, x, 332, "#e9edf5"),
                label(x, 340, mass, 15, MUTED, 400, "middle")]
    for ratio in (-1, -0.5, 0.5, 1):
        y = ZERO + ratio * HEIGHT
        art += [line(X0, y, X1, y, "#edf1f7"),
                label(X0 - 12, y + 5, f"{abs(ratio):.1f}", 14, MUTED, 400, "end")]
    for record, direction, color, start in [(top, -1, BLUE, 773), (bottom, 1, ORANGE, 1024)]:
        art += [
            f'<circle cx="{start}" cy="45" r="6" fill="{color}"/>',
            label(start + 15, 51, f'{record["id"]}  ·  CE {record["ce"]}', 18, INK, 600),
        ]
        base = max(intensity for _, intensity in record["peaks"])
        for mz, intensity in record["peaks"]:
            x = xpos(mz)
            assert X0 <= x <= X1
            y = ZERO + direction * HEIGHT * sqrt(intensity / base)
            art.append(line(x, ZERO, x, y, color, 2.45))
            if intensity == base or (direction < 0 and intensity / base > 0.97):
                dy = -9 if direction < 0 else 19
                art.append(label(x, y + dy, f"{mz:.2f}", 16, color, 700, "middle"))
    art += [line(X0, ZERO, X1, ZERO, "#a1adc2", 1.4),
            label(X0 - 12, ZERO + 5, "0", 14, MUTED, 400, "end"), "</svg>"]
    return "\n".join(art) + "\n"


if __name__ == "__main__":
    path = ROOT / "media/mirror.svg"
    path.parent.mkdir(exist_ok=True)
    path.write_text(draw(), encoding="utf-8")
