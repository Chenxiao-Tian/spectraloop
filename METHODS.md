# How SpectraLoop evaluates updates

## What is being estimated?

Given only the peaks of a measured query, does a score rank the correct compound first among same-polarity references at another collision-energy label? The endpoint is exact full InChIKey agreement. A second endpoint tests whether the system refers an ambiguous match for review. These are separate decisions.

The development contributor supplies 128 spectra from 31 compounds. The external contributor supplies 63 from 20. The first 14 characters of the InChIKeys are disjoint across the two sources. The source split changes both chemical coverage and acquisition context. It cannot isolate an instrument effect. The two contributors report energy differently, so 10, 20 and 40 are treated as within-source labels. See the [data card](data/README.md).

### Constructing a trial

Each spectrum is searched against both other energy labels, each time using only that source and polarity. Names, identifiers, adduct, key, energy and precursor metadata are excluded from the scoring features. The key determines ground truth. Two Tübingen queries lack a matching CE 40 reference and are excluded from closed-set trials. That leaves 254 development searches per condition. All 126 external searches have exactly one reference with the correct key. The 90 positive-mode searches each have 15 candidates and the 36 negative-mode searches each have six. Uniform random ranking has an expected 12 hits.

- **Original** uses the published peak tables. Raw detector signals are unavailable.
- **Drop** deletes the strongest query peak and leaves the reference library intact. A tied maximum drops its earliest source row. Empty queries carry no evidence. This is a stress test, not a physical noise model.
- **Missing reference** removes the true candidate after scoring each closed-set query. Any remaining acceptance is false. This is a constructed challenge and does not estimate the prevalence of unseen samples.
- **Metadata control** accepts a unique candidate within 0.01 Da of the published precursor value. It succeeds on all 126 external trials. In the main comparison, precursor ions can remain in the peak lists even though the metadata field is hidden.

## Scores and open implementations

[core.py](spectraloop/core.py) and [engine.js](ui/engine.js) independently implement the same scoring contract. Pair peaks within 0.01 Da by descending intensity product, breaking assignment ties by mass difference and then input indices. Each peak participates at most once. A pair with no assigned peak gets score zero for every model. This suppresses learned intercepts on empty evidence.

| Feature | Definition |
| --- | --- |
| Cosine and root variants | Dot product on matched peaks after applying intensity powers 1, 1/2 or 1/4. Norms use all peaks. |
| Entropy | One minus the base-2 Jensen–Shannon divergence of L1-normalized aligned spectra. Unmatched peaks occupy separate bins. |
| Weighted entropy | For natural-log entropy H below 3, transform each intensity by power 0.25 + 0.25H, renormalize, then compute entropy similarity. |
| Overlap and count | Twice the pair count divided by the total peak count, and log(1 + pair count). |
| Coverage | Minimum and maximum of the two assigned L1 intensity fractions. |
| Mass agreement | Mean exp(−absolute mass difference / tolerance) over assigned pairs. |
| High-end overlap | Twice the highest matched query m/z divided by the sum of each spectrum's maximum m/z. This feature is directional. |

The energy and polarity partitions are part of trial construction. They are never model inputs. The four analytical baselines are raw cosine, square-root cosine, entropy and weighted entropy. We follow the ideas of [matchms](https://github.com/matchms/matchms) and [Li et al., Nature Methods (2021)](https://doi.org/10.1038/s41592-021-01331-z) with one shared alignment rule. We do not call those packages or claim exact equivalence to their defaults. There is no precursor removal or package-specific spectrum cleaning.

## What the feedback loop actually learns

1. Sort development keys by SHA-256 and distribute them round-robin over three folds. Training and validation each construct their own galleries from that partition alone. All records of the same compound stay together. Fold gallery sizes differ, so development hits do not estimate external library performance.
2. Fit scikit-learn logistic regression on the original training queries, using 11 peak-only features. Per query, the positive has weight 1 and all negatives together have weight 1.
3. Score original and peak-deleted training queries with that first model. If the highest incorrect score is positive and reaches or exceeds the correct score within 1e−9, increase the positive weight by 3 and divide an extra weight of 3 across the tied hardest negatives. This is in-sample error mining on the training fold only.
4. Use this mixture to train a second logistic model and a 12-unit ReLU MLP. Both logistic fits use C = 1. The neural network uses L-BFGS, alpha = 1 and seed 1701. A replay result combines augmentation and reweighting, so changes cannot be attributed to one factor alone.
5. Pool validation hits separately for each condition. Compare candidates in the fixed order listed in the README. Replace the incumbent on a combined gain of at least two hits with at most one clean hit lost. The rule is an illustrative engineering choice. It does not test statistical significance. The alternative UI rule requires two additional drop hits and permits six clean losses. It is an exploratory counterfactual.
6. Refit all scorers on the full development contributor. Apply the resulting parameters to the other contributor. The full fit mined 70 difficult training trials. The default selected logistic model scored 243/254 clean and 215/254 stressed on development. The replay challenger scored 237 and 217 and was retained only for comparison.

The controller implements one feedback round over a fixed family of scorers. It cannot discover model architectures, run instruments, or infer experimental outcomes. The UI recomputes rankings from the frozen weights, never retraining on held-out records. The data are public and were inspected for quality and example selection during development. This is a reproducible retrospective benchmark, not a blinded prospective trial.

## Acceptance, uncertainty and failure analysis

A strict hit requires a unique top score with separation greater than 1e−9. Ties are misses even when the correct reference is among the leaders. The default review rule requires a gap of at least 0.05. A single remaining candidate is compared with zero. The scores are not calibrated probabilities. Equal margins across scorers need not yield similar coverage.

The optional floor is an exploratory response to the observed missing-reference failure. For each model, measure each clean out-of-fold query's maximum incorrect score on Tübingen. Require a top score strictly above the 95th percentile of those maxima (NumPy `higher` rule, tolerance 1e−9) and the configured gap. No Agilent observations set the threshold values. The policy idea was added after external inspection, so its effect needs a new source for confirmatory evaluation. Different library sizes also affect maxima. This rule provides no promised error bound.

| Selected logistic model | Accepted with truth present | Wrong among accepted | Accepted with truth absent |
| --- | ---: | ---: | ---: |
| Gap only | 114 / 126 | 0 / 114 | 66 / 126 |
| Gap and score above 0.904816 | 84 / 126 | 0 / 84 | 8 / 126 |

The second row sends 30 additional in-library cases for review. The false-accept reduction is conditional on a constructed challenge. It cannot be read as a field error rate. The same gate can reject almost everything for some models. Check coverage alongside errors.

The paired bootstrap draws 20 query-compound clusters with replacement 10,000 times using seed 1701, keeping all directed queries in each sampled cluster and fixing the gallery. Each replicate is the difference in total hits divided by that replicate's query count. We report the 2.5th and 97.5th percentiles. The interval excludes uncertainty from changing the gallery, refitting, model selection and new sources.

A useful failure is [AG000060](https://github.com/MassBank/MassBank-data/blob/72980b3af504cfd1e89ac54d7698d3da45d85a58/Agilent/MSBNK-AGILENT-AG000060.txt) searched against CE 20. The same intense ion dominates both leading alignments. Cosine assigns AG000040 a score of 0.998153 against 0.995796 for the true AG000059. The default margin refers this case. A zero margin accepts the wrong candidate. This is why the demo separates ranking, review and ground truth.

## Audit trail

The [run manifest](data/run.json) stores the data digest, fold validation keys, replay counts, fitted weights, selection trace and two sets of external outcomes. The UI exports all seven scorers' per-query results at the selected settings. The [Python tests](tests/test_study.py) check split boundaries, missing labels, scale invariance, ties, selection and export. The [Node test](tests/parity.cjs) compares Python and JavaScript features, scores and decisions for both conditions, including missing references. Floating-point values may vary by platform. The reference run used CPython 3.12 on Linux with single-threaded training and the pinned dependencies.
