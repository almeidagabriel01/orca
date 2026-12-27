#!/usr/bin/env python3
# 03:11 de 21/12: job barrado pelo script depois da vaga do Orca (strict) ficava "running" lá e segurava vaga e grupo.
# Com o Orca dando a vaga na hora, o wrapper devolve a vaga enquanto a medição roda e pede de novo, no mesmo lugar, quando pode.
import json, os, subprocess, sys, tempfile, time
import pasta  # noqa: F401  apaga as pastas temporárias deste teste
from pathlib import Path

SCRIPT = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "vps-heavy"

def wait_for(pred, s=30):
    until = time.monotonic() + s
    while not pred():
        if time.monotonic() > until: raise TimeoutError(pred)
        time.sleep(.2)

def main(root):
    cfg, jobs, calls = root / "config", root / "jobs", root / "calls.log"
    cfg.mkdir()
    for k, v in (("fake-mem", 200000), ("fake-cpu", 1), ("fake-ncpu", 64), ("fake-total-mb", 256000)): (root / k).write_text(str(v))
    orca = root / "orca"
    orca.write_text(f"""#!/bin/sh
echo "$*" >> {calls}
[ "$2" = lease ] || exit 0
n=$(grep -c '^queue lease' {calls})
echo '{{"id":"L'$n'","status":"waiting"}}'
echo '{{"id":"L'$n'","status":"running"}}'
exec sleep 300
""")
    orca.chmod(0o700)
    (cfg / "native.json").write_text(json.dumps({"orca": str(orca), "offload": False, "tune": {"unknownGapS": 0, "strictAlone": True},
        "brake": {"cgroup": False, "countOutside": False, "diskMinGB": 0, "sustainS": 0, "stallSustainS": 0, "relieveS": 0}}))
    env = {**os.environ, "HEAVY_STATE_DIR": str(root), "VPS_HEAVY_NATIVE": "1", "ORCA_BACKGROUND_LAUNCH": "1"}
    subprocess.run([SCRIPT, "ls"], env=env, capture_output=True, timeout=30)  # cria as pastas do estado
    meas = subprocess.Popen(["sleep", "300"])
    (jobs / f"{meas.pid}.json").write_text(json.dumps({"pid": meas.pid, "status": "running", "command": "node perf/medir.mjs", "alone": True,
        "cwd": str(root), "sched": 2, "startedAt": time.time(), "queuedAt": time.time(), "est": {"memMB": 500, "cpu": 1, "durationS": 600, "samples": 4}}))
    w = subprocess.Popen([SCRIPT, "--no-dedupe", "--group", "e2e", "--", "sh", "-c", f"echo rodou > {root}/rodou.txt"], env=env, cwd=root,
                         stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    try:
        log = lambda: calls.read_text().splitlines() if calls.exists() else []
        wait_for(lambda: any(l.startswith("queue release --job L1") for l in log()))
        row = json.loads((jobs / f"{w.pid}.json").read_text())
        assert row["status"] == "waiting" and row.get("nativeId") is None and row.get("lastWait") == "strict", row
        time.sleep(3)
        assert sum(l.startswith("queue lease") for l in log()) == 1, ("pediu de novo com a medição rodando", log())
        assert w.poll() is None and not (root / "rodou.txt").exists(), (w.poll(), log(), w.stderr.read() if w.poll() is not None else "")
        print("PASS barrado pela medição depois da vaga: devolve a vaga e não pede de novo", flush=True)
        meas.kill(); meas.wait(); (jobs / f"{meas.pid}.json").unlink()
        assert w.wait(timeout=30) == 0, w.stderr.read()
        leases = [l for l in log() if l.startswith("queue lease")]
        assert len(leases) == 2 and "--queued-at-ms" in leases[1] and "--group e2e" in leases[1], leases
        assert (root / "rodou.txt").read_text().strip() == "rodou"
        print("PASS medição acabou: pede de novo no mesmo lugar e roda", flush=True)
    finally:
        for p in (w, meas):
            if p.poll() is None: p.kill()

if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as d:
        try: main(Path(d))
        except Exception as e: print(f"FAIL {type(e).__name__}: {e}", flush=True); sys.exit(1)
