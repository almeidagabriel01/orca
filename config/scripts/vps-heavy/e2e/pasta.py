"""Cada teste importa isto: no fim, também em falha ou SIGTERM, apaga as pastas temporárias que ele criou. KEEP=1 as mantém e diz onde estão."""
import atexit, glob, os, shutil, signal, sys, tempfile, time

MADE, OWNER, KEEP = [], os.getpid(), bool(os.environ.get("KEEP"))
real_make, real_rmtree = tempfile.mkdtemp, shutil.rmtree

def mkdtemp(*a, **kw): MADE.append(real_make(*a, **kw)); return MADE[-1]
def rmtree(p, *a, **kw): return None if str(p) in MADE else real_rmtree(p, *a, **kw)
def alive():  # processos do teste que ainda rodam: o caminho da pasta, que é único, está no comando ou no ambiente deles
    for d in glob.glob("/proc/[0-9]*"):
        try: text = open(d + "/cmdline", "rb").read() + open(d + "/environ", "rb").read()
        except OSError: continue
        if int(d[6:]) != OWNER and any(os.fsencode(m) in text for m in MADE): yield int(d[6:])
def clean():
    if os.getpid() != OWNER: return  # um filho por fork não apaga a pasta do pai
    if KEEP: print("pastas mantidas:", *MADE, file=sys.stderr); return
    os.chdir("/")
    for _ in range(20 if MADE else 0):  # quem sobrou vivo recriaria a pasta
        left = list(alive())
        for p in left:
            try: os.kill(p, signal.SIGKILL)
            except OSError: pass
        for d in MADE: real_rmtree(d, ignore_errors=True)
        if not left: break
        time.sleep(0.1)

tempfile.mkdtemp = mkdtemp  # o TemporaryDirectory também passa por aqui
if KEEP: shutil.rmtree = rmtree
atexit.register(clean)
for s in (signal.SIGTERM, signal.SIGHUP): signal.signal(s, lambda n, _: sys.exit(128 + n))
