"""Self-checks of the physics. Run: python3 selftest.py  (prints PASS/FAIL per check, exit code 1 on failure)."""
import math, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import params
from core import Mission, load_motor, G, DT, qmat, qmul, qexp, qnorm, cross, ocv_cell

ok = True


def check(name, cond, info):
    global ok
    print(('PASS ' if cond else 'FAIL ') + name + ': ' + info)
    ok &= bool(cond)


def bare(mission='1B', **vover):
    V = dict(params.VEHICLE); V.update(vover)
    E = dict(params.ENV); E['wind'] = 0.0
    m = Mission(mission, V=V, E=E, seed=1)
    m.constrained = False
    return m


def integrate(m, u, t_end, vane=(0, 0, 0, 0)):
    """Physics only (no flight software): same equations as Mission.step."""
    for _ in range(int(round(t_end / DT))):
        m.actuators(list(vane), [0.0] * 4, u)
        Fw, Mb, R, vb = m.forces()
        for i in range(3):
            m.v[i] += (Fw[i] / m.m - (G if i == 2 else 0.0)) * DT
            m.p[i] += m.v[i] * DT
        w = m.w; I = m.I
        gyro = cross(w, (I[0] * w[0], I[1] * w[1], I[2] * w[2]))
        for i in range(3):
            m.w[i] += (Mb[i] - gyro[i]) / I[i] * DT
        m.q = qnorm(qmul(m.q, qexp(m.w[0] * DT, m.w[1] * DT, m.w[2] * DT)))
        m.t += DT
    return m


# 1. free fall (no drag, fan off) matches g
noaero = dict(k_ax_up=0, k_ax_dn=0, cna_nose=0, cd_cross=0)
m = bare(**noaero); m.p = [0, 0, 100.0]; m.v = [0, 0, 0]; m.q = (1, 0, 0, 0)
integrate(m, 0.0, 2.0)
check('free fall speed', abs(m.v[2] + G * 2.0) < 0.01, 'v(2 s) = %.4f m/s, expected %.4f' % (m.v[2], -2 * G))
check('free fall drop', abs((100 - m.p[2]) - 0.5 * G * 4) < 0.06, 'drop %.3f m, expected %.3f' % (100 - m.p[2], 0.5 * G * 4))
# 2. energy conserved in drag-free ballistic flight
m = bare(**noaero); m.p = [0, 0, 10.0]; m.v = [3.0, 0, 15.0]; m.q = (1, 0, 0, 0)
e0 = 0.5 * (3 ** 2 + 15 ** 2) + G * 10
integrate(m, 0.0, 2.5)
e1 = 0.5 * sum(x * x for x in m.v) + G * m.p[2]
check('energy (no drag)', abs(e1 - e0) / e0 < 0.005, 'specific energy %.3f -> %.3f J/kg' % (e0, e1))
# 3. hover: thrust command m g / Tmax gives ~zero vertical acceleration
m = bare(**noaero); m.p = [0, 0, 10.0]; m.q = (1, 0, 0, 0)
Tmax = m.V['T_inst'] * (m.Vbat / m.V['V_ref']) ** 2
u = m.m * G / Tmax
for _ in range(3):        # iterate: battery sag lowers Tmax
    integrate(m, u, 0.6); m.v = [0, 0, 0]
    Tmax = m.V['T_inst'] * (m.Vbat / m.V['V_ref']) ** 2; u = m.m * G / Tmax
z0 = m.p[2]; integrate(m, u, 1.0)
check('hover thrust = weight', abs(m.v[2]) < 0.15, 'vz after 1 s at u=%.3f: %.3f m/s, T=%.2f N, W=%.2f N' % (u, m.v[2], m.T_fan, m.m * G))
check('hover current vs PLAN (28 A at 0.93 kg)', 22 < m.I_bat < 36, 'I=%.1f A at %.3f kg, V=%.2f V' % (m.I_bat, m.m, m.Vbat))
# 4. torque-free rotation conserves angular momentum
m = bare(**noaero); m.w = [0.5, 0.2, 3.0]; I = m.I
L0 = [I[i] * m.w[i] for i in range(3)]; R0 = qmat(m.q); L0w = [sum(R0[i][j] * L0[j] for j in range(3)) for i in range(3)]
m.p = [0, 0, 100]; m.v = [0, 0, 0]
integrate(m, 0.0, 1.0)
R1 = qmat(m.q); L1 = [I[i] * m.w[i] for i in range(3)]; L1w = [sum(R1[i][j] * L1[j] for j in range(3)) for i in range(3)]
err = math.sqrt(sum((a - b) ** 2 for a, b in zip(L0w, L1w))) / math.sqrt(sum(a * a for a in L0w))
check('angular momentum (torque-free, 3 rad/s spin, 1 s)', err < 0.03, 'relative change %.4f (explicit Euler at 200 Hz)' % err)
# 5. motor files: total impulse vs published class
for name, lo, hi in (('Klima_D9', 17, 22), ('Klima_B4', 4.5, 5.5), ('Estes_D12', 16, 21)):
    mo = load_motor(name)
    check('impulse ' + name, lo <= mo[4] <= hi, '%.2f N s from the thrustcurve.org file, burn %.2f s' % (mo[4], mo[0][-1]))
# 6. vane and grid-fin force against the plan's hand numbers
V = params.VEHICLE
qe = m.m * G / (2 * V['A_fan'])
pair = 2 * qe * V['A_vane'] * V['cla_vane'] * 15 * params.D2R
check('vane pair force at hover, 15 deg', 1.5 < pair < 3.5, '%.2f N (PLAN 1.5: 2.7 N with 1,850 Pa; here q_e = %.0f Pa from T/2A)' % (pair, qe))
finpair = 2 * 0.5 * 1.225 * 20 ** 2 * V['A_fin'] * V['clmax_fin']
check('grid-fin pair at 20 m/s (plan 0.59 N)', abs(finpair - 0.59) < 0.05, '%.3f N at full deflection' % finpair)
# 7. battery open-circuit voltage
check('battery OCV full/empty', abs(ocv_cell(1.0) - 4.2) < 1e-9 and abs(ocv_cell(0.0) - 3.3) < 1e-9, '4.20 / 3.30 V per cell')
print('ALL PASS' if ok else 'SOME CHECKS FAILED')
sys.exit(0 if ok else 1)
