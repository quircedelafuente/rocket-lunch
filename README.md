# Rocket Lunch: toy-scale rocket catch

Small working versions of big aerospace systems: a 3D-printable two-stage rocket (solid booster + ducted-fan upper stage) that is caught by tower arms, an air-table orbit demo, and a power-beaming demo.

## sim/ — 3D simulation (in the browser)
Four tabs: 1A two-stage rocket, 1B fan-only rocket, air table (debris / enemy satellite / our tug), power beam. Every parameter (battery voltage, motor size, wind, gains) can be changed in the panel.

Run it: `cd sim && python3 -m http.server 8000`, then open http://localhost:8000

## test-ground/ — testing ground
- `sim6dof/`: our own 6-DOF flight simulator + Monte Carlo (launch, separation, descent, catch). Rerun everything: `python3 sim6dof/run_all.py`. Self-test: `python3 sim6dof/selftest.py`.
- `openrocket/`: OpenRocket 24.12 models and results (stability, rod exit, apogee).
- `TEST-REPORT.md`: results. Short version: with a tower camera link, the fan-only rocket is caught 99.2 % of the time indoors, the two-stage 93.4 % at wind ≤ 2 m/s (simulation, not yet real flights).
- `charts/`: results charts. `tools/README.md`: how to install the tools and run ArduPilot SITL on Linux.
