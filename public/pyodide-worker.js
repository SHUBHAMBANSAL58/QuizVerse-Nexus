/* eslint-disable no-undef */
// Dedicated Pyodide Web Worker for ScientificComputingStudio (JupyterLite-style browser kernel)
const PYODIDE_INDEX_URL = 'https://cdn.jsdelivr.net/pyodide/v0.27.4/full/';

let pyodide = null;
let initPromise = null;

async function ensurePyodide() {
  if (pyodide) return pyodide;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    self.postMessage({
      type: 'status',
      status: 'loading',
      message: 'Loading Python 3.12 WebAssembly kernel (Pyodide)...',
    });
    importScripts(PYODIDE_INDEX_URL + 'pyodide.js');
    const instance = await self.loadPyodide({ indexURL: PYODIDE_INDEX_URL });
    await instance.runPythonAsync(`
import sys, io, json, base64

_qvn_plots = []

def qvn_plot(title, series, kind="line", x_label="X", y_label="Y"):
    _qvn_plots.append({
        "id": f"qvn-plot-{len(_qvn_plots) + 1}",
        "kind": kind,
        "title": str(title),
        "xLabel": str(x_label),
        "yLabel": str(y_label),
        "series": series,
    })

def _qvn_reset_plots():
    _qvn_plots.clear()
`);
    pyodide = instance;
    self.postMessage({
      type: 'status',
      status: 'ready',
      message: 'Python 3.12 (Pyodide WASM) ready',
    });
    return instance;
  })().catch((err) => {
    initPromise = null;
    self.postMessage({
      type: 'status',
      status: 'error',
      message: err && err.message ? err.message : 'Failed to load Pyodide WebAssembly kernel.',
    });
    throw err;
  });

  return initPromise;
}

self.onmessage = async (event) => {
  const msg = event.data || {};
  if (msg.type === 'init') {
    try {
      await ensurePyodide();
    } catch {
      // status error already posted
    }
    return;
  }

  if (msg.type === 'reset') {
    try {
      const py = await ensurePyodide();
      await py.runPythonAsync(`
_keep = {'__builtins__', '__name__', '__doc__', 'sys', 'io', 'json', 'base64', '_qvn_plots', 'qvn_plot', '_qvn_reset_plots'}
for _k in list(globals().keys()):
    if _k not in _keep:
        del globals()[_k]
_qvn_reset_plots()
`);
      self.postMessage({ type: 'reset_ok' });
    } catch (err) {
      self.postMessage({
        type: 'status',
        status: 'error',
        message: err && err.message ? err.message : 'Kernel reset failed.',
      });
    }
    return;
  }

  if (msg.type === 'execute') {
    const { id, code } = msg;
    const t0 = performance.now();
    try {
      const py = await ensurePyodide();
      self.postMessage({ type: 'status', status: 'running', message: 'Executing Python cell...' });

      const cleanCode = String(code || '');
      // Load scientific wheels lazily only when imported
      if (/\b(?:matplotlib|numpy|scipy|pandas|sympy)\b/.test(cleanCode)) {
        self.postMessage({
          type: 'status',
          status: 'loading',
          message: 'Loading imported scientific packages (NumPy/Matplotlib)...',
        });
        await py.loadPackagesFromImports(cleanCode);
        if (/\bmatplotlib\b/.test(cleanCode)) {
          await py.runPythonAsync(`
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
plt.close('all')
`);
        }
        self.postMessage({ type: 'status', status: 'running', message: 'Executing Python cell...' });
      }

      py.globals.set('_qvn_user_code', cleanCode);

      const resultJson = await py.runPythonAsync(`
_qvn_reset_plots()
_stdout_buf = io.StringIO()
_stderr_buf = io.StringIO()
_old_out, _old_err = sys.stdout, sys.stderr
sys.stdout, sys.stderr = _stdout_buf, _stderr_buf
_exec_error = None
try:
    exec(compile(_qvn_user_code, '<cell>', 'exec'), globals())
except Exception as _exc:
    import traceback
    _exec_error = traceback.format_exc()
finally:
    sys.stdout, sys.stderr = _old_out, _old_err

if 'matplotlib.pyplot' in sys.modules:
    import matplotlib.pyplot as _plt
    for _fig_num in list(_plt.get_fignums()):
        _fig = _plt.figure(_fig_num)
        _png_buf = io.BytesIO()
        _fig.savefig(_png_buf, format='png', bbox_inches='tight', dpi=120)
        _png_buf.seek(0)
        _b64 = base64.b64encode(_png_buf.read()).decode('ascii')
        _qvn_plots.append({
            "id": f"mpl-fig-{_fig_num}",
            "kind": "png_base64",
            "title": f"Matplotlib Figure {_fig_num}",
            "xLabel": "",
            "yLabel": "",
            "series": [],
            "pngBase64": _b64,
        })
    _plt.close('all')

json.dumps({
    "ok": _exec_error is None,
    "stdout": _stdout_buf.getvalue(),
    "stderr": (_stderr_buf.getvalue() + (_exec_error or "")),
    "plots": list(_qvn_plots),
})
`);
      const parsed = JSON.parse(resultJson);
      const durationMs = Math.round(performance.now() - t0);
      self.postMessage({
        type: 'status',
        status: 'ready',
        message: 'Python 3.12 (Pyodide WASM) ready',
      });
      self.postMessage({
        type: 'result',
        id,
        ok: Boolean(parsed.ok),
        stdout: String(parsed.stdout || ''),
        stderr: String(parsed.stderr || ''),
        plots: Array.isArray(parsed.plots) ? parsed.plots : [],
        durationMs,
      });
    } catch (err) {
      const durationMs = Math.round(performance.now() - t0);
      self.postMessage({
        type: 'status',
        status: 'ready',
        message: 'Python 3.12 (Pyodide WASM) ready',
      });
      self.postMessage({
        type: 'result',
        id,
        ok: false,
        stdout: '',
        stderr: err && err.message ? err.message : 'Pyodide execution failed.',
        plots: [],
        durationMs,
      });
    }
  }
};
