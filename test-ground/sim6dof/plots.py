"""Charts for TEST-REPORT.md from runs/*.json. Run: python3 plots.py"""
import json, os, sys, glob, csv, random, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle, Circle
import params
from core import Mission

HERE = os.path.dirname(os.path.abspath(__file__))
RUNS = os.path.join(HERE, '..', 'runs'); OUT = os.path.join(HERE, '..', 'charts'); ORD = os.path.join(HERE, '..', 'openrocket')
os.makedirs(OUT, exist_ok=True)
C1, C2, C3, C4 = '#257de0', '#00b894', '#f47230', '#f2a600'      # validated default slots (blue, aqua, orange, yellow)
INK, INK2, GRID = '#191919', '#666666', '#e6e6e6'
plt.rcParams.update({'font.size': 9, 'axes.edgecolor': INK2, 'axes.labelcolor': INK, 'xtick.color': INK2,
                     'ytick.color': INK2, 'axes.grid': True, 'grid.color': GRID, 'grid.linewidth': 0.6,
                     'axes.spines.top': False, 'axes.spines.right': False, 'figure.dpi': 150})


def load(name):
    p = os.path.join(RUNS, name + '.json')
    return json.load(open(p)) if os.path.exists(p) else None


def rerun(cfg, seed):
    """Re-fly one Monte Carlo mission exactly (same draw as mc._one) with logging."""
    rng = random.Random(seed * 7919 + 13)
    V, E, S, T = params.randomise(rng, wind_max=cfg['wind_max'], wind_fixed=cfg['wind'])
    V.update(cfg['vset']); S.update(cfg['sset']); T.update(cfg['tset'])
    F = dict(params.FSW); F.update(cfg['fsw'])
    m = Mission(cfg['mission'], V, E, S, T, F, seed=seed, log=True)
    r = m.run()
    return r, m.log, m.log_events, E


def draw_tower_top(ax, open_deg):
    T = params.TOWER
    ax.add_patch(Rectangle((-0.075, -0.20), 0.15, 0.15, color='#cfcfcf', zorder=1))
    ax.text(0, -0.125, 'tower column', ha='center', va='center', fontsize=7, color=INK2)
    for s in (1, -1):
        for th, ls in ((open_deg, ':'), (0, '-')):
            t = math.radians(th)
            x0, y0 = s * T['pivot_x'], T['pivot_y']
            ax.plot([x0, x0 + s * T['arm_len'] * math.sin(t)], [y0, y0 + T['arm_len'] * math.cos(t)], ls, color=INK2, lw=2 if ls == '-' else 1)
    ax.plot([], [], '-', color=INK2, lw=2, label='arms closed'); ax.plot([], [], ':', color=INK2, label='arms open')


def wind_chart():
    fig, axs = plt.subplots(1, 2, figsize=(9, 3.4), sharey=True)
    for ax, mis, title in ((axs[0], '1B', '1B (fan only, indoors)'), (axs[1], '1A_D9', '1A (Klima D9 + fan, powered descent)')):
        ws, c, a, u = [], [], [], []
        for w in range(0, 9):
            d = load(f'wind_{mis}_{w}')
            if not d: continue
            ws.append(w); c.append(d['catch']['rate']); a.append(d['abort_safe']['rate']); u.append(d['unsafe_fail']['rate'])
        if not ws: continue
        ax.bar(ws, c, color=C1, width=0.75, label='caught', edgecolor='white', linewidth=1)
        ax.bar(ws, a, bottom=c, color=C2, width=0.75, label='safe abort (diverted)', edgecolor='white', linewidth=1)
        ax.bar(ws, u, bottom=[x + y for x, y in zip(c, a)], color=C3, width=0.75, label='unsafe failure', edgecolor='white', linewidth=1)
        for w, v in zip(ws, c):
            ax.text(w, v - 0.04, f'{v:.0%}', ha='center', va='top', fontsize=7, color='white')
        ax.set_title(title, fontsize=9, color=INK); ax.set_xlabel('mean wind (m/s), gusts 15-30 % on top')
        ax.set_xticks(ws); ax.set_ylim(0, 1); ax.grid(axis='x', visible=False)
    axs[0].set_ylabel('share of missions'); axs[0].yaxis.set_major_formatter(matplotlib.ticker.PercentFormatter(1.0))
    axs[1].legend(loc='lower left', fontsize=7, frameon=False)
    fig.suptitle('Catch success vs wind (each bar = 300-400 randomised missions)', fontsize=10, color=INK)
    fig.tight_layout(); fig.savefig(os.path.join(OUT, 'success_vs_wind.png')); plt.close(fig)


def dispersion_chart():
    fig, axs = plt.subplots(1, 2, figsize=(9, 4.4))
    for ax, name, title in ((axs[0], 'val_1B_recommended', '1B'), (axs[1], 'val_1A_D9_powered', '1A (D9)')):
        d = load(name)
        if not d: continue
        od = d['config']['tset'].get('open_deg', params.TOWER['open_deg'])
        draw_tower_top(ax, od)
        xs = [r['catch_dx'] for r in d['runs'] if r['outcome'] == 'CATCH' and r['catch_dx'] is not None]
        ys = [r['catch_dy'] + params.TOWER['catch_y'] for r in d['runs'] if r['outcome'] == 'CATCH' and r['catch_dx'] is not None]
        fx = [r['catch_dx'] for r in d['runs'] if r['outcome'] not in ('CATCH', 'ABORT_SAFE') and r['catch_dx'] is not None]
        fy = [r['catch_dy'] + params.TOWER['catch_y'] for r in d['runs'] if r['outcome'] not in ('CATCH', 'ABORT_SAFE') and r['catch_dx'] is not None]
        ax.scatter(xs, ys, s=4, color=C1, alpha=0.35, label=f'caught ({len(xs)})', linewidths=0)
        ax.scatter(fx, fy, s=10, color=C3, alpha=0.8, label=f'failed at pin contact ({len(fx)})', linewidths=0)
        ax.add_patch(Circle((0, params.TOWER['catch_y']), 0.041, fill=False, ls='--', color=INK2, lw=0.8))
        ax.text(0.045, params.TOWER['catch_y'] + 0.03, 'body Ø82 at\nthe catch point', fontsize=6.5, color=INK2)
        ax.set_aspect('equal'); ax.set_xlim(-0.25, 0.25); ax.set_ylim(-0.21, 0.30)
        ax.set_xlabel('x across the arms (m)'); ax.set_ylabel('y away from the tower (m)')
        ax.set_title(f'{title}: where the body axis crossed the arm plane at pin contact', fontsize=8.5, color=INK)
        ax.legend(loc='upper right', fontsize=6.5, frameon=False)
    fig.tight_layout(); fig.savefig(os.path.join(OUT, 'catch_dispersion_top_view.png')); plt.close(fig)


def traj_chart():
    d = load('val_1B_recommended')
    if not d: return
    picks = []
    for want in ('CATCH', 'ABORT_SAFE', None):
        for r in d['runs']:
            if (want and r['outcome'] == want) or (want is None and r['outcome'] not in ('CATCH', 'ABORT_SAFE')):
                picks.append(r['seed']); break
    fig, axs = plt.subplots(2, len(picks), figsize=(3.3 * len(picks), 6.4))
    od = d['config']['tset'].get('open_deg', params.TOWER['open_deg'])
    for j, seed in enumerate(picks):
        r, log, ev, E = rerun(d['config'], seed)
        x = [l[1] for l in log]; y = [l[2] for l in log]; z = [l[3] for l in log]
        ax = axs[0][j]; draw_tower_top(ax, od)
        ax.plot(x, y, color=C1, lw=1.2); ax.plot(x[-1], y[-1], 'o', color=C3 if r['outcome'] != 'CATCH' else C1, ms=5)
        ax.set_aspect('equal'); ax.set_xlim(-0.4, 0.4); ax.set_ylim(-0.22, 1.1)
        ax.set_title(f"{r['outcome']}\n{(r['detail'] or r['abort_reason'])[:46]}", fontsize=7.5, color=INK)
        ax.set_xlabel('x (m)'); ax.set_ylabel('y (m)') if j == 0 else None
        ax = axs[1][j]
        ax.add_patch(Rectangle((-0.20, 0), 0.15, 1.0, color='#cfcfcf')); ax.text(-0.125, 0.5, 'tower', rotation=90, ha='center', fontsize=7, color=INK2)
        ax.plot([-0.05, 0.25], [0.80, 0.80], color=INK2, lw=2); ax.text(0.26, 0.80, 'arm plane', fontsize=6.5, va='center', color=INK2)
        pinz = [zz + params.VEHICLE['z_pin'] - params.VEHICLE['zcg_hop'] for zz in z]
        ax.plot(y, pinz, color=C1, lw=1.2, label='catch-pin height')
        ax.set_xlim(-0.22, 1.1); ax.set_ylim(0, 1.6); ax.set_xlabel('y (m)'); ax.set_ylabel('pin height (m)') if j == 0 else None
        ax.set_title(f'wind {E["wind"]:.1f} m/s, seed {seed}', fontsize=7.5, color=INK2)
    axs[0][0].legend(fontsize=6.5, frameon=False, loc='upper left')
    fig.suptitle('1B example missions: top view (upper) and side view (lower)', fontsize=10, color=INK)
    fig.tight_layout(); fig.savefig(os.path.join(OUT, 'trajectory_examples_1B.png')); plt.close(fig)


def traces_1A():
    d = load('val_1A_D9_powered')
    if not d: return
    seed = next(r['seed'] for r in d['runs'] if r['outcome'] == 'CATCH')
    r, log, ev, E = rerun(d['config'], seed)
    t = [l[0] for l in log]
    rows = [('altitude (m)', [l[3] for l in log]), ('vertical speed (m/s)', [l[6] for l in log]),
            ('tilt (deg)', [l[7] for l in log]), ('fan thrust (N)', [l[10] for l in log]), ('battery (V)', [l[16] for l in log])]
    fig, axs = plt.subplots(len(rows), 1, figsize=(8, 8), sharex=True)
    for ax, (lab, v) in zip(axs, rows):
        ax.plot(t, v, color=C1, lw=1.2); ax.set_ylabel(lab, fontsize=8)
        for te, ph in ev:
            ax.axvline(te, color=GRID, lw=0.8, zorder=0)
    for te, ph in ev:
        axs[0].text(te, max(rows[0][1]) * 1.02, ph, rotation=90, fontsize=5.5, color=INK2, va='bottom')
    bz = [l[19] for l in log]
    axs[0].plot(t, bz, color=C3, lw=1, label='booster'); axs[0].legend(fontsize=7, frameon=False, loc='upper right')
    axs[-1].set_xlabel('time (s)')
    fig.suptitle(f'1A mission (Klima D9, powered descent), seed {seed}, wind {E["wind"]:.1f} m/s: {r["outcome"]}', fontsize=10, color=INK)
    fig.tight_layout(); fig.savefig(os.path.join(OUT, 'traces_1A_D9.png')); plt.close(fig)


def or_vs_6dof():
    p = os.path.join(ORD, 'ts_D9_base.csv')
    if not os.path.exists(p): return
    rows = list(csv.DictReader(open(p)))
    to = [float(r['t_s']) for r in rows]; ho = [float(r['alt_m']) for r in rows]; vo = [float(r['vz_ms']) for r in rows]
    V = dict(params.VEHICLE); V['motor'] = 'Klima_D9'; E = dict(params.ENV)
    S = dict(params.SENSORS); S.update(config='uwb', tower_fix=1)
    m = Mission('1A', V, E, S, dict(params.TOWER), dict(params.FSW), seed=0, log=True); m.run()
    V2 = dict(V); V2['ram'] = 0.0
    m2 = Mission('1A', V2, dict(E), dict(S), dict(params.TOWER), dict(params.FSW), seed=0, log=True); m2.run()
    ign = 4.0
    t7 = [l[0] - ign for l in m2.log if l[0] > ign - 0.2]
    h7 = [l[3] - m2.log[0][3] for l in m2.log if l[0] > ign - 0.2]; v7 = [l[6] for l in m2.log if l[0] > ign - 0.2]
    t6 = [l[0] - ign for l in m.log if l[0] > ign - 0.2]; z0 = m.log[0][3]
    h6 = [l[3] - z0 for l in m.log if l[0] > ign - 0.2]; v6 = [l[6] for l in m.log if l[0] > ign - 0.2]
    fig, axs = plt.subplots(1, 2, figsize=(9, 3.3))
    for ax, a, b, c7, lab in ((axs[0], ho, h6, h7, 'altitude gain (m)'), (axs[1], vo, v6, v7, 'vertical speed (m/s)')):
        ax.plot(to, a, color=C3, lw=1.6, label='OpenRocket 24.12 (stops at separation + tumble)')
        ax.plot(t6, b, color=C1, lw=1.2, label='our 6-DOF (with fan ram drag)')
        ax.plot(t7, c7, color=C2, lw=1.2, ls='--', label='our 6-DOF, ram drag off (OpenRocket assumption)')
        ax.set_xlim(0, 8); ax.set_xlabel('time after ignition (s)'); ax.set_ylabel(lab)
        ax.axvline(2.3, color=GRID, lw=1); ax.axvline(2.6, color=GRID, lw=1)
    axs[0].text(2.35, 2, 'burn-out / separation', fontsize=6.5, color=INK2, rotation=90, va='bottom')
    axs[0].legend(fontsize=7, frameon=False, loc='upper left')
    fig.suptitle('Boost with the Klima D9 + fan through the cage: OpenRocket vs our simulator (no wind)', fontsize=10, color=INK)
    fig.tight_layout(); fig.savefig(os.path.join(OUT, 'openrocket_vs_6dof_D9.png')); plt.close(fig)


def rod_chart():
    fig, axs = plt.subplots(1, 2, figsize=(9, 3.2), sharey=True)
    for ax, mot in zip(axs, ('Klima_D9', 'Klima_B4')):
        for rod, col in zip((0.7, 1.4, 1.9), (C3, C4, C1)):
            ws, p95, ext = [], [], []
            for w in (0, 3, 6):
                d = load(f'rod_{mot}_{rod}_{w}')
                if not d: continue
                tl = sorted(r['max_boost_tilt'] for r in d['runs'])
                ws.append(w); p95.append(tl[int(0.95 * (len(tl) - 1))])
                ext.append(sum(r['rod_exit_v'] or 0 for r in d['runs']) / len(d['runs']))
            if ws:
                ax.plot(ws, p95, '-o', color=col, lw=2, ms=5, label=f'{rod} m guided (rod exit {ext[0]:.1f} m/s)')
        ax.set_title(mot.replace('_', ' '), fontsize=9, color=INK); ax.set_xlabel('mean wind (m/s)'); ax.set_xticks([0, 3, 6])
        ax.legend(fontsize=7, frameon=False)
    axs[0].set_ylabel('95th-percentile max tilt during boost (deg)')
    fig.suptitle('Does a longer rod help? Tilt during boost (vanes active), 200 missions per point', fontsize=10, color=INK)
    fig.tight_layout(); fig.savefig(os.path.join(OUT, 'rod_length_boost_tilt.png')); plt.close(fig)


if __name__ == '__main__':
    for f in (wind_chart, dispersion_chart, traj_chart, traces_1A, or_vs_6dof, rod_chart):
        try:
            f(); print('chart ok', f.__name__)
        except Exception as e:
            print('chart FAILED', f.__name__, repr(e))
