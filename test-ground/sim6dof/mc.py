"""Monte Carlo runner: many randomised missions in parallel, success rate with a 95 % Wilson interval.

Usage (from test-ground/sim6dof):
  python3 mc.py --mission 1B --n 5000 --seed0 100000 --out ../runs/mc_1B.json [--set kp_pos=2.0 ...]
"""
import argparse, json, math, os, sys, time
from multiprocessing import Pool
from collections import Counter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import params
from core import Mission, OUTCOMES


def wilson(k, n, z=1.96):
    if n == 0:
        return (0.0, 0.0, 0.0)
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return (p, max(0.0, c - h), min(1.0, c + h))


def _one(job):
    mission, seed, fsw, vset, sset, tset, wind_max, wind_fixed = job
    import random
    rng = random.Random(seed * 7919 + 13)
    V, E, S, T = params.randomise(rng, wind_max=wind_max, wind_fixed=wind_fixed)
    V.update(vset); S.update(sset); T.update(tset)
    F = dict(params.FSW); F.update(fsw)
    r = Mission(mission, V, E, S, T, F, seed=seed).run()
    r['seed'] = seed; r['wind'] = E['wind']
    return r


def run_mc(mission, n, seed0=0, fsw=None, vset=None, sset=None, tset=None, wind_max=4.0, wind_fixed=None,
           procs=None, keep=True):
    jobs = [(mission, seed0 + i, fsw or {}, vset or {}, sset or {}, tset or {}, wind_max, wind_fixed) for i in range(n)]
    with Pool(procs or os.cpu_count()) as pool:
        res = pool.map(_one, jobs, chunksize=max(1, n // (8 * (procs or os.cpu_count()))))
    return summarise(res, keep)


def summarise(res, keep=True):
    c = Counter(r['outcome'] for r in res)
    n = len(res)
    out = dict(n=n, counts={k: c.get(k, 0) for k in OUTCOMES})
    p, lo, hi = wilson(c.get('CATCH', 0), n)
    out['catch'] = dict(rate=p, ci95=[lo, hi])
    a, alo, ahi = wilson(c.get('ABORT_SAFE', 0), n)
    out['abort_safe'] = dict(rate=a, ci95=[alo, ahi])
    f = n - c.get('CATCH', 0) - c.get('ABORT_SAFE', 0)
    fp, flo, fhi = wilson(f, n)
    out['unsafe_fail'] = dict(rate=fp, ci95=[flo, fhi])
    reasons = Counter(r['abort_reason'].split(':')[0] for r in res if r['outcome'] == 'ABORT_SAFE')
    out['abort_reasons'] = dict(reasons.most_common())
    out['fail_details'] = dict(Counter((r['outcome'] + ': ' + r['detail'].split('(')[0].split(' at ')[0].strip())
                                       for r in res if r['outcome'] not in ('CATCH', 'ABORT_SAFE')).most_common(12))
    if keep:
        out['runs'] = [{k: v for k, v in r.items() if k not in ('booster',)} | ({'booster': r['booster']} if r.get('booster') else {})
                       for r in res]
    return out


def parse_set(items):
    d = {}
    for it in items or []:
        k, v = it.split('=')
        try:
            d[k] = json.loads(v) if v.startswith('[') else float(v)
        except ValueError:
            d[k] = v
    return d


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--mission', default='1B'); ap.add_argument('--n', type=int, default=1000)
    ap.add_argument('--seed0', type=int, default=100000); ap.add_argument('--out', default=None)
    ap.add_argument('--wind-max', type=float, default=None); ap.add_argument('--wind', type=float, default=None)
    ap.add_argument('--fsw', default=None, help='json file with tuned FSW values')
    ap.add_argument('--set', nargs='*', help='FSW overrides k=v'); ap.add_argument('--vset', nargs='*')
    ap.add_argument('--sset', nargs='*'); ap.add_argument('--tset', nargs='*')
    a = ap.parse_args()
    fsw = json.load(open(a.fsw)) if a.fsw else {}
    fsw.update(parse_set(a.set))
    wm = a.wind_max if a.wind_max is not None else (1.0 if a.mission == '1B' else 4.0)
    t = time.time()
    out = run_mc(a.mission, a.n, a.seed0, fsw, parse_set(a.vset), parse_set(a.sset), parse_set(a.tset), wm, a.wind)
    out['config'] = dict(mission=a.mission, wind_max=wm, wind=a.wind, fsw=fsw, vset=parse_set(a.vset),
                         sset=parse_set(a.sset), tset=parse_set(a.tset), seconds=time.time() - t)
    print(json.dumps({k: v for k, v in out.items() if k != 'runs'}, indent=1))
    if a.out:
        os.makedirs(os.path.dirname(a.out), exist_ok=True)
        json.dump(out, open(a.out, 'w'))
