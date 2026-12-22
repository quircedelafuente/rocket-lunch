"""The whole test campaign in one command (validation on FRESH seeds, wind sweeps, rod test, charts).

  cd test-ground/sim6dof && python3 run_all.py            # full campaign (about 45 min on a 10-core Mac)
  python3 run_all.py --quick                               # 10x fewer missions (about 6 min), same charts

Uses runs/tuned.json if it exists (from tune.py), else the hand-set values in params.py.
Results: runs/*.json, charts in ../charts/, summary in runs/summary.json.
"""
import argparse, json, os, sys, time, subprocess
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mc import run_mc

HERE = os.path.dirname(os.path.abspath(__file__))
RUNS = os.path.join(HERE, '..', 'runs')

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--quick', action='store_true')
    ap.add_argument('--only', nargs='*', default=None)
    a = ap.parse_args()
    k = 0.1 if a.quick else 1.0
    N = lambda n: max(50, int(n * k))

    tuned = {}
    tp = os.path.join(RUNS, 'tuned.json')
    if os.path.exists(tp):
        t = json.load(open(tp)); tuned = dict(fsw=t['fsw'], tower=t['tower'])
    F = tuned.get('fsw', {}); TW = tuned.get('tower', {})
    TW_REC = dict(TW, s_up=[0.0, -0.05, 0.90], t_confirm=0.1)   # upper VL53L1X moved to the body axis, 10 cm above the arms
    CAM = dict(config='flow', tower_fix=2)          # recommended: plan sensors (MTF-01 flow+range, GPS outdoors) + tower camera by radio
    PLAN = dict(config='flow', tower_fix=0)         # plan baseline: no Hopper-tower link (1A-BUILD-PLAN 8.5)
    YFIX = dict(config='flow', tower_fix=1)         # cheaper link: tower radios only its lower VL53L1X range (y)
    UWB = dict(config='uwb', tower_fix=2)

    # (name, mission, n, fsw, vset, sset, tset, wind_max, wind_fixed, seed0)
    CASES = [
        ('val_1B_recommended', '1B', N(10000), F, {}, CAM, TW_REC, 1.0, None, 500000),
        ('val_1B_plan_baseline', '1B', N(2000), {}, {}, PLAN, {}, 1.0, None, 510000),
        ('val_1B_plan_tower_plus_camera', '1B', N(1000), F, {}, CAM, TW, 1.0, None, 520000),
        ('val_1B_yfix_only', '1B', N(1000), F, {}, YFIX, TW_REC, 1.0, None, 530000),
        ('val_1A_D9_powered', '1A', N(5000), F, dict(motor='Klima_D9'), CAM, TW_REC, 4.0, None, 600000),
        ('val_1A_D9_powered_w2', '1A', N(5000), F, dict(motor='Klima_D9'), CAM, TW_REC, 2.0, None, 605000),
        ('val_1A_D9_fall', '1A', N(2000), dict(F, descent='fall'), dict(motor='Klima_D9'), CAM, TW_REC, 4.0, None, 610000),
        ('val_1A_B4_powered', '1A', N(2000), F, dict(motor='Klima_B4'), CAM, TW_REC, 4.0, None, 620000),
        ('val_1A_D9_plan_baseline', '1A', N(1000), {}, dict(motor='Klima_D9'), PLAN, {}, 4.0, None, 630000),
        ('val_1A_D9_uwb', '1A', N(1000), F, dict(motor='Klima_D9'), UWB, TW_REC, 4.0, None, 640000),
    ]
    for w in range(0, 9):
        CASES.append((f'wind_1A_D9_{w}', '1A', N(400), F, dict(motor='Klima_D9'), CAM, TW_REC, 0, float(w), 700000 + 1000 * w))
        CASES.append((f'wind_1B_{w}', '1B', N(400), F, {}, CAM, TW_REC, 0, float(w), 800000 + 1000 * w))
    for rod in (0.7, 1.4, 1.9):   # B4 cases rerun 22 Dec 05:58 after the launch-detect fix
        for mot in ('Klima_D9', 'Klima_B4'):
            for w in (0.0, 3.0, 6.0):
                CASES.append((f'rod_{mot}_{rod}_{w:.0f}', '1A', N(200), F, dict(motor=mot, rod_guided=rod, stop_after_sep=1), CAM, TW_REC,
                              0, w, 900000 + int(rod * 100) * 100 + int(w)))

    # sensitivity (1B, recommended set): thrust-to-weight, CG height, start charge, vane authority
    for nm, key, vals in (('TW', 'T_inst', (11.5, 12.4, 13.4, 14.4)), ('CG', 'zcg_hop', (0.198, 0.218, 0.258, 0.278)),
                          ('SOC', 'soc0', (0.45, 0.55, 0.65)), ('VANE', 'vane_eff', (0.4, 0.5, 0.6))):
        for i, v in enumerate(vals):
            CASES.append((f'sens_{nm}_{v}', '1B', N(400), F, {key: v}, CAM, TW_REC, 1.0, None, 950000 + 1000 * i))
    for i, v in enumerate((0.45, 0.55, 0.65)):
        CASES.append((f'sens_1A_SOC_{v}', '1A', N(300), F, dict(motor='Klima_D9', soc0=v), CAM, TW_REC, 2.0, None, 960000 + 1000 * i))

    summary = json.load(open(os.path.join(RUNS, 'summary.json'))) if os.path.exists(os.path.join(RUNS, 'summary.json')) else {}
    t0 = time.time()
    for name, mis, n, fsw, vset, sset, tset, wm, wf, s0 in CASES:
        if a.only and not any(name.startswith(o) for o in a.only):
            continue
        t = time.time()
        out = run_mc(mis, n, s0, fsw, vset, sset, tset, wm, wf)
        out['config'] = dict(mission=mis, n=n, fsw=fsw, vset=vset, sset=sset, tset=tset, wind_max=wm, wind=wf, seed0=s0,
                             seconds=time.time() - t)
        json.dump(out, open(os.path.join(RUNS, name + '.json'), 'w'))
        summary[name] = {kk: v for kk, v in out.items() if kk != 'runs'}
        json.dump(summary, open(os.path.join(RUNS, 'summary.json'), 'w'), indent=1)
        print(f'{name:32s} n={n:5d} catch {out["catch"]["rate"]:.3f} [{out["catch"]["ci95"][0]:.3f}-{out["catch"]["ci95"][1]:.3f}] '
              f'abort {out["abort_safe"]["rate"]:.3f} unsafe {out["unsafe_fail"]["rate"]:.3f}  {time.time() - t:.0f}s', flush=True)
    print('campaign done in %.0f s' % (time.time() - t0))
    subprocess.run([sys.executable, os.path.join(HERE, 'plots.py')])


if __name__ == '__main__':
    main()
