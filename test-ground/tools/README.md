# Tools in this folder (downloaded 22 Dec 2026; big files are git-ignored)

| Tool | Version | Source (official) | Size | Check |
|---|---|---|---|---|
| OpenRocket | 24.12 (stable), `OpenRocket-24.12.jar` | github.com/openrocket/openrocket/releases/tag/release-24.12 | 79 MB | SHA-256 4959b72f…c4f897 matches the GitHub release digest |
| Java runtime | Eclipse Temurin JRE 17.0.21.1+2, macOS arm64 (`jre/`) | api.adoptium.net (Adoptium) | 41 MB download, 130 MB unpacked | SHA-256 398046…8f8311 matches Adoptium's published checksum |
| orhelper + JPype1 | 0.2.1 / 1.8.1 (in `../.venv`) | PyPI | small | used to drive OpenRocket from Python |
| ArduPilot source | tag Copter-4.6.3 (`ardupilot/`, shallow clone with submodules) | github.com/ArduPilot/ardupilot | 1.1 GB | SITL build did NOT finish on this Mac (see below) |
| ArduPilot Python deps | `apvenv/` (empy 3.3.4, pexpect, future, pymavlink, dronecan) | PyPI | 145 MB | |

Motor thrust curves (RASP .eng) are in `../motors/`, downloaded from thrustcurve.org's API:
Klima D9 (manufacturer data, 2026), Klima B4 (manufacturer data), Estes D12, C6 and E12 (NAR certification data).

## ArduPilot SITL on macOS: why it stopped, what to do instead

- `./waf configure --board sitl` works with this Mac's Apple clang 17.
- `./waf copter` hangs at step 7/7 inside ArduPilot's DroneCAN code generator (`modules/DroneCAN/dronecan_dsdlc/dronecan_dsdlc.py`).
  It uses Python `multiprocessing.Pool`; on macOS with Python 3.14 (start method "spawn") the generator kept spawning
  worker processes and never finished (watched for 25 min, also from a path without spaces). Not fixed: time-boxed.
- **Do this instead (about 30 min, recommended):** on a Linux PC/VM (Ubuntu 22.04 or 24.04, e.g. the lab PC or a free VM):
  ```
  git clone --recurse-submodules https://github.com/ArduPilot/ardupilot.git && cd ardupilot
  git checkout Copter-4.6.3 && git submodule update --init --recursive
  Tools/environment_install/install-prereqs-ubuntu.sh -y && . ~/.profile
  ./waf configure --board sitl && ./waf copter
  sim_vehicle.py -v ArduCopter -f singlecopter --console --map
  ```
  (`singlecopter` is ArduPilot's SITL frame for one motor + flaps; check the frame list with `sim_vehicle.py --help` if the name differs.)
- On the Mac, a second option is Python 3.11 or 3.12 in the venv (older default behaviour of the generator is untested here).
- Use SITL to rehearse the Lua state machine (phases, gates, abort/divert) and the parameter file before flying; it does not
  model our vanes, grid fins or the tower, which is what `../sim6dof` is for.
