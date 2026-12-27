"""Replay cronológico das chaves disponíveis no history.jsonl, sem rodar os comandos."""
import collections
import json
import os
import pathlib
import re
import runpy
import statistics
import sys
import tempfile
import pasta  # noqa: F401  apaga as pastas temporárias deste teste

def replay(script, path, since):
    history = collections.defaultdict(list)
    related = collections.defaultdict(list)
    peers = collections.defaultdict(list)  # mesma classe no projeto: o que estimate() usa sem parente de prefixo
    ratios = {True: [], False: []}
    memory, e2e = [], []
    executions = collections.Counter()
    with open(path) as lines:
        for line in lines:
            try:
                row = json.loads(line)
            except ValueError:
                continue
            if row.get("kind"): continue
            key = script["family_key"](row["k"])
            prefix = row.get("proj"), script["family_prefix"](key)
            kind = row.get("proj"), script["job_class"](key)
            if row["t"] >= since:
                if row.get("sha") and row.get("dkey"):
                    executions[row["sha"], row["dkey"]] += 1
                if row.get("rc") == 0:
                    # command: a chave gravada (linha antiga ainda tem a lista de arquivos que a família troca por <files>)
                    job = {"command": row["k"], "cwd": "/" + (row.get("proj") or "")}
                    est = script["estimate_family"](job, history[key], related[prefix] or (peers[kind] if kind[1] is not None else []))
                    ratio = row["durationS"] / max(1, est["durationS"])
                    ratios[bool(est["samples"])].append(ratio)
                    if est["samples"] and row["memMB"]: memory.append(est["memMB"] / row["memMB"])
                    group = next((rx for rx, _, _ in script["tune"]("classes") if re.search(rx, key)), "")
                    if "playwright" in group: e2e.append(ratio)
            history[key].append(row)
            if row.get("rc") == 0:
                related[prefix].append(row["durationS"])
                peers[kind].append(row["durationS"])
    for known, values in ratios.items():
        hits = sum(.5 <= r <= 1.5 for r in values)
        if values: print(f"histórico={known} n={len(values)} ±50%={hits}/{len(values)}={hits/len(values):.1%}")
    if e2e: print(f"e2e n={len(e2e)} subestimados >2x={sum(r > 2 for r in e2e)}/{len(e2e)}={sum(r > 2 for r in e2e)/len(e2e):.1%}")
    if memory: print(f"memória n={len(memory)} mediana pedido/pico={statistics.median(memory):.3f}")
    print(f"com SHA e dkey={sum(executions.values())} execuções repetidas={sum(n - 1 for n in executions.values())}")

if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as state:
        os.environ["HEAVY_STATE_DIR"] = state
        heavy = runpy.run_path(str(pathlib.Path(__file__).resolve().parents[1] / "vps-heavy"))
        replay(heavy, sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 0)
