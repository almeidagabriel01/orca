"""Ajuda das suítes do Mac: uma passada da fila para um só job, escrito direto no estado, sem processo de verdade."""
import json
from pathlib import Path

def passada(s, fake="4242"):  # s: os globais do script; devolve move(pid, conf, fresh) -> (pedido de ida, motivo de ficar)
    alive = s["alive"]
    s["ls_rows"] = lambda maxage=30: []  # o ls de verdade apagaria o job sem processo; sem previsão
    s["alive"] = lambda p: str(p) == fake or alive(p)
    def move(p, conf, fresh=False):
        f, req, order = Path(s["JOBS"]) / f"{p}.json", Path(s["MOVE"]) / str(p), s["read_order"]
        d = json.loads(f.read_text()); mac, why = s["mac_elig"](conf, d["argv"], d)
        f.write_text(json.dumps({**d, "mac": mac, "macWhy": why})); req.unlink(missing_ok=True)
        s["read_order"] = lambda: [str(p)]
        try: s["mac_pass"](p, conf, fresh)
        finally: s["read_order"] = order
        got = json.loads(req.read_text()) if req.exists() else None
        req.unlink(missing_ok=True)
        return got, json.loads(f.read_text()).get("macWhy")
    return move
