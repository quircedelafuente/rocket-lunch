"""Build the 1A stack in OpenRocket 24.12 (headless, via orhelper/JPype), save .ork files, run the boost
simulations with real thrust curves and report apogee, burnout speed and stability margin.

Run:  ../.venv/bin/python build_and_sim.py      (from test-ground/openrocket)

Approximation (OpenRocket cannot model a fan): the EDF is a second 'motor' in the Hopper stage, ignited at
launch, with a hand-written RASP curve: cage thrust (15.3 N) until separation, then idle thrust. Its
propellant mass is ~0, the fan's real mass is inside the Hopper mass override.
"""
import glob, json, os, csv
import orhelper, jpype
from orhelper import FlightDataType as F

HERE = os.path.dirname(os.path.abspath(__file__))
TG = os.path.dirname(HERE)
T = os.path.join(TG, 'tools')
JVM = glob.glob(T + '/jre/*/Contents/Home/lib/server/libjvm.dylib')[0]
MOTORS = os.path.join(TG, 'motors')

# Vehicle numbers from PLAN.md (design change 22 Dec): all estimates
HOP_MASS, HOP_CG_FROM_BOTTOM, HOP_LEN = 0.975, 0.238, 0.500   # 1A-BUILD-PLAN 1.2
BOOST_STRUCT, BOOST_LEN = 0.110, 0.245
R = 0.041
T_CAGE = 15.3          # N, fan thrust through the open cage (PLAN 1.7)
T_IDLE = 4.5           # N, fan idle after separation (25 % of 18 N installed): our 6-DOF descent setting
SEP_DELAY = 0.3        # s after booster burnout


def fan_eng(path, t_sep, t_cage=T_CAGE, t_idle=T_IDLE, t_end=40.0):
    """RASP file for the fan. Header: name dia(mm) len(mm) delays prop_kg total_kg maker."""
    pts = [(0.01, t_cage), (t_sep, t_cage), (t_sep + 0.05, t_idle), (t_end, t_idle), (t_end + 0.01, 0.0)]
    with open(path, 'w') as f:
        f.write('; EDF 70 mm approximated as a motor: cage thrust until separation, then idle. NOT a real motor.\n')
        f.write('EDF70 24 70 0 0.0005 0.0010 Talos\n')
        for t, th in pts:
            f.write(f'{t:.3f} {th:.3f}\n')


def scaled_motor(path, k, out):
    lines = open(path).read().splitlines(); res = []; hdr = False
    for ln in lines:
        if ln.startswith(';') or not ln.strip():
            res.append(ln); continue
        p = ln.split()
        if not hdr:
            hdr = True; res.append(ln); continue
        res.append(f'{p[0]} {float(p[1]) * k:.4f}')
    open(out, 'w').write('\n'.join(res) + '\n')
    return out


def load_motor(core, path):
    loader = core.file.motor.GeneralMotorLoader()
    stream = jpype.java.io.FileInputStream(path)
    try:
        builders = loader.load(stream, os.path.basename(path))
    finally:
        stream.close()
    b = builders.get(0)
    return b.build() if hasattr(b, 'build') else b


def build(core, booster_motor_path, fan_path, booster=True, hop_mass=HOP_MASS):
    rc = core.rocketcomponent
    rocket = rc.Rocket()
    rocket.setName('1A stack' if booster else '1B Hopper')
    # Stage 0: Hopper
    hop = rc.AxialStage(); hop.setName('Hopper'); rocket.addChild(hop)
    nose = rc.NoseCone(); nose.setName('Nose cone'); nose.setLength(0.096)
    nose.setShapeType(rc.Transition.Shape.OGIVE); nose.setAftRadius(R); nose.setThickness(0.001)
    hop.addChild(nose)
    body = rc.BodyTube(); body.setName('Hopper body (avionics, intake, fan bay, duct, vane ring)')
    body.setLength(HOP_LEN - 0.096); body.setOuterRadius(R); body.setThickness(0.001)
    hop.addChild(body)
    fanmount = rc.InnerTube(); fanmount.setName('Fan (as motor mount)'); fanmount.setOuterRadius(0.012)
    fanmount.setLength(0.07); fanmount.setMotorMount(True)
    body.addChild(fanmount)
    fanmount.setAxialMethod(rc.position.AxialMethod.BOTTOM); fanmount.setAxialOffset(0.0)
    # Mass override for the whole Hopper (0.95 kg, CG 238 mm above the vane-ring bottom)
    hop.setMassOverridden(True); hop.setOverrideMass(hop_mass); hop.setSubcomponentsOverriddenMass(True)
    hop.setCGOverridden(True); hop.setOverrideCGX(HOP_LEN - HOP_CG_FROM_BOTTOM); hop.setSubcomponentsOverriddenCG(True)

    fcid = rc.FlightConfigurationId()
    rocket.createFlightConfiguration(fcid)
    rocket.setSelectedConfiguration(fcid)
    mc = core.motor.MotorConfiguration(fanmount, fcid)
    mc.setMotor(load_motor(core, fan_path)); mc.setIgnitionEvent(core.motor.IgnitionEvent.LAUNCH)
    mc.setEjectionDelay(0.0)
    fanmount.setMotorConfig(mc, fcid)

    if booster:
        bst = rc.AxialStage(); bst.setName('Booster'); rocket.addChild(bst)
        bt = rc.BodyTube(); bt.setName('Booster: cage (modelled as tube) + motor section')
        bt.setLength(BOOST_LEN); bt.setOuterRadius(R); bt.setThickness(0.001); bst.addChild(bt)
        mm = rc.InnerTube(); mm.setName('18 mm motor tube'); mm.setOuterRadius(0.0095); mm.setLength(0.07)
        mm.setMotorMount(True); bt.addChild(mm); mm.setAxialMethod(rc.position.AxialMethod.BOTTOM); mm.setAxialOffset(0.0)
        fins = rc.TrapezoidFinSet(); fins.setName('3 fins'); fins.setFinCount(3)
        fins.setRootChord(0.100); fins.setTipChord(0.040); fins.setHeight(0.080); fins.setSweep(0.060)
        fins.setThickness(0.003); bt.addChild(fins); fins.setAxialMethod(rc.position.AxialMethod.BOTTOM); fins.setAxialOffset(0.0)
        st = rc.Streamer(); st.setName('Streamer'); st.setStripLength(0.6); st.setStripWidth(0.05)
        bt.addChild(st)
        st.setCD(0.8)   # streamer drag coefficient on its strip area (est.)
        bst.setMassOverridden(True); bst.setOverrideMass(BOOST_STRUCT); bst.setSubcomponentsOverriddenMass(True)
        bst.setCGOverridden(True); bst.setOverrideCGX(0.15); bst.setSubcomponentsOverriddenCG(True)
        bmc = core.motor.MotorConfiguration(mm, fcid)
        bmc.setMotor(load_motor(core, booster_motor_path)); bmc.setIgnitionEvent(core.motor.IgnitionEvent.LAUNCH)
        bmc.setEjectionDelay(3.0)
        mm.setMotorConfig(bmc, fcid)
        dc = st.getDeploymentConfigurations().get(fcid)
        dc.setDeployEvent(rc.DeploymentConfiguration.DeployEvent.EJECTION); dc.setDeployDelay(0.0)
        sep = bst.getSeparationConfigurations().get(fcid)
        sep.setSeparationEvent(rc.StageSeparationConfiguration.SeparationEvent.BURNOUT)
        sep.setSeparationDelay(SEP_DELAY)
    return rocket, fcid


def conf_motors(rocket, fcid):
    c = rocket.getFlightConfiguration(fcid)
    return [str(m.getMotor().getDesignation()) + '@' + str(m.getIgnitionEvent()) for m in c.getAllMotors()]


def booster_branch(orh, sim):
    import numpy as np
    try:
        b = orh.get_timeseries(sim, [F.TYPE_TIME, F.TYPE_ALTITUDE, F.TYPE_VELOCITY_Z, F.TYPE_POSITION_X, F.TYPE_POSITION_Y], branch_number=1)
    except Exception as e:
        return dict(error=str(e)[:200])
    t, h, vz = b[F.TYPE_TIME], b[F.TYPE_ALTITUDE], b[F.TYPE_VELOCITY_Z]
    n = len(t); tail = slice(int(n * 0.7), n)
    return dict(apogee_m=float(np.nanmax(h)), t_end=float(t[-1]), final_alt=float(h[-1]),
                descent_rate_ms=float(np.nanmedian(vz[tail])), impact_vz=float(vz[-1]),
                drift_m=float(np.hypot(b[F.TYPE_POSITION_X][-1], b[F.TYPE_POSITION_Y][-1])))


def stability(core, rocket, fcid):
    conf = rocket.getFlightConfiguration(fcid)
    cond = core.aerodynamics.FlightConditions(conf)
    cond.setMach(0.05); cond.setAOA(0.0)
    cp = core.aerodynamics.BarrowmanCalculator().getCP(conf, cond, core.logging.WarningSet())
    cg = core.masscalc.MassCalculator.calculateLaunch(conf).getCM()
    return float(cp.x), float(cg.x), (float(cp.x) - float(cg.x)) / (2 * R), float(cp.weight)


def main():
    out = {}
    with orhelper.OpenRocketInstance(jar=os.path.join(T, 'OpenRocket-24.12.jar'), jvm=JVM, log_level='ERROR',
                                     jvm_args=['-Djava.awt.headless=true']) as inst:
        orh = orhelper.Helper(inst)
        core = inst.openrocket_core
        burn = {'Estes_D12': 1.65, 'Klima_D9': 2.30, 'Klima_B4': 1.36, 'Estes_C6': 1.86, 'Estes_E12': 2.44}
        cases = [dict(key='D9_base', mot='Klima_D9', save=True), dict(key='D9_wind3', mot='Klima_D9', wind=3.0),
                 dict(key='B4_base', mot='Klima_B4', save=True), dict(key='B4_wind3', mot='Klima_B4', wind=3.0),
                 dict(key='D12_base', mot='Estes_D12'),
                 dict(key='D9_rod0.7', mot='Klima_D9', rod=0.7), dict(key='D9_rod1.5', mot='Klima_D9', rod=1.5),
                 dict(key='D9_rod2.0', mot='Klima_D9', rod=2.0), dict(key='B4_rod2.0', mot='Klima_B4', rod=2.0),
                 dict(key='D9_mass-10', mot='Klima_D9', mass=0.9), dict(key='D9_mass+10', mot='Klima_D9', mass=1.1),
                 dict(key='D9_fan-20', mot='Klima_D9', fan=0.8), dict(key='D9_fan+20', mot='Klima_D9', fan=1.2),
                 dict(key='D9_imp-7', mot='Klima_D9', imp=0.93)]
        for cs in cases:
            mot, wind, rod = cs['mot'], cs.get('wind', 0.0), cs.get('rod', 1.0)
            fan = os.path.join(HERE, f'fan_{cs["key"]}.eng')
            fan_eng(fan, burn[mot] + SEP_DELAY, t_cage=T_CAGE * cs.get('fan', 1.0))
            mpath = os.path.join(MOTORS, mot + '.eng')
            if cs.get('imp'):
                mpath = scaled_motor(mpath, cs['imp'], os.path.join(HERE, f'{mot}_x{cs["imp"]}.eng'))
            rocket, fcid = build(core, mpath, fan, hop_mass=HOP_MASS * cs.get('mass', 1.0))
            doc = core.document.OpenRocketDocumentFactory.createDocumentFromRocket(rocket)
            sim = core.document.Simulation(doc, rocket)
            sim.setFlightConfigurationId(fcid)
            o = sim.getOptions()
            o.setLaunchRodLength(rod); o.setLaunchRodAngle(0.0); o.setWindSpeedAverage(wind)
            o.setWindTurbulenceIntensity(0.1 if wind else 0.0); o.setTimeStep(0.005)
            doc.addSimulation(sim)
            cpx, cgx, cal, cna = stability(core, rocket, fcid)
            orh.run_simulation(sim)
            d = sim.getSimulatedData()
            br = d.getBranch(0)
            events = [f'{e.getType()}@{float(e.getTime()):.2f}s' + (f' ({e.getData()})' if e.getType().toString() == 'SIM_ABORT' else '') for e in br.getEvents()]
            ts = orh.get_timeseries(sim, [F.TYPE_TIME, F.TYPE_ALTITUDE, F.TYPE_VELOCITY_Z, F.TYPE_VELOCITY_TOTAL,
                                          F.TYPE_ACCELERATION_TOTAL, F.TYPE_THRUST_FORCE, F.TYPE_STABILITY])
            t, h, vz, vt = ts[F.TYPE_TIME], ts[F.TYPE_ALTITUDE], ts[F.TYPE_VELOCITY_Z], ts[F.TYPE_VELOCITY_TOTAL]
            import numpy as np
            ib = int(np.searchsorted(t, burn[mot])); isep = min(int(np.searchsorted(t, burn[mot] + SEP_DELAY)), len(t) - 1)
            stab = ts[F.TYPE_STABILITY]
            key = cs['key']
            out[key] = dict(motor=mot, wind=wind, rod=rod, mass_factor=cs.get('mass', 1.0), fan_factor=cs.get('fan', 1.0), impulse_factor=cs.get('imp', 1.0), events=events, max_alt_before_OR_stopped_m=float(d.getMaxAltitude()),
                            sep_t=float(t[isep]), sep_alt=float(h[isep]), sep_vz=float(vz[isep]),
                            max_speed=float(d.getMaxVelocity()), burnout_t=burn[mot],
                            burnout_alt=float(h[ib]), burnout_speed=float(vt[ib]),
                            launch_rod_clear_speed=float(d.getLaunchRodVelocity()),
                            time_to_apogee=float(d.getTimeToApogee()),
                            stack_CP_from_nose_m=cpx, stack_CG_from_nose_m=cgx, static_margin_cal=cal,
                            stack_CNalpha=cna,
                            stability_at_burnout_cal=float(stab[min(ib, len(stab) - 1)]),
                            booster=booster_branch(orh, sim),
                            min_stability_in_flight_cal=float(np.nanmin(stab[(t > 0.1) & (t < burn[mot])])) if np.any(np.isfinite(stab)) else None)
            with open(os.path.join(HERE, f'ts_{key}.csv'), 'w', newline='') as f:
                w = csv.writer(f); w.writerow(['t_s', 'alt_m', 'vz_ms', 'v_ms', 'thrust_N'])
                for row in zip(t, h, vz, vt, ts[F.TYPE_THRUST_FORCE]):
                    w.writerow([f'{x:.4f}' for x in row])
            if cs.get('save'):
                orh.save_doc(os.path.join(HERE, f'1A_stack_{mot}.ork'), doc)
            print(key, json.dumps(out[key]))
        # Hopper alone (1B / after separation): stability only
        fan = os.path.join(HERE, 'fan_hopper.eng'); fan_eng(fan, 0.0, t_cage=9.3, t_idle=9.3)
        rocket, fcid = build(core, None, fan, booster=False)
        cpx, cgx, cal, cna = stability(core, rocket, fcid)
        out['Hopper_alone'] = dict(CP_from_nose_m=cpx, CG_from_nose_m=cgx, static_margin_cal=cal, CNalpha=cna)
        doc = core.document.OpenRocketDocumentFactory.createDocumentFromRocket(rocket)
        orh.save_doc(os.path.join(HERE, '1B_hopper.ork'), doc)
        print('Hopper_alone', out['Hopper_alone'])
        out['openrocket_version'] = str(core.startup.Application.getVersion()) if hasattr(core.startup.Application, 'getVersion') else '24.12'
    json.dump(out, open(os.path.join(HERE, 'openrocket_results.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
