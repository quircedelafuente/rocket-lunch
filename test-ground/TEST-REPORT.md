# 1A / 1B test-ground report (22 Dec 2026)

This report fills **section 14 "Simulation results"** of `../build-plan/1A-BUILD-PLAN.md`: 14.1, 14.2 and 14.3 below.

Everything here comes from simulation; nothing has flown yet. The results are only as good as the inputs: masses and thrust from the plan, motor curves from thrustcurve.org, and the estimates marked *(est.)*. Section 5 lists what the first real tests must measure.

## The answer on one page

1. **The plan as written (no link between Hopper and tower) does not catch reliably.**
   - 1B (fan only, indoors): **42 % caught, 49 % unsafe** (n = 2,000).
   - 1A: **0.2 % caught** (n = 1,000).
   - Why: the Hopper does not know where it is accurately enough. Optical flow drifts 5–19 cm during the hold, and the arms only leave about ±5 cm of room.
2. **Three changes fix it:**
   - (a) A **tower camera** (OpenMV or Pixy2 class) sees a marker on the Hopper and radios its x, y position. This replaces the "no link" baseline of plan §8.6.
   - (b) Move the **upper VL53L1X** to the centre line, 10 cm above the arms, and confirm for 0.1 s (not 0.2 s).
   - (c) The flight software in this folder: tuned gains, abort gates at every step, tilt gates measured relative to the wind lean, and a return above the tower top.
3. **1B with all three: 99.2 % caught [99.0–99.3 %], 0.7 % safe abort, 0.2 % unsafe [0.11–0.27 %]** (n = 10,000, wind 0–1 m/s, fresh seeds).
4. **1A (Klima D9 + fan, powered descent, GPS + flow + tower camera):**

| Wind | Caught | Safe abort | Unsafe | n |
|---|---|---|---|---|
| **0–2 m/s (the recommended limit)** | **93.4 % [92.7–94.1]** | 5.8 % | **0.8 %** | 5,000 |
| 0–4 m/s (the range we were asked to test) | 83.1 % [82.0–84.1] | 10.9 % | 6.0 % | 5,000 |

5. **Wind limit: attempt a catch only at mean wind ≤ 2 m/s.** At 3 m/s, 10 % of missions end unsafe. At 5 m/s and above, the Hopper cannot hold position near the tower at all: the intake's ram drag beats the vanes. The boost itself is fine up to 6 m/s.
6. **The boost is fine, and a longer rod is not needed for the D9.**
   - Stack margin is 2.6 calibres (OpenRocket); the lowest in 3 m/s wind is 1.9.
   - In 95 % of boosts the tilt stays under 2.3° and the vanes need under 16° of their 20°.
   - With a 0.7 m guided rod, the D9 leaves the rod at 4.5–5.0 m/s.
   - **For the B4 use ≥ 1.4 m guided:** with 0.7 m the vanes saturate for up to 0.7 s on slow B4 starts.
7. **Powered descent vs free-fall + brake:** the same within the noise: 83.1 % vs 82.1 % caught at 0–4 m/s. Free fall reaches 15.8 m/s on average and lost control twice in 2,000 runs. **Keep powered descent as the baseline.**
8. **Separation is clean.** The booster is 10 cm clear after 0.05 s on average (plan: about 0.2 s). There was **no recontact in 16,000 simulated boosts**.
9. **Klima B4-4 warning:** the booster reaches only about 16 m and lands at about 4.9 s. The B4-4's ejection would fire at about 5.4 s, so the streamer never opens. 1A with the B4 still catches **86.4 % [84.8–87.8]** at 0–4 m/s (97 % below 2 m/s).
10. **Hard numbers the build must meet:**
    - installed fan thrust ≥ 16.2 N (T/W ≥ 1.7)
    - vane force ≥ 75 % of the model
    - CG 218–278 mm above the vane-ring bottom
    - start every 1A flight with the pack ≥ 3.9 V per cell at rest

---

## 1. Tools used (all installed inside this folder, nothing system-wide)

| Tool | Version | Source | Size | Used for |
|---|---|---|---|---|
| OpenRocket | 24.12 | github.com/openrocket/openrocket, release-24.12 (SHA-256 matches the release) | 79 MB | stack stability, boost, separation, booster descent |
| Java runtime | Temurin JRE 17.0.21.1+2 | Adoptium (checksum verified) | 41 MB (130 MB unpacked) | runs OpenRocket headless |
| orhelper / JPype1 | 0.2.1 / 1.8.1 | PyPI, in `.venv` | small | drives OpenRocket from Python |
| numpy / scipy / matplotlib | 2.5.5 / 1.18.1 / 3.11.2 | PyPI, in `.venv` | ~150 MB | gain tuning (differential evolution), charts |
| Motor curves | Klima D9, Klima B4 (maker data); Estes D12, C6, E12 | thrustcurve.org API | KB | `motors/*.eng` |
| ArduPilot SITL | Copter-4.6.3 source + Python deps | github.com/ArduPilot/ardupilot | 1.1 GB + 145 MB | **not built** (see below) |
| Our 6-DOF simulator | `sim6dof/` | written for this project | 0.2 MB | whole-mission Monte Carlo, 10 cores |

**ArduPilot SITL** did not build on this Mac. `waf configure` works, but `waf copter` hangs inside ArduPilot's DroneCAN code generator, which keeps spawning Python 3.14 worker processes. It was stopped at the 40-minute time box. `tools/README.md` gives the exact Linux commands for the students, including `sim_vehicle.py -v ArduCopter -f singlecopter`. Use SITL to rehearse the Lua state machine and the parameter file. It does not model our vanes, grid fins or tower; this simulator does.

## 2. What the simulator models (`sim6dof/`)

- **Body:** rigid body with 6 degrees of freedom at 200 Hz. Mass, CG and inertia change as the motor burns. Hopper 975 g, stack 1,112 g, body Ø82.
- **EDF:**
  - Thrust ∝ (battery voltage)², with spool-up/down lag.
  - Intake momentum (ram) drag ṁ·v, plus gyroscopic and spool torques.
  - Battery: 6S with sag. Hover current is 28.2 A, against the plan's 28 A.
- **Steering:**
  - 4 exhaust vanes: one pair gives 2.24 N at 15° in hover.
  - Grid fins modelled fin by fin with stall: one pair gives 0.588 N at 20 m/s, matching the plan's 0.59 N.
  - Servo speed, latency and travel limits.
- **Aerodynamics and wind:** OpenRocket's CNα for the stack, crossflow drag, wind with 15–30 % gusts and shear.
- **Solid motor and booster:**
  - Thrust curve from the file; impulse ±7 %; misalignment up to 0.5°.
  - Launch rod with a guided length.
  - Booster: 2.7 N push (×0.5–1.5), then tumbling plus a streamer.
- **Sensors (each with noise and bias):**
  - IMU and compass.
  - GPS (±1 m wander) outdoors; barometer.
  - MTF-01 range (8 m) and optical flow.
  - Tower camera: 1 cm + 1 cm per metre noise, 70 ms delay, 5 % dropouts.
  - Optional: UWB, or the tower VL53L1X range sent by radio.
- **Flight software:**
  - Like ArduPilot plus a Lua mission script: per-axis Kalman filter; position → velocity → attitude → rate cascade; mixer.
  - Mission phases with gates and abort → divert → safe landing, as in SPACEX-LESSONS.
- **Tower:**
  - Two VL53L1X sensors with a cone field of view; servo-driven arms.
  - Geometric checks for: arm strike, tower strike, closing early or late, pin off the pad, contact speed, tilt and yaw.
- **Outcomes:**
  - CATCH.
  - ABORT_SAFE: diverted and landed away from the tower. This counts as safe.
  - Unsafe failures: strike, missed pins, crash, timeout.
- **Self-checks:** `python3 sim6dof/selftest.py` prints **ALL PASS** (re-run after the last code change at 06:10). It checks:
  - free fall, energy, hover thrust = weight
  - hover current vs the plan
  - angular momentum
  - motor impulses vs the files
  - vane and grid-fin forces vs the plan
  - battery curve

---

## 14. Simulation results

### 14.1 OpenRocket

- **Model files:** `openrocket/1A_stack_Klima_D9.ork`, `1A_stack_Klima_B4.ork` and `1B_hopper.ork`, built by `openrocket/build_and_sim.py` (OpenRocket 24.12). Raw numbers are in `openrocket/openrocket_results.json`.
- **Inputs:**
  - Hopper 975 g, stack 1,112 g, Ø82 tube, 18 mm motor mount (plan values).
  - The fan is entered as a second motor: 15.3 N through the cage until separation, then 4.5 N *(est.)*.
  - Motor curves from thrustcurve.org; streamer Cd 0.8 *(est.)*.
- **Stack CP and CG:** CP 530 mm and CG 310 mm from the nose, so CP − CG = 220 mm = **2.62 calibres at lift-off** and **2.66 at burn-out** (D9). CNα is 7.93.
- **Hopper alone is −2.68 calibres** (CP 42 mm, CG 262 mm from the nose), so it is unstable without active control. OpenRocket has no active control and stops 0.1–0.45 s after separation ("tumbling under thrust"). That is expected. The Hopper's flight after separation comes from the 6-DOF (14.2).

| Case | Lift-off margin | Min. margin in flight | Rod exit (1.0 m) | Burn-out | Separation (burn-out + 0.3 s) | Booster apogee |
|---|---|---|---|---|---|---|
| **D9, calm** | **2.62 cal** | 2.63 | **5.79 m/s** | **27.0 m/s at 32.7 m** (2.30 s) | 28.0 m/s at 40.9 m | **61.4 m** |
| D9, 3 m/s wind | 2.62 | **1.94** | 5.79 | 27.9 m/s at 28.7 m | 20.5 m/s (vertical) at 34.9 m | 46.7 m |
| **B4, calm** | **2.67** | 2.68 | **4.31 m/s** | **10.1 m/s at 7.1 m** (1.36 s) | 11.3 m/s at 10.3 m | **15.8 m** |
| B4, 3 m/s wind | 2.67 | 1.93 | 4.31 | 9.8 m/s at 7.0 m | 9.1 m/s at 9.7 m | 13.4 m |
| D12 (reference) | 2.55 | 2.58 | 6.43 | 21.1 m/s at 18.9 m | 22.2 m/s at 25.4 m | 40.8 m |

- **Rod-exit speed:**

| Rod | Klima D9 | Klima B4 |
|---|---|---|
| 0.7 m | 4.96 m/s | — |
| 1.0 m | 5.79 m/s | 4.31 m/s |
| 1.5 m | 6.79 m/s | — |
| 2.0 m | 7.64 m/s | 5.86 m/s |

- **Booster under its streamer:**
  - It hits the ground at about **9.2 m/s**; the modelled streamer slows it only a little *(Cd est.)*.
  - D9 drift: 0.8 m in calm air, **37.7 m in 3 m/s wind**.
  - B4: the booster lands at 4.9 s, before the B4-4 ejection (about 5.4 s), so it falls at about 9.1 m/s with no streamer. Drift is 2.7 m in calm air, 11.4 m in 3 m/s wind.
  - Speed at ejection was not extracted.
- **Sensitivity (D9, calm):**

| Change | Burn-out speed | Booster apogee |
|---|---|---|
| none (reference) | 27.0 m/s | 61.4 m |
| mass −10 % | 31.5 m/s | 72.1 m |
| mass +10 % | 23.2 m/s | 52.0 m |
| fan thrust −20 % | 21.0 m/s | 46.4 m |
| fan thrust +20 % | 33.0 m/s | 75.7 m |
| motor impulse −7 % | 25.8 m/s | 58.4 m |

  The margin stays between 2.56 and 2.70 calibres in every case.
- **Cross-check with the 6-DOF** (`charts/openrocket_vs_6dof_D9.png`):
  - With fan ram drag switched off (OpenRocket's assumption), our simulator gives **26.1 m/s at 32.2 m** against OpenRocket's 27.0 m/s at 32.7 m. That is within 3.5 %.
  - With ram drag on (our default), the 6-DOF gives **19.6 m/s at 26.3 m** (mean of 5,000 randomised flights; 5–95 %: 17.2–22.3 m/s).
  - Real EDFs lose thrust with airspeed, so the truth is probably between the two. Measure it (section 5).

### 14.2 Monte Carlo catch simulator

**Disturbances randomised in every run:**
- wind (0–1 m/s indoors, 0–4 or 0–2 m/s outdoors), direction, gusts 15–30 %
- mass ±5 %, CG ±10 mm (and 2 mm off-axis), inertia ±15 %
- fan thrust ±10 %, spool lag ×0.7–1.5
- vane force ×0.75–1.25, fin force ×0.7–1.3, vane trim ±1°, servo speed and latency
- battery charge 80–100 % and internal resistance ±30 %
- motor impulse ±7 % and misalignment, booster mass ±10 %, separation push ×0.5–1.5
- every sensor's noise ×0.7–1.5, flow scale error ±5 %
- tower sensor noise and dropouts, arm close time 0.10–0.25 s, latencies

**Seeds and statistics:** validation seeds (500000 and up) were never used in tuning (seeds 1000 and up). Intervals are 95 % Wilson intervals; they cover sampling error only, not model error.

**A. 1B (fan only, indoors, wind 0–1 m/s)**

| Configuration | n | Caught | Safe abort | Unsafe |
|---|---|---|---|---|
| **Plan baseline** (flow only, no link, plan tower sensors, hand-set gains) | 2,000 | **42.1 %** [40.0–44.3] | 9.2 % | **48.6 %** |
| Tower radios only its VL53L1X range (y fix, no camera) | 1,000 | 75.2 % [72.4–77.8] | 4.9 % | 19.9 % |
| Tower camera, but plan tower sensors (upper at x 52 mm, 0.2 s confirm) | 1,000 | 96.2 % [94.8–97.2] | 1.5 % | 2.3 % |
| **Recommended** (camera + upper VL53L1X moved + 0.1 s confirm + tuned gains) | **10,000** | **99.2 % [99.0–99.3]** | **0.7 %** | **0.2 %** [0.11–0.27] |

- **Plan baseline, failures ranked:**
  1. the Hopper hits an open arm: 29.8 %
  2. it hits the tower column: 13.7 %
  3. the arms close on the vane-ring blisters: 3.7 %
  4. missed pins: 1.4 %

  Pin scatter at contact is σ 4.4 cm, against about ±5 cm of room.
- **Recommended, causes ranked:**
  - unsafe: tower strike, 0.17 %
  - safe aborts: translate abort 0.41 %, hold timeout 0.19 %, gate not met 0.06 %
- **Catch quality (recommended):**
  - pin offset at contact: σ 1.5 cm in x and in y
  - heading error: σ 4.5°, worst 20°
  - contact speed: 0.33 m/s on average, worst 0.45 m/s
  - tilt at contact: ≤ 5.5°
  - 3.1 % of catches needed the one allowed retry
  - lowest pack voltage: 21.6 V
- Chart: `charts/catch_dispersion_top_view.png`.

**B. 1A (whole mission)**

| Configuration | Wind | n | Caught | Safe abort | Unsafe |
|---|---|---|---|---|---|
| Plan baseline (GPS + flow, no link) | 0–4 | 1,000 | 0.2 % | 83.4 % | 16.4 % |
| **D9, powered descent, recommended** | **0–2** | **5,000** | **93.4 % [92.7–94.1]** | **5.8 %** | **0.8 %** [0.6–1.1] |
| D9, powered descent, recommended | 0–4 | 5,000 | 83.1 % [82.0–84.1] | 10.9 % | 6.0 % |
| D9, **free fall + landing burn**, recommended | 0–4 | 2,000 | 82.1 % [80.4–83.7] | 11.6 % | 6.3 % |
| **B4**, powered descent, recommended | 0–4 | 2,000 | 86.4 % [84.8–87.8] | 7.0 % | 6.7 % |
| D9, powered, with UWB as well as the camera | 0–4 | 1,000 | 87.6 % [85.4–89.5] | 5.9 % | 6.5 % |

- **Caught, by wind band** (D9 powered, 0–4 m/s run):

| Wind band | Caught |
|---|---|
| 0–1 m/s | 94.8 % |
| 1–2 m/s | 92.8 % |
| 2–3 m/s | 87.2 % |
| 3–4 m/s | 56.6 % |

- **Failures ranked** (D9, 0–4 m/s):
  - unsafe: tower strike 5.1 %, arm strike 0.8 %, early close 0.1 %
  - safe aborts:
    - translate abort 2.9 %
    - pins passed with no close, then climbed out: 2.5 %
    - hold timeout 1.7 %
    - return timeout 1.6 %
    - gate abort 1.6 %
- **Boost and separation** (D9, 5,000 runs; mean, with the 5–95 % range):

| Quantity | Value |
|---|---|
| Rod exit (0.7 m guided) | 4.46 m/s (3.70–4.91) |
| Burn-out | 19.6 m/s at 26.3 m |
| Separation | 19.4 m/s at 29.3 m |
| Hopper apogee | 63.9 m (51.6–78.3; max 93 m) |
| Max tilt in the boost | 1.3° (95 %: 2.3°; max 4.2°) |
| Vane deflection demanded in the boost | 95 %: 16° of 20° |
| Booster 10 cm clear after | 0.05 s (max 0.06 s) |
| Recontacts | 0 |
| Powered descent speed | 4.5 m/s (max 5.0 m/s) |
| Free-fall top speed | 15.8 m/s (max 18.1 m/s) |

- **B4:**
  - Rod exit 3.1 m/s (0.7 m); separation at 9.5 m and 8.5 m/s; Hopper apogee 21 m.
  - Caught: 97 % at 0–1 m/s, 97.8 % at 1–2 m/s, 88.8 % at 2–3 m/s.
- Note: the 6-DOF booster (a simple tumbling model) peaks lower than OpenRocket's booster, which flies stable on its fins. **Use OpenRocket's booster numbers** (61 m, 0.8–38 m drift).
- Charts: `charts/traces_1A_D9.png` (altitude, speed, tilt, fan thrust, battery for a whole mission); `charts/trajectory_examples_1B.png` (a catch, a safe abort and a failure, top and side view).

**C. Wind sweep** (fixed mean wind with gusts on top; 400 missions per point; `charts/success_vs_wind.png`)

| Mean wind | 1B caught / unsafe | 1A (D9) caught / unsafe |
|---|---|---|
| 0 m/s | 98.3 % / 0 % | 96.0 % / 0 % |
| 1 m/s | 98.8 % / 0.3 % | 92.5 % / 0.5 % |
| 2 m/s | 98.0 % / 1.3 % | 91.2 % / 2.0 % |
| 3 m/s | 84.5 % / 9.0 % | 79.7 % / 10.2 % |
| 4 m/s | 48.2 % / 30.0 % | 26.8 % / 29.2 % |
| 5 m/s | 6.5 % / 45 % | 0.3 % / 70 % (loss of control while hovering) |
| 6–8 m/s | ≤ 0.7 % / ≥ 66 % | 0 % / 100 % (crashes in transit and divert; at 8 m/s also in coast) |

**D. Rod length and vane authority in the boost** (200 boosts per point, vanes active from lift-off; `charts/rod_length_boost_tilt.png`)

| Rod (guided) | D9 rod exit | D9 tilt, 95th percentile (0 / 3 / 6 m/s) | B4 rod exit | B4 tilt, 95th percentile | B4 vane saturation |
|---|---|---|---|---|---|
| 0.7 m | 4.5 m/s | 2.1° / 2.4° / 3.7° | 3.2 m/s | 2.1° / 2.1° / 2.2° | **up to 0.7 s** (demand up to 55°) |
| 1.4 m | 6.0 m/s | 2.0° / 2.4° / 4.0° | 4.4 m/s | 2.0° / 2.0° / 2.4° | ≤ 0.015 s in 0–3 m/s |
| 1.9 m | 6.7 m/s | 2.0° / 2.4° / 4.0° | 5.1 m/s | 2.0° / 2.0° / 2.3° | ≤ 0.045 s |

- **Answer to the plan's risk question:** at the D9's 2.3 g boost the vanes have enough authority. The 95th-percentile demand is 14–16° of 20°, and they saturate only in 6 m/s wind. A longer rod does not reduce tilt for the D9; the vanes already hold it.
- For the **B4**, a slow start leaves the vanes saturated for up to 0.7 s on a 0.7 m rod. A 1.4 m rod removes that.

**E. Sensitivity: the hard numbers** (1B, 400 missions each unless noted)

| Value changed | Results |
|---|---|
| **Installed fan thrust** (nominal 18.05 N, T/W 1.89) | 14.4 N (T/W 1.5): 51 % caught, 25 % unsafe. 13.4 N and below: fails. The model then hovers just above the stand until timeout; it is not certain whether that is real or a stand-model artefact. The validated set covered 16.2–19.9 N at 99 %. **Rule: ≥ 16.2 N (1.65 kgf) installed, T/W ≥ 1.7.** |
| **Vane force** (as a fraction of the model) | 0.6: 89 % caught, 0.3 % unsafe. 0.5: 60 % / 7 %. 0.4: 29 % / 24 %. The validated set covered 0.75–1.25. **Rule: measured vane force ≥ 1.7 N per pair at 15° in hover (75 % of 2.24 N).** |
| **CG height** (nominal 238 mm above the vane-ring bottom) | 198 mm: 92.5 % caught (more aborts). 218 mm: 98.8 %. 258 mm: 99.5 %. 278 mm: 99.5 %. **Rule: CG 218–278 mm.** |
| **Start charge, 1B** | 45 %: 98.5 %. 55 %: 99.0 %. 65 %: 99.8 %. A 1B flight is short (about 12 s). |
| **Start charge, 1A** (0–2 m/s, 300 runs each) | 45 % (3.79 V/cell): **36.7 % caught, 50 % unsafe**: the battery runs flat in the divert or landing. 55 % (3.83 V): 94.0 %. 65 % (3.88 V): 94.7 %. **Rule: start every 1A flight at ≥ 3.9 V per cell at rest (full charge preferred). Lowest in-flight voltage seen: 20.6 V (3.43 V per cell under load).** |

**F. Tuning**
- Method: differential evolution (scipy) on 10 values; 201 evaluations × 100 missions with common random numbers.
- Cost = (aborts + 1.5 × unsafe) / runs. It fell from 0.785 (hand-set) to **0.490**.
- Tuning ran before the camera and the other fixes, on the "y fix only" sensors. The gains below were then validated unchanged on fresh seeds. **They are a starting point for the real vehicle, not final values.**

| Value | Hand-set | Tuned | Where it goes |
|---|---|---|---|
| Position P (horizontal) | 1.5 | **1.81** | ArduPilot `PSC_POSXY_P` |
| Velocity P / I (horizontal) | 3.5 / 1.0 | **4.41 / 2.04** | `PSC_VELXY_P` / `PSC_VELXY_I` (check units) |
| Rate P (roll/pitch) | 22 | **34.2** | `ATC_RAT_RLL_P` / `ATC_RAT_PIT_P`: start lower and raise on the tether |
| Descent speed at the catch | 0.30 m/s | **0.22 m/s** | `LAND_SPEED` = 22 cm/s |
| Translate speed | 0.15 m/s | **0.23 m/s** | Lua script |
| Pins above the arm plane during the approach | 0.25 m | **0.17 m** | Lua script |
| Hold point, distance out from the catch point | 0.40 m | **0.44 m** | Lua script |
| Gate: position | 0.05 m | **0.054 m** | Lua script |
| Abort: position | 0.08 m | **0.087 m** | Lua script |
| Arm opening angle | 35° | **62°** | tower servo |

  With pins 0.17 m above the arms, the lower body slides **between** the open arms. The arms close around the body under the pins, and the Hopper then settles onto them, as Mechazilla does.
- **Flight-software changes made after the first validation run** (their results are in `runs/first_validation_superseded/`; there, 1B was 94.6 % and 1A at 0–2 m/s was 86.0 %):
  - The tilt gates measure tilt relative to a 2 s average, so a steady lean into the wind does not cause an abort. At 2 m/s this took 1B from 77 % to 96 % caught.
  - The height tolerance in hold and gate went from 5 cm to 8 cm.
  - In 1A, the Hopper returns 1.5 m up, above the tower top, before stepping down.
  - Launch detection: 1.2 g or climbing faster than 1 m/s. At the old 1.5 g, the B4 + fan at prespin (about 1.35 g) was never detected.
  - Two changes were tried and **rejected**, because they made 3 m/s wind worse: a tower-side abort limit, and "back away before climbing" in an abort.

### 14.3 Comparison with the hand estimates in this plan

| Quantity | This plan (est.) | Simulation | Action |
|---|---|---|---|
| Burn-out speed / height (D9) | 26 m/s / 28 m | OpenRocket (static fan): 27.0 m/s / 32.7 m. 6-DOF with fan ram drag: 19.6 m/s / 26.3 m (mean) | Use the plan's value as the upper bound. Measure fan thrust in moving air (section 5) to settle it. |
| Apogee (D9) | ≈ 60 m | Booster 61.4 m (OpenRocket). Hopper 63.9 m mean, 78 m at 95 %, 93 m max (6-DOF) | Field and waiver must allow **≥ 100 m**. Plan the booster recovery area for 40 m drift at 3 m/s. |
| Rod-exit speed (0.7 m guided) | ≈ 4 m/s | 4.96 m/s (OpenRocket); 4.46 m/s mean, 3.70 at 5 % (6-DOF). B4: 3.1 m/s | Enough for the D9 (the vanes hold attitude). **Use ≥ 1.4 m guided for the B4.** |
| Booster push from exhaust | 2.7 N | Used as given, randomised ×0.5–1.5; no recontact in 16,000 boosts | Measure on the thrust stand with the cage. |
| Separation clear time | ≈ 0.2 s | 0.05 s to 10 cm clear (max 0.06 s) | No change. Release the latch within about 0.05 s of burn-out detection. |

---

## 3. Rules that come out of this (proposals for sections 1–12 of the plan)

1. **Wind:**
   - Catch attempts only at mean wind **≤ 2 m/s** (handheld anemometer at 1 m, 1-minute average).
   - Prefer ≤ 1 m/s for the first catches.
   - Never fly the Hopper outside in more than 4 m/s.
2. **Hopper–tower link becomes part of the baseline** (this changes §8.6): a tower camera (OpenMV or Pixy2 class) on the mast tracks a marker on the Hopper and sends x, y by ESP-NOW to the board. Without it, 1B catches 42 % and 1A 0.2 %.
3. **Tower sensors** (this changes §8.5): put the upper VL53L1X on the centre line, 10 cm above the arm plane. Close when both see the body for **0.1 s**. Open the arms to **62°**.
4. **Approach:**
   - Hold 0.44 m out from the catch point, with the pins 0.17 m above the arms.
   - Translate in at 0.23 m/s.
   - Settle 0.8 s at the gate.
   - Descend at 0.22 m/s (`LAND_SPEED` 22).
5. **Gates and aborts** (Lua; every one leads to climb, then retry once, then divert and land away from the tower):
   - **Hold → translate:** position error < 8 cm, speed < 0.12 m/s and height within 8 cm, held for 0.8 s. Abort after 10 s.
   - **During translate:** abort if more than 8.7 cm off the line, ahead of the target by more than 8.7 cm, or tilt more than 8° from the wind-trim tilt.
   - **Gate:** within 5.4 cm, speed < 0.12 m/s, tilt within 5° of trim, heading within 8°, height within 8 cm, battery > 25 %, held for 0.8 s. Abort if any is broken by the abort limit, or after 6 s.
   - **Descent:** abort before commit (pins 3 cm above the upper sensor) on position > 8.7 cm, speed > 0.25 m/s or tilt > 8° from trim.
6. **Thrust-to-weight:** installed fan thrust ≥ 16.2 N (T/W ≥ 1.7 at 975 g). Weigh every added gram against it.
7. **Vanes:** ≥ 1.7 N per pair at 15° in hover. Below that, do not attempt catches.
8. **CG:** 218–278 mm above the vane-ring bottom; nominal is 238 mm.
9. **Battery:** 1A only from ≥ 3.9 V per cell at rest (full charge preferred). 1B from ≥ 3.8 V per cell.
10. **Rod:** D9 with ≥ 0.7 m guided (1.0 m preferred); B4 with ≥ 1.4 m guided.
11. **1A descent:** powered descent at 4–5 m/s is the baseline. Free fall + landing burn gives the same catch rate, so it is not worth the extra risk.
12. **B4-4 first flights:** the booster comes down without a streamer, at about 9 m/s from about 16 m. Plan the safe area for that, or buy a shorter delay.

## 4. Honest limits

- **It is a model.** Several of its key numbers are estimates *(est.)*, and the randomisation covers some of that uncertainty but not all:
  - vane force and lift slope (randomised ±25 %)
  - grid-fin coefficients
  - fan thrust in moving air (ram drag)
  - streamer Cd
  - spool time constants
  - the "thrust through the cage" factor
- **Not modelled:**
  - ground effect, and the fan jet and wake interacting with the tower column and the floor near the tower
  - real indoor air currents beyond 0–1 m/s gusty wind
  - structural flex
  - servo failure
  - impact dynamics at the pins; contact is a geometric check with speed and tilt limits
- **Sensor models are simple:**
  - The tower camera is an assumed sensor (1 cm + 1 cm/m noise, 70 ms, 5 % dropouts). It has **not been tried on real hardware**, and sunlight outdoors may make it worse.
  - MTF-01 flow on a plain gym floor may drift more than modelled.
- **ArduPilot was not in the loop** (SITL did not build here). Our controller only resembles ArduPilot's. The flight software is given the true maximum thrust of each randomised vehicle, which is like ArduPilot after it has learned the hover throttle.
- **The 6-DOF booster model is crude** (tumbling point mass). Use OpenRocket for the booster.
- **Tuning** used 100-mission batches on an older sensor set; the gains are not optimal for the final set.
- **Process notes on the runs:**
  - The validation ran once with the final code.
  - The B4 cases were re-run after the launch-detection fix. The D9 runs used the old 1.5 g threshold, which never failed for the D9 (0 launch-detection failures in 14,000 D9 validation runs).
  - Some 1B sensitivity cases started while that one-line change was being saved. It only affects 1A launch detection.
- **The confidence intervals cover sampling only,** not whether the model is right.

## 5. What the first real tests must measure (to replace the estimates)

1. **Fan:**
   - Thrust vs throttle and voltage on a scale, bare and through the cage, with the battery that will fly. Must give ≥ 16.2 N installed.
   - Spool-up and spool-down time (phone video of the scale).
   - Current at hover.
2. **Fan thrust in moving air,** for the ram drag: thrust at 0, 5 and 10 m/s, from a car-top rig on a calm day or a strong fan blower. This settles burn-out at 20 m/s vs 27 m/s.
3. **Vane force per degree** at hover throttle on the bench: must be ≥ 1.7 N per pair at 15°.
4. **Hopper mass, CG height and inertia** (bifilar pendulum).
5. **Servo speed and latency** under load: vanes and arm servo. Arm close time at 62° (the model uses 0.10–0.25 s).
6. **MTF-01:** hover drift over 10–20 s on the real floor, and position-hold RMS with ArduPilot.
7. **Tower camera:** detection rate, x/y noise and latency of the Hopper marker at 0.4–2 m, indoors and outdoors; ESP-NOW delay.
8. **VL53L1X:** readings against the real (painted) body at 5–20 cm; dropout rate; cone width.
9. **Site wind** at 1 m and the gust factor, before every session.
10. **Separation:** latch release time and clear time with a 240 fps phone video; booster push on the stand.
11. **Streamer:** descent rate in a drop test from a height, which gives the booster's impact speed.
12. **Battery:** voltage under hover current over 60 s; internal resistance.

Feed the measured values into `sim6dof/params.py` (VEHICLE and SENSORS), re-run `run_all.py`, and only then try the first tethered catch.

## 6. How to rerun everything

```
cd "Aerospace Club/team-projects/test-ground"
python3 -m venv .venv && .venv/bin/pip install numpy scipy matplotlib JPype1 orhelper   # once
.venv/bin/python sim6dof/selftest.py                    # physics self-checks: must print ALL PASS
cd openrocket && ../.venv/bin/python build_and_sim.py && cd ..   # OpenRocket cases (needs tools/OpenRocket-24.12.jar + tools/jre)
cd sim6dof && ../.venv/bin/python run_all.py            # whole Monte Carlo campaign + all charts (about 1 h on 10 cores)
../.venv/bin/python run_all.py --quick                  # the same with 10x fewer missions (about 6 min)
../.venv/bin/python run_all.py --only val_1B sens       # only some cases (by name prefix)
python3 tune.py --n 100 --iters 4                       # re-tune the gains (about 1 h), then rerun run_all.py
```

- Results go to `runs/` (`summary.json` holds every rate and interval; `run_all.log` has one line per case).
- Charts go to `charts/`.
- One logged mission: `python3 -c "from core import run_one; print(run_one('1A', 1))"`, run inside `sim6dof/`.

**Charts:**

| File | Shows |
|---|---|
| `charts/success_vs_wind.png` | catch, safe abort and unsafe vs wind, for 1B and 1A |
| `charts/catch_dispersion_top_view.png` | where the body met the arms (top view, arm pads, tower) |
| `charts/trajectory_examples_1B.png` | a catch, an abort and a failure, top and side view |
| `charts/traces_1A_D9.png` | altitude, speed, tilt, fan thrust and battery over a whole 1A mission |
| `charts/openrocket_vs_6dof_D9.png` | boost: OpenRocket vs our simulator |
| `charts/rod_length_boost_tilt.png` | boost tilt vs rod length and wind |
