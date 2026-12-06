"""Generate NumPy/SciPy reference fixtures for the statistics package of the Script Studio runtime
(assets/js/script/runtime/fn-stats.js, fn-special.js) and the special functions of assets/js/core/special.js.

Run from the repository root: python scripts/reference/gen_script_stats.py (needs numpy and scipy).
The MATLAB/Octave quantile method is NumPy's method='hazen'; skewness and kurtosis follow scipy.stats with the
bias flag of MATLAB (flag 1 = bias=True); kurtosis is the non-excess one (fisher=False)."""
import json
from pathlib import Path

import numpy as np
from scipy import special, stats

ROOT = Path(__file__).resolve().parents[2]
rng = np.random.default_rng(20261129)


def plain(x):
    if isinstance(x, np.ndarray):
        return plain(x.tolist())
    if isinstance(x, (np.floating, np.integer)):
        return x.item()
    if isinstance(x, list):
        return [plain(v) for v in x]
    if isinstance(x, dict):
        return {k: plain(v) for k, v in x.items()}
    return x


# ---- special functions (core/special.js) ----
gamma_x = [0.5, 0.1, 1.5, 2.5, 3.3, 7.7, 9.9, 10.5, 25.25, 100.5, 127.764, 170.5, 171.5, -0.5, -1.5, -2.7, 1e-5, -170.5]
gammaln_x = [0.5, 0.1, 1.5, 2.5, 3.3, 7.7, 9.9, 10.5, 25.25, 100.0, 200.0, 1000.5, 1e5, 1e10]
erfinv_y = [1e-10, 1e-4, 0.01, 0.3, 0.5, 0.7, 0.9, 0.99, 1 - 1e-9, -0.2, -0.95]
erfcinv_y = [1e-300, 1e-30, 1e-10, 1e-3, 0.1, 0.5, 0.9, 1.1, 1.5, 1.9, 1.999]
beta_pairs = [(0.5, 0.5), (2, 3), (10.5, 3.25), (30, 40), (1e-3, 5)]
betaln_pairs = beta_pairs + [(200, 300), (1e4, 2.5)]
comb_pairs = [(5, 2), (10, 5), (52, 5), (50, 25), (60, 30), (100, 50), (1000, 3), (200, 100), (1030, 2)]
ndtri_p = [1e-12, 1e-6, 0.001, 0.025, 0.1, 0.3, 0.5, 0.7, 0.9, 0.975, 0.999, 1 - 1e-9]

special_ref = {
    "gamma": [[x, float(special.gamma(x))] for x in gamma_x],
    "gammaln": [[x, float(special.gammaln(x))] for x in gammaln_x],
    "erfinv": [[y, float(special.erfinv(y))] for y in erfinv_y],
    "erfcinv": [[y, float(special.erfcinv(y))] for y in erfcinv_y],
    "beta": [[a, b, float(special.beta(a, b))] for a, b in beta_pairs],
    "betaln": [[a, b, float(special.betaln(a, b))] for a, b in betaln_pairs],
    "comb": [[n, k, float(special.comb(n, k, exact=True))] for n, k in comb_pairs],
    "ndtri": [[p, float(special.ndtri(p))] for p in ndtri_p],
}

# ---- statistics (fn-stats.js) ----
A = np.round(rng.normal(5, 3, size=(9, 4)), 3)          # columns are variables
v = A[:, 0]
ps = [0.0, 0.05, 0.25, 0.5, 0.731, 0.9, 1.0]
stat_ref = {
    "A": A,
    "ps": ps,
    "quantile_hazen_cols": [np.quantile(A, p, axis=0, method="hazen") for p in ps],   # one row (per column) per p
    "quantile_hazen_rows": [np.quantile(A, p, axis=1, method="hazen") for p in ps],
    "iqr_cols": np.quantile(A, 0.75, axis=0, method="hazen") - np.quantile(A, 0.25, axis=0, method="hazen"),
    "skew_biased": stats.skew(A, axis=0, bias=True),
    "skew_unbiased": stats.skew(A, axis=0, bias=False),
    "kurt_biased": stats.kurtosis(A, axis=0, fisher=False, bias=True),
    "kurt_unbiased": stats.kurtosis(A, axis=0, fisher=False, bias=False),
    "mad_mean": np.mean(np.abs(A - A.mean(axis=0)), axis=0),
    "mad_median": np.median(np.abs(A - np.median(A, axis=0)), axis=0),
    "zscore_ddof1": stats.zscore(A, axis=0, ddof=1),
    "zscore_ddof0_rows": stats.zscore(A, axis=1, ddof=0),
    "cov": np.cov(A, rowvar=False),
    "cov_bias": np.cov(A, rowvar=False, bias=True),
    "corrcoef": np.corrcoef(A, rowvar=False),
    "cov_xy": np.cov(A[:, 0], A[:, 1]),
    "corrcoef_xy": np.corrcoef(A[:, 0], A[:, 1]),
    "hist_counts5": np.histogram(v, bins=5)[0],
    "hist_edges5": np.histogram(v, bins=5)[1],
    "movmean_k3": [float(np.mean(v[max(0, i - 1):min(len(v), i + 2)])) for i in range(len(v))],
    "movmean_k4": [float(np.mean(v[max(0, i - 2):min(len(v), i + 2)])) for i in range(len(v))],
    "movmean_2_0": [float(np.mean(v[max(0, i - 2):i + 1])) for i in range(len(v))],
    "cummax_col0": np.maximum.accumulate(v),
    "cummin_col0": np.minimum.accumulate(v),
    "normal": [[x, float(stats.norm.pdf(x, 2, 0.5)), float(stats.norm.cdf(x, 2, 0.5))] for x in [-1.0, 0.0, 1.5, 2.0, 2.7, 4.0]],
    "norminv": [[p, float(stats.norm.ppf(p, 2, 0.5))] for p in [1e-9, 0.01, 0.2, 0.5, 0.9, 0.999]],
}

data = {"generator": "scripts/reference/gen_script_stats.py", "numpy": np.__version__,
        "scipy": __import__("scipy").__version__, "special": special_ref, "stats": plain(stat_ref)}
(ROOT / "tests/fixtures/script-stats-python.json").write_text(json.dumps(plain(data), indent=1, allow_nan=False) + "\n", encoding="utf-8")
print("tests/fixtures/script-stats-python.json written")
