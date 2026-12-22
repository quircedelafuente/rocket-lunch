"""Tune flight-software gains, guidance thresholds and the arm opening angle with differential evolution.

Each candidate flies the same N training missions (common random numbers: seeds 1000..1000+N), so differences
between candidates are not luck. Cost = (aborts + 1.5 x unsafe failures) / N.  Validate on FRESH seeds with mc.py.
Run: nohup python3 tune.py --n 120 --iters 6 > ../runs/tune.log 2>&1 &
"""
import argparse, json, os, sys, time, math
from multiprocessing import Pool
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from scipy.optimize import differential_evolution
import params
from mc import _one

D2R = params.D2R
SPACE = [  # name, low, high, where
    ('kp_pos', 0.8, 2.5, 'F'), ('kp_vel', 2.0, 6.0, 'F'), ('ki_vel', 0.2, 2.5, 'F'), ('kp_rate', 12.0, 40.0, 'F'),
    ('v_desc', 0.15, 0.50, 'F'), ('v_trans', 0.06, 0.30, 'F'), ('h_above', 0.12, 0.35, 'F'), ('gate_pos', 0.02, 0.10, 'F'),
    ('d_off', 0.25, 0.80, 'F'), ('open_deg', 30.0, 70.0, 'T'),
]


def split(x):
    f, t = {}, {}
    for (name, lo, hi, where), v in zip(SPACE, x):
        (f if where == 'F' else t)[name] = float(v)
    f['abort_pos'] = 1.6 * f['gate_pos']
    return f, t


class Cost:
    def __init__(self, pool, mission, n, sset, wind_max):
        self.pool, self.mission, self.n, self.sset, self.wind_max = pool, mission, n, sset, wind_max
        self.hist = []

    def __call__(self, x):
        f, t = split(x)
        jobs = [(self.mission, 1000 + i, f, {}, self.sset, t, self.wind_max, None) for i in range(self.n)]
        res = self.pool.map(_one, jobs, chunksize=2)
        c = sum(r['outcome'] == 'CATCH' for r in res)
        a = sum(r['outcome'] == 'ABORT_SAFE' for r in res)
        u = self.n - c - a
        cost = (a + 1.5 * u) / self.n
        self.hist.append(dict(x=[float(v) for v in x], catch=c / self.n, abort=a / self.n, unsafe=u / self.n, cost=cost))
        best = min(h['cost'] for h in self.hist)
        print(f'eval {len(self.hist):4d} cost {cost:.3f} (catch {c}/{self.n}, abort {a}, unsafe {u}) best {best:.3f}', flush=True)
        return cost


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--mission', default='1B'); ap.add_argument('--n', type=int, default=120)
    ap.add_argument('--iters', type=int, default=6); ap.add_argument('--pop', type=int, default=4)
    ap.add_argument('--sset', nargs='*', default=['config=flow', 'tower_fix=1'])
    ap.add_argument('--wind-max', type=float, default=1.0)
    ap.add_argument('--out', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'runs', 'tuned.json'))
    a = ap.parse_args()
    sset = {}
    for it in a.sset:
        k, v = it.split('='); sset[k] = float(v) if v.replace('.', '').isdigit() else v
    t0 = time.time()
    x0 = [params.FSW.get(n, params.TOWER.get(n)) for n, *_ in SPACE]
    with Pool(os.cpu_count()) as pool:
        cost = Cost(pool, a.mission, a.n, sset, a.wind_max)
        c0 = cost(np.array(x0)); print('baseline (hand-set) cost', c0, flush=True)
        r = differential_evolution(cost, [(lo, hi) for _, lo, hi, _ in SPACE], maxiter=a.iters, popsize=a.pop,
                                   seed=1, polish=False, init='latinhypercube', x0=np.array(x0), tol=1e-6,
                                   mutation=(0.5, 1.0), recombination=0.7, updating='immediate')
    f, t = split(r.x)
    best = min(cost.hist, key=lambda h: h['cost'])
    out = dict(fsw=f, tower=t, cost=float(r.fun), train=best, baseline_cost=c0, n_train=a.n, sset=sset,
               evals=len(cost.hist), seconds=time.time() - t0, history=cost.hist,
               space=[[n, lo, hi, w] for n, lo, hi, w in SPACE])
    json.dump(out, open(a.out, 'w'), indent=1)
    print('BEST', json.dumps(dict(fsw=f, tower=t, cost=float(r.fun))), flush=True)
