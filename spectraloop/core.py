"""Spectrum-only evidence. No names, InChIKeys or precursor fields enter features."""
from math import exp, log, log1p, log2, sqrt

TOL = 0.01
EPS = 1e-9
FEATURES = ["cosine", "sqrt_cosine", "entropy", "weighted_entropy", "dice",
            "shared_count", "coverage_min", "coverage_max", "mass_agreement",
            "high_overlap", "all_peak_cosine"]


def align(a, b):
    """Greedy one-to-one peak assignment, highest intensity product first."""
    options = [(-u*v, abs(m-n), i, j) for i, (m, u) in enumerate(a)
               for j, (n, v) in enumerate(b) if abs(m-n) <= TOL]
    used_a, used_b, pairs = set(), set(), []
    for _, _, i, j in sorted(options):
        if i not in used_a and j not in used_b:
            used_a.add(i)
            used_b.add(j)
            pairs.append((i, j))
    return pairs


def normalized(peaks):
    total = sum(v for _, v in peaks)
    return [v/total for _, v in peaks]


def soften(p):
    entropy = -sum(t*log(t) for t in p)
    power = 0.25 + 0.25*entropy if entropy < 3 else 1
    values = [t**power for t in p]
    total = sum(values)
    return [t/total for t in values]


def features(a, b):
    pairs = align(a, b)
    if not pairs:
        return [0.0] * len(FEATURES)
    p, q = normalized(a), normalized(b)

    def cosine(power):
        num = sum((p[i]*q[j])**power for i, j in pairs)
        return num / sqrt(sum(t**(2*power) for t in p)*sum(t**(2*power) for t in q))

    def entropy(u, v):
        # 1 - Jensen-Shannon divergence (base 2). Unmatched bins contribute zero here.
        return 0.5 * sum((u[i]+v[j])*log2(u[i]+v[j])-u[i]*log2(u[i])-v[j]*log2(v[j])
                         for i, j in pairs)

    cover_a = sum(p[i] for i, _ in pairs)
    cover_b = sum(q[j] for _, j in pairs)
    mass = sum(exp(-abs(a[i][0]-b[j][0])/TOL) for i, j in pairs)/len(pairs)
    high = 2*max(a[i][0] for i, _ in pairs)/(max(m for m, _ in a)+max(m for m, _ in b))
    return [cosine(1), cosine(0.5), entropy(p, q), entropy(soften(p), soften(q)),
            2*len(pairs)/(len(a)+len(b)), log1p(len(pairs)), min(cover_a, cover_b),
            max(cover_a, cover_b), mass, high, cosine(0.25)]
