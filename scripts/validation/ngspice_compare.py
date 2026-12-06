#!/usr/bin/env python3
"""Compare EEVL DC operating points against ngspice (external reference only).

Usage: python3 scripts/validation/ngspice_compare.py [netlist_dir] [--reltol X] [--tol 1e-6]
Exit codes: 0 all within tolerance, 1 mismatch or error, 2 ngspice not on PATH.
"""
import argparse, glob, json, os, re, shutil, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
NODE_RE = re.compile(r'^\s*(v\(([^)]+)\))\s*=\s*([-+0-9.eE]+)\s*$', re.M)


def ngspice_op(cir, reltol):
    """Run ngspice in batch mode on a temp copy with a control block that prints node voltages."""
    with open(cir, encoding='utf8') as fh:
        lines = fh.read().splitlines()
    body = [l for l in lines if l.strip().lower() != '.end']
    extra = ['.options reltol=%g vntol=1e-12 abstol=1e-15' % reltol,
             '.control', 'op', 'print all', '.endc', '.end']
    with tempfile.TemporaryDirectory(prefix='ngspice_') as tmp:
        path = os.path.join(tmp, 'deck.cir')
        with open(path, 'w', encoding='utf8') as fh:
            fh.write('\n'.join(body + extra) + '\n')
        proc = subprocess.run(['ngspice', '-b', path], capture_output=True, text=True, timeout=120)
    volts = {'0': 0.0}
    for _, node, val in NODE_RE.findall(proc.stdout + proc.stderr):
        volts[node.lower()] = float(val)
    return volts


def eevl_op(cir, reltol):
    script = os.path.join(HERE, 'eevl_op.mjs')
    proc = subprocess.run(['node', script, cir, '--reltol', repr(reltol)],
                          capture_output=True, text=True, timeout=120, cwd=REPO)
    if proc.returncode != 0:
        raise RuntimeError('eevl_op.mjs failed for %s: %s' % (cir, proc.stderr.strip()))
    return json.loads(proc.stdout)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('netlist_dir', nargs='?', default=os.path.join(REPO, 'tests', 'fixtures', 'nonlinear-dc'))
    ap.add_argument('--reltol', type=float, default=1e-9)
    ap.add_argument('--tol', type=float, default=1e-6)
    a = ap.parse_args()

    if shutil.which('ngspice') is None:
        print('ngspice not found on PATH: install ngspice to run this external reference comparison.', file=sys.stderr)
        return 2

    files = sorted(glob.glob(os.path.join(a.netlist_dir, '*.cir')))
    if not files:
        print('no .cir files in %s' % a.netlist_dir, file=sys.stderr)
        return 1
    worst, failed = 0.0, False
    for cir in files:
        name = os.path.basename(cir)
        try:
            ref = ngspice_op(cir, a.reltol)
            eevl = eevl_op(cir, a.reltol)
        except Exception as exc:  # report and continue with other fixtures
            print('%s: ERROR %s' % (name, exc))
            failed = True
            continue
        ev = {k.lower(): v for k, v in eevl['nodeVoltages'].items()}
        print('%s (EEVL converged=%s, iterations=%s)' % (name, eevl['converged'], eevl['iterations']))
        for node in sorted(set(ref) | set(ev)):
            if node not in ref or node not in ev:
                print('  %-8s missing in %s' % (node, 'ngspice' if node not in ref else 'EEVL'))
                failed = True
                continue
            absd = abs(ev[node] - ref[node])
            rel = absd / max(abs(ref[node]), 1e-12)
            worst = max(worst, rel)
            flag = '' if rel <= a.tol else '  <-- FAIL'
            if rel > a.tol:
                failed = True
            print('  %-8s ngspice=%-14.9g eevl=%-14.9g abs=%.3e rel=%.3e%s' % (node, ref[node], ev[node], absd, rel, flag))
        if not eevl['converged']:
            failed = True
    print('worst relative difference: %.3e (tol %.1e)' % (worst, a.tol))
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
