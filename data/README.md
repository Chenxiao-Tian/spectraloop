# SpectraLoop · MassBank data card

The bundled [spectra.json](spectra.json) contains measured, processed MS/MS peak tables from two complete contributor directories in [MassBank-data at revision 72980b3](https://github.com/MassBank/MassBank-data/tree/72980b3af504cfd1e89ac54d7698d3da45d85a58). The download is optional. No network connection is needed to use the bundled data.

## Attribution and terms

Every selected record is marked **CC BY** by its contributor. The records do not specify a version. See the [MassBank record format](https://github.com/MassBank/MassBank-documentation/blob/d5982a7c998962e9390f9f97c9a1339a4c132a4d/MassBankRecordFormat.md) and [Creative Commons licenses](https://creativecommons.org/licenses/). The code license applies to software only. Preserve attribution and identify adaptations when redistributing this table or an embedded copy.

| Source | Contributors and original records | Instrument type | Spectra | InChIKeys | Peaks |
| --- | --- | --- | ---: | ---: | ---: |
| TUE | Lege S, Zwiener C, Environmental Analytical Chemistry (EAC), University of Tuebingen · [Original records](https://github.com/MassBank/MassBank-data/tree/72980b3af504cfd1e89ac54d7698d3da45d85a58/Env_Anal_Chem_U_Tuebingen) | LC-ESI-QTOF | 128 | 31 | 1,278 |
| AG | Rennie E, McEachran A, Agilent Technologies · [Original records](https://github.com/MassBank/MassBank-data/tree/72980b3af504cfd1e89ac54d7698d3da45d85a58/Agilent) | ESI-QTOF | 63 | 20 | 829 |

TUE copyright © 2015, 2016 and 2019, Environmental Analytical Chemistry (EAC), University of Tuebingen, Germany. AG records are dated 2023-02-17. Listing these sources does not imply endorsement.

## Adaptation and provenance

Each JSON row keeps the short accession suffix, source, first published name, full InChIKey, precursor adduct and m/z, ion polarity, collision energy label and ordered peak list. The exact source path for each ID appears in the [manifest](../tools/prepare_data.py). For example, [TUE00013](https://github.com/MassBank/MassBank-data/blob/72980b3af504cfd1e89ac54d7698d3da45d85a58/Env_Anal_Chem_U_Tuebingen/MSBNK-Env_Anal_Chem_U_Tuebingen-TUE00013.txt) and [AG000001](https://github.com/MassBank/MassBank-data/blob/72980b3af504cfd1e89ac54d7698d3da45d85a58/Agilent/MSBNK-AGILENT-AG000001.txt) show both naming conventions.

- `peaks` contains [m/z, intensity] pairs from the first two published peak columns, with no thresholding, matching or rescaling. The third, rounded relative-intensity column is omitted. Intensities reflect contributor processing and can have different scales.
- `mode` abbreviates polarity as `+` or `-`. The numeric `ce` values 10, 20 and 40 represent reported labels. TUE specifies volts and AG omits the unit. Do not assume the labels are physically calibrated across sources.
- All 191 accessions are distinct. There are 51 full InChIKeys, with no overlap between contributors. The 64 InChIKey–adduct groups include 63 complete energy triplets and one two-record group, Sucralose [M+Na]+ at 10 and 20. No missing spectrum was imputed.
- TUE00732 and TUE00733 share a SPLASH hash. Both have only one peak at m/z 58.0652, with different intensities and collision energies. Both remain in the archive. Their normalized peak shapes are identical. Group observations by compound when assessing uncertainty or making splits.
- The two sources differ in chemical coverage and acquisition context. A source-level difference alone cannot be attributed to instrumentation. The table contains reference records, without raw acquisition files or independent field samples.

## Rebuild and verify

From the repository root, use Python 3.10+ with the standard library. Pick one command. The first fetches the pinned files directly. The second reads a local checkout of the same revision.

```sh
python3 tools/prepare_data.py --download
python3 tools/prepare_data.py --source /path/to/MassBank-data
```

Both commands verify the output SHA-256 before writing. Use `--out PATH` for a separate copy. The canonical file uses UTF-8, one record per line, sorted by short ID, with LF line endings.

```text
0f4a6f86572394a3ea10eee5d6d57b5a9f174f2858aab3510838837b9f47c096  data/spectra.json
```
