"""6-DOF mission simulator for the 1A (solid booster + EDF Hopper) and 1B (Hopper only) tower catch.

World frame: x east, y away from the tower (+y = toward the pad), z up; origin = centre of the tower base board.
Body frame: z along the vehicle axis (nose up), x along the catch pins. Quaternion (w, x, y, z), body -> world.
Plain floats on purpose (fast enough in CPython, easy to port to a Lua script / C loop).
"""
import math, random, os
from collections import deque
from params import D2R, VEHICLE, ENV, SENSORS, TOWER, FSW, MOTOR_FILES

G = 9.80665
DT = 0.005
HERE = os.path.dirname(os.path.abspath(__file__))
MOTOR_DIR = os.path.join(os.path.dirname(HERE), 'motors')
OUTCOMES = ['CATCH', 'ABORT_SAFE', 'FAIL_MISSED_PINS', 'FAIL_EARLY_CLOSE', 'FAIL_TOO_FAST', 'FAIL_TILT', 'FAIL_YAW',
            'FAIL_ARM_STRIKE', 'FAIL_TOWER_STRIKE', 'FAIL_CRASH', 'FAIL_TIMEOUT']


# ---------------------------------------------------------------- small math
def qmul(a, b):
    aw, ax, ay, az = a; bw, bx, by, bz = b
    return (aw * bw - ax * bx - ay * by - az * bz, aw * bx + ax * bw + ay * bz - az * by,
            aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw)


def qnorm(q):
    n = math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3])
    return (q[0] / n, q[1] / n, q[2] / n, q[3] / n)


def qexp(rx, ry, rz):
    """Quaternion of rotation vector r."""
    a = math.sqrt(rx * rx + ry * ry + rz * rz)
    if a < 1e-12:
        return (1.0, 0.5 * rx, 0.5 * ry, 0.5 * rz)
    s = math.sin(0.5 * a) / a
    return (math.cos(0.5 * a), rx * s, ry * s, rz * s)


def qmat(q):
    w, x, y, z = q
    return ((1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)),
            (2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)),
            (2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)))


def mv(R, v):
    return (R[0][0] * v[0] + R[0][1] * v[1] + R[0][2] * v[2], R[1][0] * v[0] + R[1][1] * v[1] + R[1][2] * v[2],
            R[2][0] * v[0] + R[2][1] * v[1] + R[2][2] * v[2])


def mtv(R, v):
    return (R[0][0] * v[0] + R[1][0] * v[1] + R[2][0] * v[2], R[0][1] * v[0] + R[1][1] * v[1] + R[2][1] * v[2],
            R[0][2] * v[0] + R[1][2] * v[1] + R[2][2] * v[2])


def cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def clamp(x, lo, hi):
    return lo if x < lo else hi if x > hi else x


def inv3(m):
    a, b, c = m[0]; d, e, f = m[1]; g, h, i = m[2]
    A = e * i - f * h; B = -(d * i - f * g); C = d * h - e * g
    det = a * A + b * B + c * C
    if abs(det) < 1e-18:
        return None
    k = 1.0 / det
    return ((A * k, -(b * i - c * h) * k, (b * f - c * e) * k),
            (B * k, (a * i - c * g) * k, -(a * f - c * d) * k),
            (C * k, -(a * h - b * g) * k, (a * e - b * d) * k))


# ---------------------------------------------------------------- motors
_MOTOR_CACHE = {}


def load_motor(name):
    """RASP .eng file -> (times, thrusts, prop_mass, total_mass). Curves from thrustcurve.org."""
    if name in _MOTOR_CACHE:
        return _MOTOR_CACHE[name]
    ts, fs, hdr = [0.0], [0.0], None
    for line in open(os.path.join(MOTOR_DIR, MOTOR_FILES[name])):
        line = line.strip()
        if not line or line.startswith(';'):
            continue
        parts = line.split()
        if hdr is None:
            hdr = parts; continue
        ts.append(float(parts[0])); fs.append(float(parts[1]))
    if fs[-1] != 0.0:
        ts.append(ts[-1] + 0.01); fs.append(0.0)
    imp = sum(0.5 * (fs[i] + fs[i + 1]) * (ts[i + 1] - ts[i]) for i in range(len(ts) - 1))
    m = (ts, fs, float(hdr[4]), float(hdr[5]), imp)
    _MOTOR_CACHE[name] = m
    return m


def motor_thrust(m, t):
    ts, fs = m[0], m[1]
    if t <= 0 or t >= ts[-1]:
        return 0.0
    lo, hi = 0, len(ts) - 1
    while hi - lo > 1:
        mid = (lo + hi) // 2
        if ts[mid] <= t: lo = mid
        else: hi = mid
    return fs[lo] + (fs[hi] - fs[lo]) * (t - ts[lo]) / (ts[hi] - ts[lo])


OCV = ((0.0, 3.30), (0.1, 3.60), (0.2, 3.70), (0.4, 3.77), (0.6, 3.85), (0.8, 3.97), (0.9, 4.08), (1.0, 4.20))


def ocv_cell(soc):
    soc = clamp(soc, 0.0, 1.0)
    for i in range(len(OCV) - 1):
        if soc <= OCV[i + 1][0]:
            s0, v0 = OCV[i]; s1, v1 = OCV[i + 1]
            return v0 + (v1 - v0) * (soc - s0) / (s1 - s0)
    return 4.2


# ---------------------------------------------------------------- 1-D Kalman filter (position, velocity)
class KF1:
    __slots__ = ('p', 'v', 'P00', 'P01', 'P11', 'q')

    def __init__(self, p, v=0.0, sp=0.05, sv=0.05, qa=0.5):
        self.p, self.v = p, v
        self.P00, self.P01, self.P11 = sp * sp, 0.0, sv * sv
        self.q = qa * qa

    def predict(self, a, dt):
        self.p += self.v * dt + 0.5 * a * dt * dt
        self.v += a * dt
        q = self.q
        P00 = self.P00 + dt * (2 * self.P01 + dt * self.P11) + q * dt ** 4 / 4
        P01 = self.P01 + dt * self.P11 + q * dt ** 3 / 2
        self.P11 += q * dt * dt
        self.P00, self.P01 = P00, P01

    def upd_p(self, z, s):
        S = self.P00 + s * s
        k0, k1 = self.P00 / S, self.P01 / S
        r = z - self.p
        self.p += k0 * r; self.v += k1 * r
        P00, P01, P11 = self.P00, self.P01, self.P11
        self.P00 = (1 - k0) * P00; self.P01 = (1 - k0) * P01; self.P11 = P11 - k1 * P01

    def upd_v(self, z, s):
        S = self.P11 + s * s
        k0, k1 = self.P01 / S, self.P11 / S
        r = z - self.v
        self.p += k0 * r; self.v += k1 * r
        P00, P01, P11 = self.P00, self.P01, self.P11
        self.P00 = P00 - k0 * P01; self.P01 = (1 - k1) * P01; self.P11 = (1 - k1) * P11


# ---------------------------------------------------------------- the mission
class Mission:
    def __init__(self, mission='1B', V=None, E=None, S=None, T=None, F=None, seed=0, log=False, t_max=None):
        self.mission = mission
        self.V = dict(VEHICLE) if V is None else V
        self.E = dict(ENV) if E is None else E
        self.S = dict(SENSORS) if S is None else S
        self.T = dict(TOWER) if T is None else T
        self.F = dict(FSW) if F is None else F
        self.rng = random.Random(seed)
        self.log = [] if log else None
        self.t_max = t_max or (100.0 if mission == '1B' else 160.0)
        self._setup()

    # -------------------------------------------------------- setup
    def _setup(self):
        V, S, T, F, rng = self.V, self.S, self.T, self.F, self.rng
        g = rng.gauss
        self.t = 0.0
        self.outcome = None; self.detail = ''
        self.A = (self.mission == '1A')
        self.attached = self.A
        self.t_ign = 4.0 if self.A else None
        self.motor = load_motor(V['motor']) if self.A else None
        if self.A:
            F['burn_timer'] = self.motor[0][-1] + 0.3
        # mass properties (truth) and nominal (what the flight software believes)
        self._mass_props()
        self.m_nom = VEHICLE['m_hop'] + ((VEHICLE['m_boost'] + (self.motor[3] if self.A else 0)) if self.A else 0)
        self.I_nom = (VEHICLE['Ixx_hop'], VEHICLE['Ixx_hop'], VEHICLE['Izz_hop'])
        # initial state
        if self.A:
            self.pad = (0.0, 10.0)
            z_cg = V['len_boost'] + (self.zcg - 0.0)          # booster bottom on the ground
        else:
            self.pad = (0.0, 1.0)
            z_cg = 0.52 - (V['z_pin'] - self.zcg)              # pins hang in the stand cradles at z 520 mm
        self.p = [self.pad[0], self.pad[1], z_cg]
        self.v = [0.0, 0.0, 0.0]
        yaw0 = g(0, 3 * D2R if not self.A else 8 * D2R)
        tilt0 = g(0, 0.3 * D2R) if not self.A else g(0, 1.0 * D2R)
        tdir = rng.uniform(0, 2 * math.pi)
        self.q = qnorm(qmul(qexp(0, 0, yaw0), qexp(tilt0 * math.cos(tdir), tilt0 * math.sin(tdir), 0)))
        self.w = [0.0, 0.0, 0.0]
        self.z0 = z_cg
        self.constrained = True                                # on the rod / in the stand
        self.T_fan = 0.0; self.omega_fan = 0.0; self.u = 0.0
        self.soc = V['soc0']; self.Vbat = V['cells'] * ocv_cell(self.soc); self.I_bat = 0.0; self.Ah = 0.0
        self.vane = [0.0] * 4; self.fin = [0.0] * 4; self.fin_dep = 0.0; self.fin_cmd_dep = 0.0
        nl = max(1, int(round(V['servo_lat'] / DT)))
        self.vane_q = deque([[0.0] * 4] * nl, maxlen=nl)
        self.fin_q = deque([[0.0] * 4] * nl, maxlen=nl)
        self.acc_true = (0.0, 0.0, 0.0)
        # wind
        self.gust = [0.0, 0.0, 0.0]
        # sensors
        self.gb = (g(0, S['gyro_bias']), g(0, S['gyro_bias']), g(0, S['gyro_bias']))
        self.ab = (g(0, S['acc_bias']), g(0, S['acc_bias']), g(0, S['acc_bias']))
        self.cbias = g(0, S['compass_bias'])
        self.gps_err = [g(0, S['gps_gm_sigma']), g(0, S['gps_gm_sigma'])]
        self.baro_drift = 0.0
        self.cam_hist = deque(maxlen=40)                       # past true positions, for tower-camera latency
        # estimator
        s0 = S['pos0_sigma'] if not self.A else 0.05
        self.q_est = self.q
        self.kf = [KF1(self.p[i] + g(0, s0), 0.0, s0, 0.05, 2 * S['acc_sigma'] + 0.3) for i in range(3)]
        self.last = {}
        # flight software
        self.phase = 'PAD'; self.t_phase = 0.0; self.retries = F['retries']
        self.int_v = [0.0, 0.0, 0.0]; self.int_w = [0.0, 0.0, 0.0]
        self.p_t = list(self.p); self.v_ff = [0.0, 0.0, 0.0]
        self.yaw_t = 0.0
        self.settle = 0.0; self.t_launch = None; self.t_ign = 4.0 if self.A else None
        self.z_desc = None; self.land_timer = 0.0; self.sep_cmd_t = None
        self.fly_mode = 'pos'                                  # 'pos' | 'att' (boost/coast) | 'brake' | 'fall'
        self.u_direct = 0.0
        # tower
        self.arm_theta = T['open_deg'] * D2R; self.close_t = None; self.arms_closed = False
        self.tof_t = 0.0; self.det_low = 0.0; self.det_up = 0.0; self.det_both = 0.0
        self.tof_last = (None, None)
        self.arm_ok = None; self.pins_below = False
        self.radio_q = deque(maxlen=max(1, int(T['radio_lat'] / DT)))
        # booster
        self.bst = None; self.sep_t = None
        self.stats = dict(max_tilt=0.0, rod_exit_v=None, sep_alt=None, sep_v=None, apogee=0.0, burnout_alt=None,
                          burnout_v=None, max_fall_v=0.0, booster=None, recontact=False, min_sep_gap=None,
                          catch_dx=None, catch_dy=None, catch_yaw=None, catch_vz=None, catch_tilt=None,
                          min_vane_margin=1.0, sat_time=0.0, battery_min_V=99.0, t_end=0.0, retries_used=0,
                          abort_reason='', max_boost_tilt=0.0, boost_sat_time=0.0, boost_vane_peak_deg=0.0, sep_clear_t=None)

    def _mass_props(self):
        V = self.V
        mh, zh = V['m_hop'], V['zcg_hop']
        if self.attached:
            mot = self.motor
            burned = 0.0
            if self.t_ign is not None and self.t > self.t_ign:
                burned = min(1.0, (self.t - self.t_ign) / mot[0][-1])
            mm = mot[3] - mot[2] * burned
            mb = V['m_boost'] + mm
            zb = (V['m_boost'] * V['z_boost_cg'] + mm * V['z_motor']) / mb
            m = mh + mb
            zc = (mh * zh + mb * zb) / m
            Ib = V['m_boost'] * V['len_boost'] ** 2 / 12
            Ixx = V['Ixx_hop'] + mh * (zh - zc) ** 2 + Ib + mb * (zb - zc) ** 2
            self.m, self.zcg, self.I = m, zc, (Ixx, Ixx, V['Izz_hop'] + 0.0002)
        else:
            self.m, self.zcg, self.I = mh, zh, (V['Ixx_hop'], V['Ixx_hop'], V['Izz_hop'])

    # -------------------------------------------------------- environment
    def wind_at(self, z):
        E = self.E
        W = E['wind'] * (max(z, 0.5) / 10.0) ** E['shear_exp'] if E['wind'] > 0 else 0.0
        return (W * math.cos(E['wind_dir']) + self.gust[0], W * math.sin(E['wind_dir']) + self.gust[1], self.gust[2])

    def step_gust(self):
        E = self.E
        sig = E['gust_frac'] * E['wind']
        a = DT / E['gust_tau']
        k = math.sqrt(2 * a)
        g = self.rng.gauss
        self.gust[0] += -a * self.gust[0] + k * sig * g(0, 1)
        self.gust[1] += -a * self.gust[1] + k * sig * g(0, 1)
        self.gust[2] += -a * self.gust[2] + k * 0.5 * sig * g(0, 1)

    # -------------------------------------------------------- physics: forces and moments
    def forces(self):
        V, E = self.V, self.E
        R = qmat(self.q)
        zc = self.zcg
        wind = self.wind_at(self.p[2])
        vrel_w = (self.v[0] - wind[0], self.v[1] - wind[1], self.v[2] - wind[2])
        vb = mtv(R, vrel_w)
        w = self.w
        Fb = [0.0, 0.0, 0.0]; Mb = [0.0, 0.0, 0.0]

        def add(f, r):
            Fb[0] += f[0]; Fb[1] += f[1]; Fb[2] += f[2]
            m = cross(r, f)
            Mb[0] += m[0]; Mb[1] += m[1]; Mb[2] += m[2]

        rho = E['rho']
        T = self.T_fan * (V['cage_factor'] if self.attached else 1.0)
        # EDF: momentum drag in axial inflow, uncertain change in fast descent
        mdot = math.sqrt(max(T, 0.0) * rho * V['A_fan'])
        ve = T / mdot if mdot > 1e-6 else 1.0
        va = vb[2]
        if va > 0:
            Teff = max(0.0, T - mdot * va * V.get('ram', 1.0))   # fan momentum (ram) drag in axial inflow
        else:
            Teff = T * (1.0 + V['desc_thrust_c'] * min(1.0, -va / max(ve, 1.0)))
        add((0.0, 0.0, Teff), (V['cg_lat'], 0.0, 0.0))
        # exhaust vanes: lift from exhaust dynamic pressure q_e = T / (2 A)
        qe = T / (2 * V['A_fan'])
        zv = V['z_vane'] - zc; rv = V['r_vane']
        cl_a, stall = V['cla_vane'] * V['vane_eff'], V['vane_stall']
        for i in range(4):
            d = self.vane[i] + V['vane_trim']
            dd = d if abs(d) < stall else math.copysign(stall * 0.7, d)
            L = qe * V['A_vane'] * cl_a * dd
            ca, sa = ((1, 0), (0, 1), (-1, 0), (0, -1))[i]
            add((-sa * L, ca * L, 0.0), (rv * ca, rv * sa, zv))
        # grid fins (only when deployed)
        if self.fin_dep > 0.01:
            zf = V['z_fin'] - zc; rf = V['r_fin']
            s2 = 0.7071067811865476
            for i in range(4):
                ca, sa = ((s2, s2), (-s2, s2), (-s2, -s2), (s2, -s2))[i]
                r = (rf * ca, rf * sa, zf)
                wr = cross(w, r)
                ux, uy, uz = -(vb[0] + wr[0]), -(vb[1] + wr[1]), -(vb[2] + wr[2])
                wt = -sa * ux + ca * uy
                umag = math.sqrt(ux * ux + uy * uy + uz * uz)
                if umag < 0.3:
                    continue
                q = 0.5 * rho * umag * umag * V['A_fin'] * self.fin_dep
                fd = q * V['cd_fin']
                f = [fd * ux / umag, fd * uy / umag, fd * uz / umag]
                if uz > 0.3:                                     # flow through the lattice from below
                    alpha = math.atan2(wt, uz) + self.fin[i]
                    cl = clamp(V['cla_fin'] * alpha, -V['clmax_fin'], V['clmax_fin'])
                    if abs(alpha) > 0.6:
                        cl *= 0.6
                    L = q * cl * V['fin_eff']
                    f[0] += -sa * L; f[1] += ca * L
                add(tuple(f), r)
        # body aero
        vl2 = vb[0] * vb[0] + vb[1] * vb[1]
        vtot = math.sqrt(vl2 + va * va)
        if self.attached:
            k_ax = V['k_ax_up'] + V['k_ax_boost']
            add((0.0, 0.0, -k_ax * va * abs(va)), (0.0, 0.0, 0.0))
            c = 0.5 * rho * V['A_ref'] * V['cna_stack'] * vtot
            add((-c * vb[0], -c * vb[1], 0.0), (0.0, 0.0, V['z_cp_stack'] - zc))
        else:
            k_ax = V['k_ax_up'] if va > 0 else V['k_ax_dn']
            add((0.0, 0.0, -k_ax * va * abs(va)), (0.0, 0.0, 0.0))
            c = 0.5 * rho * V['A_ref'] * V['cna_nose'] * vtot
            zcp = V['z_cp_nose'] if va >= 0 else V['z_cp_tail']
            add((-c * vb[0], -c * vb[1], 0.0), (0.0, 0.0, zcp - zc))
        vl = math.sqrt(vl2)
        cc = 0.5 * rho * V['cd_cross'] * V['side_area'] * vl
        add((-cc * vb[0], -cc * vb[1], 0.0), (0.0, 0.0, V['z_centroid'] - zc))
        add((-mdot * vb[0], -mdot * vb[1], 0.0), (0.0, 0.0, V['z_intake'] - zc))     # intake ram drag
        # solid motor
        if self.attached and self.t_ign is not None:
            Ts = motor_thrust(self.motor, self.t - self.t_ign) * V['imp_scale']
            if Ts > 0:
                a, d = V['misalign'], V['misalign_dir']
                add((Ts * math.sin(a) * math.cos(d), Ts * math.sin(a) * math.sin(d), Ts * math.cos(a)),
                    (0.0, 0.0, V['z_motor'] - zc))
            self.Ts = Ts
        else:
            self.Ts = 0.0
        # fan gyroscopic moment, spool reaction, swirl
        H = V['I_rotor'] * self.omega_fan
        Mb[0] += -w[1] * H; Mb[1] += w[0] * H
        Mb[2] += V['swirl'] * T - V['I_rotor'] * self.domega
        if self.bst is not None and self.t - self.sep_t < 0.25:
            Fb[2] += V['push_sep'] * 0.0                        # reaction of the exhaust push is inside the fan thrust
        Fw = mv(R, Fb)
        return Fw, Mb, R, vb

    # -------------------------------------------------------- actuators and power
    def actuators(self, vane_cmd, fin_cmd, u_cmd):
        V = self.V
        self.vane_q.append(vane_cmd); self.fin_q.append(fin_cmd)
        vc, fc = self.vane_q[0], self.fin_q[0]
        rate = (60 * D2R / V['servo_s60']) * DT
        db = V['servo_db']
        for i in range(4):
            e = clamp(vc[i], -V['vane_max'], V['vane_max']) - self.vane[i]
            if abs(e) > db:
                self.vane[i] += clamp(e, -rate, rate)
            e = clamp(fc[i], -V['fin_max'], V['fin_max']) - self.fin[i]
            if abs(e) > db:
                self.fin[i] += clamp(e, -rate * 1.1, rate * 1.1)
        self.fin_dep = clamp(self.fin_dep + (DT / V['fin_deploy_time']) * (1 if self.fin_cmd_dep else -1), 0.0, 1.0)
        # fan: thrust command -> first-order spool, max thrust from battery voltage
        u_cmd = clamp(u_cmd, 0.0, 1.0)
        Tmax = V['T_inst'] * (self.Vbat / V['V_ref']) ** 2
        Tc = u_cmd * Tmax
        tau = V['tau_up'] if Tc > self.T_fan else V['tau_dn']
        self.T_fan += (Tc - self.T_fan) * DT / tau
        om = V['omega_fan_max'] * math.sqrt(max(self.T_fan, 0.0) / V['T_inst'])
        self.domega = (om - self.omega_fan) / DT
        self.omega_fan = om
        # battery
        Tbare = self.T_fan / 0.8 / G
        P = V['P_coef'] * Tbare ** 1.5 + 6.0
        E = V['cells'] * ocv_cell(self.soc)
        Rr = V['R_int']
        disc = E * E - 4 * Rr * P
        I = (E - math.sqrt(disc)) / (2 * Rr) if disc > 0 else E / (2 * Rr)
        self.I_bat = I; self.Vbat = E - I * Rr
        self.Ah += I * DT / 3600; self.soc = V['soc0'] - self.Ah / V['cap_Ah']
        if self.Vbat < self.stats['battery_min_V']:
            self.stats['battery_min_V'] = self.Vbat

    # -------------------------------------------------------- sensors + estimator
    def estimate(self):
        S, V = self.S, self.V
        g = self.rng.gauss
        R = qmat(self.q)
        # IMU
        wm = (self.w[0] + self.gb[0] + g(0, S['gyro_sigma']), self.w[1] + self.gb[1] + g(0, S['gyro_sigma']),
              self.w[2] + self.gb[2] + g(0, S['gyro_sigma']))
        a = self.acc_true
        fb = mtv(R, (a[0], a[1], a[2] + G))
        fm = (fb[0] + self.ab[0] + g(0, S['acc_sigma']), fb[1] + self.ab[1] + g(0, S['acc_sigma']),
              fb[2] + self.ab[2] + g(0, S['acc_sigma']))
        self.wm, self.fm = wm, fm
        self.q_est = qnorm(qmul(self.q_est, qexp(wm[0] * DT, wm[1] * DT, wm[2] * DT)))
        # EKF-lite attitude aiding at 10 Hz: tilt reference (accel/velocity fusion) + compass yaw with bias
        tick10 = int(self.t / 0.1) != int((self.t - DT) / 0.1)
        if tick10:
            hi_g = abs(fm[2]) > 1.5 * G
            sa = S['att_ref_sigma']
            qref = qmul(qexp(0, 0, self.cbias + g(0, S['compass_sigma'])),
                        qmul(self.q, qexp(g(0, sa), g(0, sa), 0)))
            qe = qmul(qref, (self.q_est[0], -self.q_est[1], -self.q_est[2], -self.q_est[3]))
            if qe[0] < 0:
                qe = (-qe[0], -qe[1], -qe[2], -qe[3])
            kt = 0.0 if hi_g else 0.15
            self.q_est = qnorm(qmul(qexp(2 * qe[1] * kt, 2 * qe[2] * kt, 2 * qe[3] * 0.08), self.q_est))
        Re = qmat(self.q_est)
        aw = mv(Re, fm)
        aw = (aw[0], aw[1], aw[2] - G)
        kf = self.kf
        for i in range(3):
            kf[i].predict(aw[i], DT)
        if self.constrained:                                   # on the rod/stand: zero-velocity update
            for i in range(3):
                kf[i].upd_v(0.0, 0.02)
        cfg = S['config']
        hgt = self.p[2] - (V['zcg_hop'] if not self.attached else self.zcg + V['len_boost'])   # vehicle bottom height
        h_axis = self.p[2]
        tick = lambda hz: int(self.t * hz) != int((self.t - DT) * hz)
        outdoor = self.A
        # GPS (outdoors only) 10 Hz, Gauss-Markov error
        if tick(10):
            k = 0.1 / S['gps_gm_tau']
            for i in range(2):
                self.gps_err[i] += -k * self.gps_err[i] + math.sqrt(2 * k) * S['gps_gm_sigma'] * g(0, 1)
        use_gps = outdoor and (cfg in ('gps', 'flow') or (cfg == 'uwb' and self._range_tower() > S['uwb_range']))
        if use_gps and tick(10):
            for i in range(2):
                kf[i].upd_p(self.p[i] + self.gps_err[i] + g(0, S['gps_sigma']), math.hypot(S['gps_gm_sigma'], S['gps_sigma']))
                kf[i].upd_v(self.v[i] + g(0, S['gps_vsigma']), S['gps_vsigma'])
        # barometer 25 Hz
        if tick(25):
            self.baro_drift += S['baro_drift'] * math.sqrt(0.04) * g(0, 1)
            kf[2].upd_p(h_axis + self.baro_drift + g(0, S['baro_sigma']), max(S['baro_sigma'], 0.1) * 1.5)
        # downward range (MTF-01 class) 50 Hz: height of the vehicle bottom above the ground / board
        lidar_ok = hgt < S['lidar_max']
        if lidar_ok and tick(50) and not self.constrained:
            z = hgt + g(0, S['lidar_sigma'] + 0.01 * hgt)
            kf[2].upd_p(z + (h_axis - hgt), S['lidar_sigma'] + 0.01 * hgt + 0.01)
        # optical flow 25 Hz (needs range < 4 m)
        if cfg in ('flow', 'uwb') and hgt < S['flow_max_h'] and hgt > 0.08 and tick(25) and not self.constrained:
            sg = S['flow_sigma'] * (1 + hgt)
            for i in range(2):
                kf[i].upd_v(self.v[i] * (1 + S['flow_scale']) + g(0, sg), sg)
        # UWB local positioning 10 Hz
        if cfg == 'uwb' and self._range_tower() <= S['uwb_range'] and tick(10):
            kf[0].upd_p(self.p[0] + g(0, S['uwb_sigma']), S['uwb_sigma'])
            kf[1].upd_p(self.p[1] + g(0, S['uwb_sigma']), S['uwb_sigma'])
            kf[2].upd_p(self.p[2] + g(0, S['uwb_zsigma']), S['uwb_zsigma'])
        # optional: tower sends its lower VL53L1X range by radio (ESP-NOW); body front -> y of the axis
        if S.get('tower_fix') and getattr(self, 'tof_low', None) is not None and tick(50):
            r = self.tof_low
            if 0.02 < r < 0.35:
                kf[1].upd_p(self.T['s_low'][1] + r + V['r_body'], 0.010)
            self.tof_low = None
        # optional: tower camera (OpenMV / Pixy2 class) sees a marker on the Hopper and radios x, y (tower_fix=2)
        if S.get('tower_fix') == 2 and tick(30):
            self.cam_hist.append(self.p)
            lag = int(S['cam_latency'] * 30)
            if len(self.cam_hist) > lag:
                pp = self.cam_hist[-1 - lag]
                rr = math.hypot(pp[0], pp[1] - self.T['s_low'][1])
                if rr < S['cam_range'] and abs(pp[2] - self.T['z_arm']) < 1.0 and self.rng.random() > 0.05:
                    sg = S['cam_sigma'] * (1 + rr)
                    kf[0].upd_p(pp[0] + g(0, sg), sg)
                    kf[1].upd_p(pp[1] + g(0, sg), sg)
        self.pe = (kf[0].p, kf[1].p, kf[2].p); self.ve = (kf[0].v, kf[1].v, kf[2].v)

    def _range_tower(self):
        return math.sqrt(self.p[0] ** 2 + (self.p[1] - 0.1) ** 2 + self.p[2] ** 2)

    # -------------------------------------------------------- flight software
    def set_phase(self, ph):
        self.phase = ph; self.t_phase = 0.0; self.settle = 0.0
        if self.log is not None:
            self.log_events.append((self.t, ph))

    def z_app(self):
        """CG height for 'pins h_above above the arm pads'."""
        return self.T['arm_top'] + self.F['h_above'] - (self.V['z_pin'] - VEHICLE['zcg_hop'])

    def pin_z_est(self):
        return self.pe[2] + (self.V['z_pin'] - VEHICLE['zcg_hop'])

    def guidance(self):
        F, T = self.F, self.T
        ph = self.phase
        pe, ve = self.pe, self.ve
        cx, cy = T['catch_x'], T['catch_y']
        za = self.z_app()
        e_xy = math.hypot(self.p_t[0] - pe[0], self.p_t[1] - pe[1]) if ph not in ('BOOST', 'COAST', 'RAIL', 'PRESPIN') else 0
        v_xy = math.hypot(ve[0], ve[1])
        R = qmat(self.q_est)
        tilt = math.acos(clamp(R[2][2], -1, 1))
        # gates use tilt relative to the slow wind-trim tilt (2 s average), so a steady lean into the wind is not an abort
        dtg = self.t - getattr(self, '_tg', self.t); self._tg = self.t
        a = min(1.0, dtg / F.get('tilt_trim_tau', 2.0))
        mx, my = getattr(self, '_trim', (R[0][2], R[1][2]))
        self._trim = (mx + a * (R[0][2] - mx), my + a * (R[1][2] - my))
        if F.get('tilt_rel', 1):
            tilt = math.asin(clamp(math.hypot(R[0][2] - self._trim[0], R[1][2] - self._trim[1]), 0, 1))
        yaw_err = abs(self._yaw_err())
        self.vlim_xy, self.vup, self.vdn, self.tilt_lim = F['v_max_xy'], 1.0, 1.0, F['tilt_max']
        self.v_ff = [0.0, 0.0, 0.0]
        self.fly_mode = 'pos'
        tp = self.t_phase
        near = math.hypot(pe[0] - cx, pe[1] - cy) < 0.8
        if near:
            self.tilt_lim = F['tilt_near']; self.vlim_xy = F['v_near']
        # ---- 1A front end
        if ph == 'RAIL':
            self.fly_mode = 'att'; self.u_direct = 0.0
            if self.t > 1.0: self.set_phase('PRESPIN')
            return
        if ph == 'PRESPIN':
            self.fly_mode = 'att'; self.u_direct = F['u_prespin'] * min(1.0, tp / 1.0)
            # launch detect: 1.2 g (B4 + fan at prespin is only about 1.35 g, so the old 1.5 g never fired) or climbing > 1 m/s
            if (self.fm[2] > F.get('launch_g', 1.2) * G or self.ve[2] > 1.0) and self.t > self.t_ign:
                self.t_launch = self.t; self.set_phase('BOOST')
            return
        if ph == 'BOOST':
            self.fly_mode = 'att'; self.u_direct = 1.0
            # burn-out = accel below 1.2 g after 80 % of the nominal burn time, or the timer (burn + 0.3 s)
            burnt = (tp > 0.8 * (F['burn_timer'] - 0.3) and self.fm[2] < 1.2 * G) or (self.t - self.t_launch > F['burn_timer'])
            self.settle = self.settle + DT if burnt else 0.0
            if self.settle > 0.1 or self.t - self.t_launch > F['burn_timer']:
                self.sep_cmd_t = self.t; self.set_phase('SEP')
            return
        if ph == 'SEP':
            self.fly_mode = 'att'; self.u_direct = 1.0
            if not self.attached and tp > 0.15:
                self.set_phase('COAST')
            return
        if ph == 'COAST':
            self.fly_mode = 'att'; self.u_direct = F['u_idle']
            if ve[2] < 0.0:
                self.fin_cmd_dep = 1
                self.set_phase('FALL' if F['descent'] == 'fall' else 'PDESC')
            return
        if ph == 'PDESC':                                  # powered descent at v_pdesc toward the offset point
            self.p_t = [cx, cy + F['d_off'] + 1.0, F['h_hover']]
            h = pe[2]
            self.vdn = F['v_pdesc'] if h > 10 else max(1.0, F['v_pdesc'] * (h - F['h_hover']) / 6.0)
            self.vlim_xy = 3.0
            if h < F['h_hover'] + 0.5 and abs(ve[2]) < 0.6:
                self.set_phase('RETURN')
            return
        if ph == 'FALL':
            self.fly_mode = 'fall'; self.u_direct = F['u_idle']
            self.p_t = [cx, cy + F['d_off'] + 1.0, F['h_hover']]
            vz = ve[2]
            a_av = VEHICLE['T_inst'] * (self.Vbat / VEHICLE['V_ref']) ** 2 / self.m_nom - G
            a_plan = max(0.5, F['brake_frac'] * a_av)
            if vz < 0 and pe[2] - F['h_stop'] <= vz * vz / (2 * a_plan) + abs(vz) * 0.2:
                self.set_phase('BRAKE')
            return
        if ph == 'BRAKE':
            self.fly_mode = 'brake'
            if ve[2] > -0.5 or pe[2] < F['h_stop'] - 1.0:
                self.p_t = [pe[0], pe[1], max(pe[2], F['h_stop'])]
                self.set_phase('RETURN')
            return
        if ph == 'RETURN':
            # come back ABOVE the tower top, 0.5 m further out, then let TRANSIT step down once the fix is local
            zr = max(za, F.get('z_return', 1.5))
            self.p_t = [cx, cy + F['d_off'] + 0.5, zr]
            self.vdn = 1.0
            if math.hypot(self.p_t[0] - pe[0], self.p_t[1] - pe[1]) < 0.15 and abs(zr - pe[2]) < 0.15:
                self.set_phase('TRANSIT')
            elif tp > 25:
                self._abort('return timeout')
            return
        # ---- 1B front end
        if ph == 'PAD':
            self.fly_mode = 'att'; self.u_direct = 0.0
            if self.t > 1.0: self.set_phase('SPINUP')
            return
        if ph == 'SPINUP':
            self.fly_mode = 'att'; self.u_direct = 0.40 * min(1.0, tp / 1.5)
            if tp > 1.6:
                self.p_t = [self.pe[0], self.pe[1], self.z0 + 0.3]; self.int_v = [0.0, 0.0, 0.3]
                self.set_phase('LIFT')
            return
        if ph == 'LIFT':
            self.vup = 0.5
            if pe[2] > self.z0 + 0.2:
                self.p_t = [self.p_t[0], self.p_t[1], za]; self.set_phase('CLIMB')
            return
        if ph == 'CLIMB':
            self.vup = 0.6
            if abs(za - pe[2]) < 0.1:
                self.set_phase('TRANSIT')
            return
        # ---- common approach (SPACEX-LESSONS 11-13: offset, hold, translate, gate, commit)
        if ph == 'TRANSIT':
            self.p_t = [cx, cy + F['d_off'], za]; self.vlim_xy = 0.5
            if e_xy < 0.05: self.set_phase('HOLD')
            return
        if ph == 'HOLD':
            self.p_t = [cx, cy + F['d_off'], za]
            ok = e_xy < 1.5 * F['gate_pos'] and v_xy < F['gate_vel'] and abs(za - pe[2]) < F.get('z_tol', 0.05)
            self.settle = self.settle + DT if ok else 0.0
            if self.settle > F['t_settle']:
                self.set_phase('TRANSLATE')
            elif tp > 10:
                self._abort('hold timeout')
            return
        if ph == 'TRANSLATE':
            if tp < DT * 1.5:
                self.ty = cy + F['d_off']
            vt = F['v_trans'] * min(1.0, (self.ty - cy) / 0.10 + 0.15)     # slow down over the last 10 cm
            self.ty = max(cy, self.ty - vt * DT)
            ty = self.ty
            self.p_t = [cx, ty, za]; self.v_ff = [0.0, -vt if ty > cy else 0.0, 0.0]
            # translate gate (SPACEX-LESSONS: abort criteria on every step): off the line or tilting -> back out
            if F.get('translate_abort', 1) and (abs(cx - pe[0]) > F['abort_pos'] or pe[1] < ty - F['abort_pos']
                                                or pe[1] < cy - F.get('abort_tower', 9.0)
                                                or tilt > 1.6 * F['gate_tilt']):
                self._abort('translate abort: x err %.3f, tilt %.1f' % (cx - pe[0], tilt / D2R)); return
            if ty <= cy: self.set_phase('GATE')
            return
        if ph == 'GATE':
            self.p_t = [cx, cy, za]
            ok = (e_xy < F['gate_pos'] and v_xy < F['gate_vel'] and tilt < F['gate_tilt'] and yaw_err < F['gate_yaw']
                  and abs(za - pe[2]) < F.get('z_tol', 0.05) and self.soc > 0.25)
            self.settle = self.settle + DT if ok else 0.0
            if self.settle > F['t_settle']:
                self.z_desc = za; self.set_phase('DESCEND')
            elif F.get('translate_abort', 1) and (e_xy > F['abort_pos'] or tilt > 1.6 * F['gate_tilt']
                                                  or pe[1] < cy - F.get('abort_tower', 9.0)):
                self._abort('gate abort: pos %.3f tilt %.1f' % (e_xy, tilt / D2R))
            elif tp > F['t_gate_max']:
                self._abort('gate not met: pos %.3f vel %.3f tilt %.1f yaw %.1f' % (e_xy, v_xy, tilt / D2R, yaw_err / D2R))
            return
        if ph == 'DESCEND':
            self.z_desc -= F['v_desc'] * DT
            self.p_t = [cx, cy, self.z_desc]; self.v_ff = [0.0, 0.0, -F['v_desc']]
            self.vdn = F['v_desc'] * 1.5
            pz = self.pin_z_est()
            committed = pz < T['s_up'][2] + F['commit_margin']
            if not committed and (e_xy > F['abort_pos'] or v_xy > F['abort_vel'] or tilt > 1.6 * F['gate_tilt']
                                  or pe[1] < cy - F.get('abort_tower', 9.0)):
                self._abort('descent abort: pos %.3f vel %.3f' % (e_xy, v_xy)); return
            # land detector (ArduPilot style): commanded well below where we are and not descending
            supported = (self.z_desc < pe[2] - 0.08) and ve[2] > -0.05
            self.land_timer = self.land_timer + DT if supported else 0.0
            if self.land_timer > 0.4:
                self.set_phase('LANDED'); return
            if pz < T['arm_top'] - 0.06 and not supported:
                self._abort('pins below the arms, no catch')
            return
        if ph == 'LANDED':
            self.fly_mode = 'att'; self.u_direct = 0.0
            return
        if ph == 'ABORT':
            # tried 22 Dec: 'back away first, then climb' gave more tower strikes in 3 m/s wind than climbing while backing away
            self.p_t = [self.abort_xy[0], self.abort_xy[1], 1.35]; self.vup = 0.8
            if pe[2] > 1.25:
                if self.retries > 0:
                    self.retries -= 1; self.stats['retries_used'] += 1
                    self.set_phase('TRANSIT')
                else:
                    self.set_phase('DIVERT')
            return
        if ph == 'DIVERT':
            sx, sy = (2.0, 1.5) if not self.A else (5.0, 8.0)
            self.p_t = [sx, sy, 1.35 if not self.A else 3.0]; self.vlim_xy = 1.0
            if math.hypot(sx - pe[0], sy - pe[1]) < 0.2:
                self.set_phase('SAFE_LAND')
            return
        if ph == 'SAFE_LAND':
            self.p_t = [self.p_t[0], self.p_t[1], -1.0]; self.vdn = 0.4
            return

    def _abort(self, why):
        if not self.stats['abort_reason']:
            self.stats['abort_reason'] = why
        self.abort_xy = (self.pe[0], max(self.pe[1], self.T['catch_y'] + 0.3))
        self.abort_z = self.pe[2] + 0.03
        self.set_phase('ABORT')

    def _yaw_err(self):
        R = qmat(self.q_est)
        yaw = math.atan2(R[1][0], R[0][0])
        e = (yaw - self.yaw_t + math.pi / 2) % math.pi - math.pi / 2     # pins are symmetric: 180 deg ambiguity
        return e

    def control(self):
        """Position -> velocity -> acceleration -> attitude -> rate -> torque -> vanes/fins. Returns commands."""
        F, V = self.F, VEHICLE
        pe, ve = self.pe, self.ve
        m = self.m_nom if self.attached else V['m_hop']
        Re = qmat(self.q_est)
        mode = self.fly_mode
        if mode in ('pos', 'brake', 'fall'):
            a_cmd = [0.0, 0.0, 0.0]
            for i in range(3):
                e = self.p_t[i] - pe[i]
                if i < 2:
                    vc = F['kp_pos'] * e + self.v_ff[i]
                else:
                    vc = clamp(F['kp_pos_z'] * e + self.v_ff[2], -self.vdn, self.vup)
                a_cmd[i] = vc
            vxy = math.hypot(a_cmd[0], a_cmd[1])
            if vxy > self.vlim_xy:
                a_cmd[0] *= self.vlim_xy / vxy; a_cmd[1] *= self.vlim_xy / vxy
            vcmd = list(a_cmd)
            for i in range(3):
                kp, ki = (F['kp_vel'], F['ki_vel']) if i < 2 else (F['kp_vel_z'], F['ki_vel_z'])
                ev = vcmd[i] - ve[i]
                self.int_v[i] = clamp(self.int_v[i] + ev * DT, -2.0, 2.0)
                a_cmd[i] = kp * ev + ki * self.int_v[i]
            if mode == 'brake':
                h = max(0.3, pe[2] - F['h_stop'])
                a_cmd[2] = ve[2] * ve[2] / (2 * h)            # constant-deceleration law a = v^2 / 2h
                a_cmd[0] *= 0.3; a_cmd[1] *= 0.3
            a_cmd[2] = clamp(a_cmd[2], -0.6 * G, 2.0 * G)     # thrust vector must keep pointing up
            alim = (a_cmd[2] + G) * math.tan(self.tilt_lim)
            axy = math.hypot(a_cmd[0], a_cmd[1])
            if axy > alim:
                a_cmd[0] *= alim / axy; a_cmd[1] *= alim / axy
            f = (m * a_cmd[0], m * a_cmd[1], m * (a_cmd[2] + G))
            if mode == 'fall':
                # aerodynamic steering while falling with the fan idle: horizontal force per rad of tilt is
                # (T - cN*q); the sign can flip (as on Falcon 9 between the aero and powered phases)
                T_est = F['u_idle'] * V['T_inst']
                qd = 0.5 * 1.225 * ve[2] * ve[2]
                Geff = (T_est - F['cN_est'] * qd * 57.3 / 10) / m
                if abs(Geff) < 1.0:
                    Geff = math.copysign(1.0, Geff) if Geff != 0 else 1.0
                tx = clamp(m * a_cmd[0] / (Geff * m), -F['fall_tilt'], F['fall_tilt'])
                ty = clamp(m * a_cmd[1] / (Geff * m), -F['fall_tilt'], F['fall_tilt'])
                zd = (math.sin(tx), math.sin(ty), 1.0)
                u = F['u_idle']
            else:
                zd = f
                Tmax = V['T_inst'] * (self.Vbat / V['V_ref']) ** 2 * (V['cage_factor'] if self.attached else 1.0)
                # never below u_min: the vanes need exhaust to steer (like MOT_SPIN_MIN, but for authority)
                u = clamp(math.sqrt(f[0] ** 2 + f[1] ** 2 + f[2] ** 2) / Tmax, F['u_min'], 1.0)
        else:
            zd = (0.0, 0.0, 1.0)
            u = self.u_direct
        # desired attitude from thrust direction + pin yaw
        n = math.sqrt(zd[0] ** 2 + zd[1] ** 2 + zd[2] ** 2)
        zx, zy, zz = zd[0] / n, zd[1] / n, zd[2] / n
        xc = (math.cos(self.yaw_t), math.sin(self.yaw_t), 0.0)
        yd = cross((zx, zy, zz), xc); ny = math.sqrt(yd[0] ** 2 + yd[1] ** 2 + yd[2] ** 2)
        yd = (yd[0] / ny, yd[1] / ny, yd[2] / ny)
        xd = cross(yd, (zx, zy, zz))
        # pin symmetry: choose the yaw target (yaw_t or yaw_t+180) closest to the current heading
        if xd[0] * Re[0][0] + xd[1] * Re[1][0] + xd[2] * Re[2][0] < 0:
            xd = (-xd[0], -xd[1], -xd[2]); yd = (-yd[0], -yd[1], -yd[2])
        Rd = ((xd[0], yd[0], zx), (xd[1], yd[1], zy), (xd[2], yd[2], zz))
        # eR = 0.5 vee(Rd^T R - R^T Rd)
        dot = lambda i, j: Rd[0][i] * Re[0][j] + Rd[1][i] * Re[1][j] + Rd[2][i] * Re[2][j]
        eR = (0.5 * (dot(2, 1) - dot(1, 2)), 0.5 * (dot(0, 2) - dot(2, 0)), 0.5 * (dot(1, 0) - dot(0, 1)))
        wc = (-F['kp_att'] * eR[0], -F['kp_att'] * eR[1], -F['kp_att_yaw'] * eR[2])
        wc = (clamp(wc[0], -3, 3), clamp(wc[1], -3, 3), clamp(wc[2], -1.5, 1.5))
        wm = self.wm
        I = self.I_nom if not self.attached else (0.040, 0.040, 0.0014)
        tq = [0.0, 0.0, 0.0]
        for i in range(3):
            kp = F['kp_rate'] if i < 2 else F['kp_rate_yaw']
            e = wc[i] - wm[i]
            ki = F['ki_rate'] if i < 2 else F['ki_rate_yaw']
            lim = 0.5 if i < 2 else 0.06 / (I[2] * ki)          # yaw integrator may hold up to 0.06 N m (swirl, trim)
            if not self.constrained:
                self.int_w[i] = clamp(self.int_w[i] + e * DT, -lim, lim)
            tq[i] = I[i] * (kp * e + ki * self.int_w[i])
        # gyroscopic feed-forward (fan rotor momentum is known)
        H = V['I_rotor'] * V['omega_fan_max'] * math.sqrt(max(self.T_fan, 0.0) / V['T_inst'])
        tq[0] += wm[1] * H; tq[1] -= wm[0] * H
        vane, fin = self.allocate(tq, u)
        return vane, fin, u

    def allocate(self, tq, u):
        """Minimum-norm allocation of the torque command to 4 vanes (+4 grid fins when deployed and falling)."""
        V = VEHICLE
        zc = V['zcg_hop'] if not self.attached else 0.188
        Tmax = V['T_inst'] * (self.Vbat / V['V_ref']) ** 2 * (V['cage_factor'] if self.attached else 1.0)
        T_est = max(self.T_fan * (V['cage_factor'] if self.attached else 1.0), 0.3)   # ESC rpm telemetry
        qe = T_est / (2 * V['A_fan'])
        cv = qe * V['A_vane'] * V['cla_vane']
        zv = V['z_vane'] - zc; rv = V['r_vane']
        cols = []
        for (ca, sa) in ((1, 0), (0, 1), (-1, 0), (0, -1)):
            cols.append((cv * -zv * ca, cv * -zv * sa, cv * rv))
        use_fin = self.fin_dep > 0.9 and -self.ve[2] > 3.0
        if use_fin:
            vf = -self.ve[2]
            cf = 0.5 * 1.225 * vf * vf * V['A_fin'] * V['cla_fin']
            zf = V['z_fin'] - zc; rf = V['r_fin']; s2 = 0.7071067811865476
            for (ca, sa) in ((s2, s2), (-s2, s2), (-s2, -s2), (s2, -s2)):
                cols.append((cf * -zf * ca, cf * -zf * sa, cf * rf))
        n = len(cols)
        key = (use_fin, int(self.t * 50))
        if getattr(self, '_alloc_key', None) != key:          # pseudo-inverse refreshed at 50 Hz
            BBt = [[sum(cols[k][i] * cols[k][j] for k in range(n)) + (1e-9 if i == j else 0) for j in range(3)] for i in range(3)]
            Bi = inv3(BBt)
            if Bi is None:
                return [0.0] * 4, [0.0] * 4
            self._alloc = [mtv(Bi, cols[k]) for k in range(n)]   # row k of B^T (B B^T)^-1  (BBt symmetric)
            self._alloc_key = key
        A = self._alloc
        d = [A[k][0] * tq[0] + A[k][1] * tq[1] + A[k][2] * tq[2] for k in range(n)]
        vmax = V['vane_max']
        peak = max(abs(x) for x in d[:4])
        self.stats['min_vane_margin'] = min(self.stats['min_vane_margin'], 1 - peak / vmax) if not self.constrained else self.stats['min_vane_margin']
        if peak > vmax:
            self.stats['sat_time'] += DT
            if self.phase in ('BOOST', 'SEP'):
                self.stats['boost_sat_time'] += DT
        if self.phase in ('BOOST', 'SEP'):
            self.stats['boost_vane_peak_deg'] = max(self.stats['boost_vane_peak_deg'], peak / D2R)
        vane = [clamp(x, -vmax, vmax) for x in d[:4]]
        fin = [clamp(x, -V['fin_max'], V['fin_max']) for x in d[4:]] if use_fin else [0.0] * 4
        return vane, fin

    # -------------------------------------------------------- tower
    def section(self, z_world, R):
        """Where the vehicle axis crosses height z_world: (x, y, local_z) or None."""
        zz = R[2][2]
        if zz < 0.2:
            return None
        s = (z_world - self.p[2]) / zz
        lz = self.zcg + s
        return self.p[0] + s * R[0][2], self.p[1] + s * R[1][2], lz

    def radius_at(self, lz):
        V = self.V
        if lz < 0 or lz > V['z_nose']:
            return 0.0
        if lz < V['z_ring_top']:
            return V['r_blister']
        if V['z_pin'] <= lz <= V['z_pin'] + V['pin_thick']:
            return V['pin_tip']
        if self.fin_dep > 0.5 and abs(lz - V['z_fin']) < 0.006:
            return V['r_fin_out']
        return V['r_body'] if lz < 0.404 else V['r_body'] * max(0.0, (0.5 - lz) / 0.096) ** 0.5

    def tof_read(self, s, R):
        T, V = self.T, self.V
        sec = self.section(s[2], R)
        if sec is None:
            return None
        xc, yc, lz = sec
        r = self.radius_at(lz)
        if r <= 0:
            return None
        th = math.tan(T['fov_deg'] * D2R / 2)
        best = None
        rb = V['r_blister'] if lz < V['z_ring_top'] else V['r_body']
        dy = yc - s[1]
        if dy > 0.0:
            dx = abs(xc - s[0])
            cone = dy * th
            if dx <= cone:
                best = dy - rb
            elif dx - cone < rb:
                best = dy - math.sqrt(rb * rb - (dx - cone) ** 2)
        # catch pins (along body x) and deployed grid fins (45 deg) are not round: test their points
        pts = []
        if V['z_pin'] <= lz <= V['z_pin'] + V['pin_thick']:
            bx = (R[0][0], R[1][0])
            for rr in (0.046, 0.055, 0.064):
                pts += [(xc + rr * bx[0], yc + rr * bx[1]), (xc - rr * bx[0], yc - rr * bx[1])]
        if self.fin_dep > 0.5 and abs(lz - V['z_fin']) < 0.006:
            for sx, sy in ((1, 1), (-1, 1), (-1, -1), (1, -1)):
                dxw = 0.7071 * (sx * R[0][0] + sy * R[0][1]); dyw = 0.7071 * (sx * R[1][0] + sy * R[1][1])
                for rr in (0.05, 0.06, 0.071):
                    pts.append((xc + rr * dxw, yc + rr * dyw))
        for (px, py) in pts:
            d = py - s[1]
            if d > 0 and abs(px - s[0]) <= d * th + 0.005:
                rd = d - 0.005
                best = rd if best is None or rd < best else best
        return best

    def tower(self, R):
        T = self.T
        rng = self.rng
        # sensors at tof_rate
        if self.close_t is None and int(self.t * T['tof_rate']) != int((self.t - DT) * T['tof_rate']):
            def meas(s):
                r = self.tof_read(s, R)
                if r is None or rng.random() < T['tof_dropout']:
                    return None
                return r + rng.gauss(0, T['tof_sigma'])
            lo, up = meas(T['s_low']), meas(T['s_up'])
            self.tof_low = lo
            w0, w1 = T['tof_win']
            win = lambda r: r is not None and w0 < r < w1
            dt = 1.0 / T['tof_rate']
            self.det_low = self.det_low + dt if win(lo) else 0.0
            if T['trigger'] == 'design':
                self.det_both = self.det_both + dt if (win(lo) and win(up)) else 0.0
                fire = self.det_both >= T['t_confirm'] - 1e-9
            else:
                pin_rep = self.radio_q[0] if self.radio_q else 9.0
                fire = self.det_low >= 2 * dt - 1e-9 and pin_rep <= T['arm_top'] + self.F['z_close_margin']
            if fire:
                self.close_t = self.t + T['latency']
        if self.T['trigger'] == 'telemetry':
            self.radio_q.append(self.pin_z_est())
        if self.close_t is not None and self.t >= self.close_t and not self.arms_closed:
            self.arm_theta = max(0.0, T['open_deg'] * D2R * (1 - (self.t - self.close_t) / (T['t_close'] * T['open_deg'] / 35.0)))   # servo time grows with the swing
            if self.arm_theta <= 0.0:
                self.arms_closed = True
                self._arms_closed_check(R)
        # arm strike while the arms are open (a closing arm pushing the body to the centre is allowed)
        if not self.arms_closed and (self.close_t is None or self.t < self.close_t):
            sec = self.section(T['z_arm'], R)
            if sec is not None:
                xc, yc, lz = sec
                r = self.radius_at(lz)
                if r > 0:
                    th = self.arm_theta
                    for sgn in (1, -1):
                        px, py = sgn * T['pivot_x'], T['pivot_y']
                        dx, dy = sgn * math.sin(th), math.cos(th)
                        tt = clamp((xc - px) * dx + (yc - py) * dy, 0.0, T['arm_len'])
                        d = math.hypot(xc - (px + tt * dx), yc - (py + tt * dy))
                        if d < r + 0.005:
                            self.finish('FAIL_ARM_STRIKE', 'vehicle hit an open arm (lz %.3f)' % lz); return
                    if lz > self.V['z_pin'] + 0.005 and abs(xc) < 0.15 and -0.0 < yc < 0.25:
                        self.pins_below = True
                    elif lz < self.V['z_pin'] - 0.005:
                        self.pins_below = False            # climbed back out after an abort: pins above the arms again
        elif self.arms_closed:
            self._contact(R)

    def _arms_closed_check(self, R):
        V, T = self.V, self.T
        sec = self.section(T['z_arm'], R)
        if sec is None:
            self.finish('FAIL_EARLY_CLOSE', 'arms closed, vehicle not upright'); return
        xc, yc, lz = sec
        self.close_lz = lz
        if lz < 0:
            self.finish('FAIL_EARLY_CLOSE', 'arms closed before the vehicle reached them (lz %.3f)' % lz)
        elif lz < V['z_ring_top']:
            self.finish('FAIL_EARLY_CLOSE', 'arms closed on the vane ring / blisters (lz %.3f)' % lz)
        elif lz > V['z_pin'] + V['pin_thick'] or self.pins_below:
            self.finish('FAIL_MISSED_PINS', 'arms closed after the pins passed (lz %.3f)' % lz)
        elif abs(xc) > 0.10:
            self.finish('FAIL_ARM_STRIKE', 'closing arm hit the body far off centre (x %.3f)' % xc)
        elif not (0.0 <= yc <= 0.21):
            self.finish('FAIL_MISSED_PINS', 'body outside the arm pads along y (%.3f)' % yc)

    def _contact(self, R):
        V, T = self.V, self.T
        # lowest pin underside (pins along body x, local z_pin)
        zp = []
        for sgn in (1, -1):
            r = (sgn * V['pin_tip'], 0.0, V['z_pin'] - self.zcg)
            zp.append(self.p[2] + R[2][0] * r[0] + R[2][2] * r[2])
        if min(zp) > T['arm_top']:
            return
        sec = self.section(T['z_arm'], R)
        xc, yc = (sec[0], sec[1]) if sec else (self.p[0], self.p[1])
        tilt = math.acos(clamp(R[2][2], -1, 1))
        yaw = math.atan2(R[1][0], R[0][0])
        ye = (yaw + math.pi / 2) % math.pi - math.pi / 2
        xcc = clamp(xc, -0.005, 0.005)                       # closed arms centre the body
        st = self.stats
        st.update(catch_dx=xc, catch_dy=yc - T['catch_y'], catch_yaw=ye / D2R, catch_vz=self.v[2], catch_tilt=tilt / D2R)
        if self.v[2] < -T['v_contact_max']:
            self.finish('FAIL_TOO_FAST', 'pin contact at %.2f m/s' % self.v[2])
        elif tilt > T['tilt_contact_max']:
            self.finish('FAIL_TILT', 'pin contact at %.1f deg tilt' % (tilt / D2R))
        elif V['pin_tip'] * math.cos(ye) - abs(xcc) < T['pivot_x'] + 0.002:
            self.finish('FAIL_YAW', 'pins not across the pads (yaw %.1f deg)' % (ye / D2R))
        elif not (-0.04 <= yc - V['pin_tip'] * abs(math.sin(ye)) and yc + V['pin_tip'] * abs(math.sin(ye)) <= 0.24):
            self.finish('FAIL_MISSED_PINS', 'pin off the end of the pads')
        else:
            self.finish('CATCH', 'caught')

    # -------------------------------------------------------- booster (simple 3-DOF after separation)
    def booster_step(self):
        b = self.bst
        V = self.V
        tb = self.t - self.sep_t
        wind = self.wind_at(b['p'][2])
        vr = [b['v'][i] - wind[i] for i in range(3)]
        sp = math.sqrt(sum(x * x for x in vr)) + 1e-9
        k = V['k_booster_tumble'] + (V['k_streamer'] if self.t > self.t_ign + self.motor[0][-1] + V['eject_delay'] else 0)
        a = [-k * sp * vr[i] / b['m'] for i in range(3)]
        a[2] -= G
        if tb < 0.25:
            a[2] -= V['push_sep'] / b['m']                    # fan exhaust pushes the booster away (est. 2.7 N)
        for i in range(3):
            b['v'][i] += a[i] * DT; b['p'][i] += b['v'][i] * DT
        if 'gap0' not in b:
            b['gap0'] = self.p[2] - b['p'][2]
        gap = (self.p[2] - b['p'][2]) - b['gap0']
        if tb < 1.0:
            st = self.stats
            st['min_sep_gap'] = gap if st['min_sep_gap'] is None else min(st['min_sep_gap'], gap)
            if gap < -0.005 and tb > 0.02:
                st['recontact'] = True
            if gap > 0.10 and st.get('sep_clear_t') is None:
                st['sep_clear_t'] = tb                         # booster 10 cm clear of the Hopper
        if b['p'][2] <= 0 and b['land'] is None:
            b['land'] = (b['p'][0], b['p'][1], sp, tb)
            self.stats['booster'] = dict(x=b['p'][0], y=b['p'][1], speed=sp, t=tb,
                                         dist_tower=math.hypot(b['p'][0], b['p'][1]),
                                         dist_pad=math.hypot(b['p'][0] - self.pad[0], b['p'][1] - self.pad[1]))

    # -------------------------------------------------------- main step
    def finish(self, outcome, detail=''):
        if self.outcome is None:
            self.outcome, self.detail = outcome, detail

    def step(self):
        F = self.F
        self.t += DT; self.t_phase += DT
        if self.attached:
            self._mass_props()
        self.step_gust()
        self.estimate()
        self.guidance()
        if self.outcome:
            return
        vane, fin, u = self.control()
        if self.phase in ('LANDED',):
            u = 0.0
        self.actuators(vane, fin, u)
        Fw, Mb, R, vb = self.forces()
        m = self.m; I = self.I
        ax, ay, az = Fw[0] / m, Fw[1] / m, Fw[2] / m - G
        if self.constrained:
            # rod (1A) / stand cradles (1B): only axial motion, no rotation, can't sink
            ax = ay = 0.0
            if self.p[2] <= self.z0 + 1e-9 and az < 0:
                az = 0.0; self.v[2] = 0.0
            self.w = [0.0, 0.0, 0.0]
            guided = self.V['rod_guided'] if self.A else 0.02
            if self.p[2] - self.z0 > guided:
                self.constrained = False
                if self.A:
                    self.stats['rod_exit_v'] = self.v[2]
        else:
            w = self.w
            Iw = (I[0] * w[0], I[1] * w[1], I[2] * w[2])
            gyro = cross(w, Iw)
            for i in range(3):
                self.w[i] += (Mb[i] - gyro[i]) / I[i] * DT
            self.q = qnorm(qmul(self.q, qexp(self.w[0] * DT, self.w[1] * DT, self.w[2] * DT)))
        self.v[0] += ax * DT; self.v[1] += ay * DT; self.v[2] += az * DT
        self.p[0] += self.v[0] * DT; self.p[1] += self.v[1] * DT; self.p[2] += self.v[2] * DT
        self.acc_true = (ax, ay, az)
        # separation (1A)
        if self.attached and self.sep_cmd_t is not None and self.t >= self.sep_cmd_t + F['sep_lat']:
            zc_old = self.zcg
            mb = self.m - self.V['m_hop']
            zb_local = (self.m * self.zcg - self.V['m_hop'] * self.V['zcg_hop']) / mb
            Rm = qmat(self.q)
            off = zb_local - self.zcg
            self.bst = dict(m=mb, p=[self.p[0] + Rm[0][2] * off, self.p[1] + Rm[1][2] * off, self.p[2] + Rm[2][2] * off],
                            v=list(self.v), land=None)
            self.p = [self.p[0] + Rm[0][2] * (self.V['zcg_hop'] - self.zcg), self.p[1] + Rm[1][2] * (self.V['zcg_hop'] - self.zcg),
                      self.p[2] + Rm[2][2] * (self.V['zcg_hop'] - self.zcg)]
            self.attached = False; self.sep_t = self.t
            self._mass_props()
            self.stats['sep_alt'] = self.p[2]; self.stats['sep_v'] = self.v[2]
            # estimator knows the CG moved
            for i in range(3):
                self.kf[i].p += (self.V['zcg_hop'] - zc_old) * Rm[i][2]
        if self.bst is not None and self.bst['land'] is None:
            self.booster_step()
        st = self.stats
        tilt = math.acos(clamp(R[2][2], -1, 1))
        st['max_tilt'] = max(st['max_tilt'], tilt)
        if self.phase in ('BOOST', 'SEP'):
            st['max_boost_tilt'] = max(st['max_boost_tilt'], tilt)
            if self.Ts > 0:
                st['burnout_alt'], st['burnout_v'] = self.p[2], self.v[2]
        st['apogee'] = max(st['apogee'], self.p[2])
        if self.V.get('stop_after_sep') and self.phase == 'COAST':
            self.finish('BOOST_OK', 'boost-only test'); return
        if self.phase in ('FALL', 'BRAKE', 'PDESC'):
            st['max_fall_v'] = max(st['max_fall_v'], -self.v[2])
        # checks
        if tilt > 60 * D2R:
            self.finish('FAIL_CRASH', 'loss of control (tilt > 60 deg) in ' + self.phase); return
        bottom = self.p[2] - self.zcg * R[2][2] - (self.V['len_boost'] if self.attached else 0.0)
        if bottom < -1e-6 and not self.constrained:
            if self.phase == 'SAFE_LAND' and abs(self.v[2]) < 1.0:
                self.finish('ABORT_SAFE', self.stats['abort_reason'])
            else:
                self.finish('FAIL_CRASH', 'ground impact %.1f m/s in %s' % (self.v[2], self.phase))
            return
        if self.soc < 0.05:
            self.finish('FAIL_CRASH', 'battery empty'); return
        if abs(self.p[1]) < 0.8 and abs(self.p[0]) < 0.8 and self.p[2] < 1.6:
            # tower column strike
            bx0, bx1, by0, by1, bz = self.T['box']
            for lz in (0.0, 0.1, 0.2, 0.3, 0.375, 0.395, 0.45):
                s = lz - self.zcg
                px, py, pz = self.p[0] + R[0][2] * s, self.p[1] + R[1][2] * s, self.p[2] + R[2][2] * s
                r = self.radius_at(lz) if lz > 0 else self.V['r_blister']
                if pz < bz and py - r < by1 and py + r > by0 and abs(px) < bx1 + r:
                    self.finish('FAIL_TOWER_STRIKE', 'body touched the tower column'); return
            self.tower(R)
        if self.log is not None and int(self.t / 0.02) != int((self.t - DT) / 0.02):
            self.log.append((self.t, self.p[0], self.p[1], self.p[2], self.v[0], self.v[1], self.v[2],
                             tilt / D2R, self._yaw_err() / D2R, self.u, self.T_fan, self.pe[0], self.pe[1], self.pe[2],
                             self.vane[0] / D2R, self.vane[1] / D2R, self.Vbat, self.soc, self.arm_theta / D2R,
                             self.bst['p'][2] if self.bst else float('nan')))
        self.u = u

    def run(self):
        if self.log is not None:
            self.log_events = []
        self.phase = 'RAIL' if self.A else 'PAD'
        while self.outcome is None:
            self.step()
            if self.t > self.t_max:
                self.finish('FAIL_TIMEOUT', 'still in ' + self.phase)
        self.stats['t_end'] = self.t
        res = dict(outcome=self.outcome, detail=self.detail, phase=self.phase, **self.stats)
        res['max_tilt'] /= D2R; res['max_boost_tilt'] /= D2R
        return res


def run_one(mission, seed, V=None, E=None, S=None, T=None, F=None, log=False):
    m = Mission(mission, V, E, S, T, F, seed=seed, log=log)
    r = m.run()
    if log:
        return r, m.log, m.log_events
    return r
