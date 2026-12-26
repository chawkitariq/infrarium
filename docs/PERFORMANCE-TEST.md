# Early performance test: the 3D scene

Status: **built, waiting for a real Windows computer**. It is the first task of Milestone 1, before any real interface is built on the scene. It may change how the scene is made, but is not product code.

## Question

Can Electron with React Three Fiber show a few thousand blocks smoothly on modest Windows, macOS and Linux machines, and what must we do when it cannot?

## Scene

Generated from a fixed seed, so every machine draws the same thing.

| Size | Blocks | Zones | Links | Moving particles |
|---|---|---|---|---|
| S | 300 | 15 | 400 | 200 |
| **M (target)** | 3,000 | 100 | 4,000 | 1,000 |
| L | 10,000 | 300 | 13,000 | 3,000 |

20 % ghosts, 5 % highlighted, readable labels for the 50 nearest blocks. A scripted camera runs for 30 seconds per size: overview, dive, two full turns, back out, then 5 seconds idle.

Two builds are compared: one mesh per block, as a baseline, and instanced meshes. The R3F guide advises staying below 1,000 draw calls, ideally a few hundred, so the baseline is expected to fail at size M.

## Machines

| System | Modest reference | Also |
|---|---|---|
| Windows 11 | Laptop about 6 years old, integrated graphics, 8 GB | Virtual machine without GPU |
| macOS | Oldest available Apple Silicon, or an Intel model | |
| Linux | Integrated Intel or AMD graphics, X11 and Wayland | Software rendering forced |

Hosted CI machines are not representative for frame rate. There, only draw calls, memory and correctness are checked.

## Pass criteria at size M

| Measure | Target | Unacceptable |
|---|---|---|
| Frame time, 95th percentile while moving | ≤ 33 ms | > 50 ms |
| Longest freeze | ≤ 200 ms | > 500 ms |
| Draw calls | ≤ 300 | > 1,000 |
| First usable image after data arrives | ≤ 3 s | > 6 s |
| Memory, all app processes | ≤ 800 MB | > 1.5 GB |
| Frames drawn while idle | 0 per second | Continuous |
| Click to selection | ≤ 100 ms | > 250 ms |

These thresholds are my proposal, not measurements.

## Techniques, in order

1. Instanced meshes by shape, one buffer for links, particles animated on the GPU.
2. Draw only on change (`frameloop="demand"`).
3. Lower resolution while moving, then restore it.
4. Group distant zones into a single block with a count.
5. Limit labels to the nearest and selected items.
6. Offer 2D automatically when acceleration is missing or frames stay slow, and say so.

## Result and decision

The world was drawn again for the new interface. The test now measures that one: 300, 3,000 and 10,000 things in nested places, with about four links for three things. The table of the first version is kept below it.

**New world, without any graphics card** (software drawing on a 4-core cloud machine, short run, middle of three):

| Things | 95 % of frames within | Draw calls | Frames while idle | Click to selection | Memory |
|---|---|---|---|---|---|
| 300 | 50 ms | 10 | 0 | 62 ms | 595 MB |
| 3,000 | 83 ms | 10 | 0 | 103 ms | 621 MB |
| 10,000 | 167 ms | 10 | 0 | 187 ms | 695 MB |

The time targets are for real graphics cards, and are **still not measured on one**.

### First version of the world

As built, moving dashes on the links stand in for particles, drawn by the graphics card. Timeline scrubbing is left out because the timeline does not exist yet.

First result, **without any graphics card** (software drawing on a 4-core cloud machine, 4 seconds per size). It shows the cost to the processor, not what a person will see:

| Blocks | 95 % of frames within | Draw calls | Frames while idle | Memory |
|---|---|---|---|---|
| 300 | 104 ms | 2 | 0 | 599 MB |
| 3,000 | 134 ms | 2 | 0 | 618 MB |
| 10,000 | 179 ms | 2 | 0 | 649 MB |
| 3,000, one mesh per block | 109 ms | 3,003 | 0 | 628 MB |

Without a graphics card, instancing brings no speed: its gain is on real cards, which the Windows run must confirm.

The test prints a JSON report with machine, graphics driver, renderer and measures. Reports go in `docs/perf/`.

- **Pass on all three systems:** continue as planned.
- **Pass only with grouping:** make grouping the default above a measured size.
- **Fail on one system:** 2D becomes the default there, and I come back to you before going further.

**Available machine:** the owner tests on Windows only. The 3D view on real macOS and Linux machines therefore stays **untested** until someone with such a machine runs it. No account or credentials are involved.
