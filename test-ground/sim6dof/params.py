"""Nominal vehicle, environment, sensor, tower and flight-software parameters, and the Monte Carlo spread.

Numbers come from PLAN.md, its 22 Dec design change, 1A-BUILD-PLAN.md and sim/js. Nearly all are estimates.
Change a part: change the number here and rerun (see TEST-REPORT.md, "How to rerun").
Units SI (m, kg, s, N, rad) unless the name says deg. Local z = height above the vane-ring bottom.
"""
import math

D2R = math.pi / 180

VEHICLE = dict(
    # Hopper: 975 g (1A-BUILD-PLAN 1.2: 950 g + 25 g latch and release servos), CG 238 mm above the vane-ring bottom
    m_hop=0.975, zcg_hop=0.238, len_hop=0.500, Ixx_hop=0.020, Izz_hop=0.0012,
    # EDF 70 mm 6S: 2.3 kgf bare at 70 A (checked), 20 % installed loss (est.) -> 18.05 N
    T_inst=18.05, V_ref=22.2, P_coef=506.0,             # electrical P[W] = 506 * T_bare[kgf]^1.5 (PLAN 1.5)
    tau_up=0.12, tau_dn=0.20,                           # fan spool time constants (est.; measure on the bench)
    cage_factor=0.848,                                  # fan thrust through the open booster cage (sim/js est.)
    A_fan=0.00308,                                      # fan swept area (PLAN 1.3)
    I_rotor=1.2e-5, omega_fan_max=3800.0,               # rotor inertia, rad/s at full (est.)
    swirl=0.0,                                          # residual yaw torque per N of thrust (spread in MC)
    # Battery 6S 1500 mAh
    cells=6, cap_Ah=1.5, R_int=0.030, soc0=1.0,
    # Exhaust vanes: 4 x 30x40 mm at z=30 mm, CL 0.04/deg (PLAN 1.5), +/-20 deg travel
    A_vane=0.0012, cla_vane=0.04 / D2R, vane_max=20 * D2R, vane_stall=22 * D2R, r_vane=0.020, z_vane=0.030,
    vane_eff=1.0,
    # Grid fins: 4 x 40x30 mm, hinge z=395 mm, 45 deg between the pins, CL 0.05/deg, CLmax 1.0, CD 1.2 (est.)
    A_fin=0.0012, cla_fin=0.05 / D2R, clmax_fin=1.0, cd_fin=1.2, fin_max=25 * D2R, r_fin=0.061, z_fin=0.395,
    fin_eff=1.0, fin_deploy_time=0.4,
    # Body aero (OpenRocket: Hopper CNa 2.0 with CP 42 mm below the nose tip)
    k_ax_up=0.0024, k_ax_dn=0.0032, cd_cross=1.2, side_area=0.041, A_ref=0.00528, cna_nose=2.0,
    z_cp_nose=0.458, z_cp_tail=0.04, z_centroid=0.25, z_intake=0.23,
    desc_thrust_c=0.0,                                  # thrust change in fast descent (vortex ring / windmill), MC spread
    # Geometry
    r_body=0.041, z_pin=0.370, pin_thick=0.010, pin_tip=0.064, z_ring_top=0.060, r_blister=0.055,
    r_fin_out=0.071, z_nose=0.500,
    # Vane servos (12 g digital): seconds per 60 deg, latency, deadband
    servo_s60=0.10, servo_lat=0.02, servo_db=0.5 * D2R, vane_trim=0.0, cg_lat=0.0,
    # Booster (1A): 110 g structure, CG 150 mm below the vane ring; open cage; 3 fins
    m_boost=0.110, z_boost_cg=-0.150, len_boost=0.245, z_motor=-0.210,
    cna_stack=7.93, z_cp_stack=-0.026, k_ax_boost=0.0010,   # from the OpenRocket 24.12 Barrowman run
    motor='Klima_D9', imp_scale=1.0, misalign=0.0, misalign_dir=0.0,
    k_booster_tumble=0.012, k_streamer=0.0055, eject_delay=3.0, push_sep=2.7,
    rod_len=1.0, rod_guided=0.7,
)

ENV = dict(wind=0.0, wind_dir=0.0, gust_frac=0.20, gust_tau=1.5, shear_exp=0.14, rho=1.225)

SENSORS = dict(
    config='flow',                # 'gps' | 'flow' (plan baseline: MTF-01 flow + range, GPS outdoors) | 'uwb'
    gyro_sigma=0.01, gyro_bias=0.002, acc_sigma=0.3, acc_bias=0.08,
    att_ref_sigma=1.0 * D2R, compass_bias=4.0 * D2R, compass_sigma=2.0 * D2R,
    gps_sigma=0.3, gps_gm_sigma=1.0, gps_gm_tau=30.0, gps_vsigma=0.15, gps_zsigma=2.5,
    baro_sigma=0.10, baro_drift=0.02,
    lidar_sigma=0.02, lidar_max=8.0,                    # MTF-01: 8 m range (1A-BUILD-PLAN L7, search)
    flow_sigma=0.05, flow_scale=0.0, flow_max_h=4.0,
    uwb_sigma=0.07, uwb_zsigma=0.15, uwb_range=40.0,
    pos0_sigma=0.01,
    tower_fix=0,                  # 1 = tower radios its lower VL53L1X range to the Hopper (y fix in the last 20 cm)
                                  # 2 = tower camera (OpenMV/Pixy2 class) radios marker x, y (+ the y range of 1)
    cam_sigma=0.010, cam_range=2.0, cam_latency=0.07,
)

TOWER = dict(
    trigger='design',             # 'design' = 2 VL53L1X as in the plan | 'telemetry' = lower VL53L1X + Hopper pin height by radio
    z_arm=0.800, arm_top=0.804, arm_len=0.30, pivot_x=0.051, pivot_y=-0.05, open_deg=35.0, pad_half=0.008,
    catch_x=0.0, catch_y=0.10,
    s_low=(0.0, -0.05, 0.80), s_up=(0.052, -0.05, 0.86), fov_deg=15.0, tof_sigma=0.005, tof_rate=50.0,
    tof_dropout=0.03, tof_win=(0.04, 0.19), t_confirm=0.2, t_close=0.15, latency=0.03, radio_lat=0.06,
    v_contact_max=0.6, tilt_contact_max=15 * D2R, box=(-0.075, 0.075, -0.20, -0.05, 1.0),
)

# Flight-software gains and guidance thresholds (tune.py changes the tunable ones)
FSW = dict(
    # added 22 Dec after the first validation: gates use tilt relative to the 2 s wind-trim tilt, looser height
    # tolerance in HOLD/GATE, translate/gate aborts, and RETURN above the tower top (1A)
    tilt_rel=1, tilt_trim_tau=2.0, z_tol=0.08, translate_abort=1, z_return=1.5,
    kp_pos=1.5, kp_vel=3.5, ki_vel=1.0, kp_pos_z=1.5, kp_vel_z=4.0, ki_vel_z=1.0,
    kp_att=7.0, kp_rate=22.0, ki_rate=4.0, kp_att_yaw=3.0, kp_rate_yaw=8.0, ki_rate_yaw=15.0,
    tilt_max=12 * D2R, tilt_near=10 * D2R, v_max_xy=1.5, v_near=0.3,
    d_off=0.40, h_above=0.25, v_trans=0.15, v_desc=0.30, t_settle=0.8,
    gate_pos=0.05, gate_vel=0.12, gate_tilt=5 * D2R, gate_yaw=8 * D2R, abort_pos=0.08, abort_vel=0.25,
    z_close_margin=0.07, commit_margin=0.03, retries=1, t_gate_max=6.0,
    # 1A
    descent='powered', v_pdesc=4.0,                     # 'powered' (plan baseline, 3-5 m/s) | 'fall' (free fall + landing burn)
    u_min=0.32, u_prespin=0.60, u_idle=0.25, brake_frac=0.6, h_stop=4.0, burn_timer=2.4, sep_lat=0.08,
    fall_tilt=10 * D2R, cN_est=0.012, h_hover=4.0,
)

MOTOR_FILES = {'Klima_D9': 'Klima_D9.eng', 'Klima_B4': 'Klima_B4.eng', 'Estes_D12': 'Estes_D12.eng',
               'Estes_C6': 'Estes_C6.eng', 'Estes_E12': 'Estes_E12.eng'}


def randomise(rng, wind_max=4.0, wind_fixed=None):
    """One Monte Carlo draw: (vehicle, env, sensors, tower) with the spread applied. FSW is never randomised."""
    V = dict(VEHICLE); E = dict(ENV); S = dict(SENSORS); T = dict(TOWER)
    u = rng.uniform
    V['m_hop'] *= u(0.95, 1.05)                     # build / print variation +/-5 %
    V['zcg_hop'] += u(-0.010, 0.010)                # CG +/-10 mm
    V['cg_lat'] = u(-0.002, 0.002)                  # CG off the axis +/-2 mm
    V['Ixx_hop'] *= u(0.85, 1.15); V['Izz_hop'] *= u(0.85, 1.15)
    V['T_inst'] *= u(0.90, 1.10)                    # EDF thrust +/-10 %
    V['tau_up'] *= u(0.7, 1.5); V['tau_dn'] *= u(0.7, 1.5)
    V['vane_eff'] = u(0.75, 1.25)                   # vane force: biggest unknown (measure)
    V['fin_eff'] = u(0.7, 1.3)
    V['swirl'] = u(-0.004, 0.004)
    V['desc_thrust_c'] = u(-0.4, 0.1)
    V['soc0'] = u(0.80, 1.00); V['R_int'] *= u(0.7, 1.3)
    V['servo_s60'] = u(0.08, 0.15); V['servo_lat'] = u(0.010, 0.030)
    V['vane_trim'] = u(-1.0, 1.0) * D2R
    V['imp_scale'] = u(0.93, 1.07)                  # solid motor impulse +/-7 %
    V['misalign'] = u(0.0, 0.5) * D2R; V['misalign_dir'] = u(0, 2 * math.pi)
    V['m_boost'] *= u(0.9, 1.1)
    V['push_sep'] *= u(0.5, 1.5)
    E['wind'] = wind_fixed if wind_fixed is not None else u(0.0, wind_max)
    E['wind_dir'] = u(0, 2 * math.pi)
    E['gust_frac'] = u(0.15, 0.30)
    k = u(0.7, 1.5)
    for key in ('gyro_sigma', 'acc_sigma', 'gps_sigma', 'baro_sigma', 'lidar_sigma', 'flow_sigma', 'uwb_sigma'):
        S[key] *= k
    S['flow_scale'] = u(-0.05, 0.05)
    T['t_close'] = u(0.10, 0.25); T['latency'] = u(0.02, 0.05); T['radio_lat'] = u(0.03, 0.10)
    T['tof_sigma'] *= u(0.7, 1.5)
    return V, E, S, T
