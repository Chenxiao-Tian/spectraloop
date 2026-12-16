"""Rebuild the two pinned MassBank subsets. Requires Python 3.10+, stdlib only."""

import argparse
import hashlib
import json
import math
from pathlib import Path
from urllib.request import urlopen

REV = "72980b3af504cfd1e89ac54d7698d3da45d85a58"
SHA256 = "0f4a6f86572394a3ea10eee5d6d57b5a9f174f2858aab3510838837b9f47c096"
REMOTE = f"https://raw.githubusercontent.com/MassBank/MassBank-data/{REV}/"
OUTPUT = Path(__file__).resolve().parents[1] / "data" / "spectra.json"

# Explicit manifest makes reproduction independent of directory listings and API limits.
TUE = """
00011 00012 00013 00015 00016 00017 00021 00022 00023 00031 00032 00033 00035 00036 00037
00041 00042 00043 00045 00046 00047 00081 00082 00083 00111 00112 00113 00115 00116 00117
00121 00122 00123 00125 00126 00127 00131 00132 00133 00145 00146 00147 00151 00152 00153
00155 00156 00157 00161 00162 00163 00165 00166 00167 00191 00192 00193 00281 00282 00283
00311 00312 00313 00341 00342 00343 00345 00346 00347 00361 00362 00363 00375 00376 00377
00461 00462 00463 00491 00492 00493 00511 00512 00513 00531 00532 00533 00581 00582 00583
00585 00586 00587 00651 00652 00653 00661 00662 00665 00666 00667 00671 00672 00673 00675
00676 00677 00731 00732 00733 00811 00812 00813 00821 00822 00823 00825 00826 00827 00831
00832 00833 00841 00842 00843 00851 00852 00853
""".split()


def manifest():
    for i in range(1, 64):
        yield "AG", f"Agilent/MSBNK-AGILENT-AG{i:06d}.txt"
    for code in TUE:
        folder = "Env_Anal_Chem_U_Tuebingen"
        yield "TUE", f"{folder}/MSBNK-{folder}-TUE{code}.txt"


def read_record(path, local):
    if local is not None:
        return (local / path).read_text(encoding="utf-8")
    with urlopen(REMOTE + path, timeout=30) as response:
        return response.read().decode("utf-8")


def parse(text, src, path):
    lines = text.splitlines()

    def field(prefix):
        for line in lines:
            if line.startswith(prefix):
                return line[len(prefix):].strip()
        raise ValueError(f"{path} missing {prefix}")

    accession = field("ACCESSION: ")
    if accession != Path(path).stem or field("LICENSE: ") != "CC BY":
        raise ValueError(f"Unexpected accession or license in {path}")
    if field("AC$MASS_SPECTROMETRY: MS_TYPE ") != "MS2":
        raise ValueError(f"Unexpected spectrum type in {path}")
    start = lines.index("PK$PEAK: m/z int. rel.int.") + 1
    end = lines.index("//", start)
    peaks = []
    for row in lines[start:end]:
        mz, intensity, _relative = row.split()
        # Keep the published intensity column. The third column is rounded.
        peaks.append([float(mz), int(intensity) if intensity.isdigit() else float(intensity)])
    if not peaks or len(peaks) != int(field("PK$NUM_PEAK: ")):
        raise ValueError(f"Peak count mismatch in {path}")
    if not all(math.isfinite(v) and v > 0 for p in peaks for v in p):
        raise ValueError(f"Nonfinite or nonpositive peak in {path}")
    if any(a[0] >= b[0] for a, b in zip(peaks, peaks[1:])):
        raise ValueError(f"Unsorted or repeated mass in {path}")
    mode = field("AC$MASS_SPECTROMETRY: ION_MODE ")
    energy = float(field("AC$MASS_SPECTROMETRY: COLLISION_ENERGY ").removesuffix("V"))
    if energy not in {10, 20, 40}:
        raise ValueError(f"Unexpected energy in {path}")
    return {
        "id": accession.rsplit("-", 1)[1],
        "src": src,
        "name": field("CH$NAME: "),
        "key": field("CH$LINK: INCHIKEY "),
        "adduct": field("MS$FOCUSED_ION: PRECURSOR_TYPE "),
        "mode": {"POSITIVE": "+", "NEGATIVE": "-"}[mode],
        "ce": int(energy),
        "precursor": float(field("MS$FOCUSED_ION: PRECURSOR_M/Z ")),
        "peaks": peaks,
    }


def build(local):
    rows = [parse(read_record(path, local), src, path) for src, path in manifest()]
    if len(rows) != 191 or len({r["id"] for r in rows}) != len(rows):
        raise ValueError("Missing or duplicate accessions")
    rows.sort(key=lambda row: row["id"])
    lines = [json.dumps(r, separators=(",", ":"), allow_nan=False) for r in rows]
    return ("[\n" + ",\n".join(lines) + "\n]\n").encode("utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--source", type=Path, help="Root of a local MassBank-data checkout")
    mode.add_argument("--download", action="store_true", help="Read pinned records from GitHub")
    parser.add_argument("--out", type=Path, default=OUTPUT, help="Output JSON path")
    args = parser.parse_args()
    payload = build(args.source)
    digest = hashlib.sha256(payload).hexdigest()
    if digest != SHA256:
        raise ValueError(f"Unexpected output SHA-256 {digest}. Check the MassBank revision.")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_bytes(payload)
    print(f"{digest}  {args.out}")


if __name__ == "__main__":
    main()
