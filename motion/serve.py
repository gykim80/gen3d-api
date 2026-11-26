# 모션 테스트 페이지 서버 — python3 motion/serve.py [포트] → http://127.0.0.1:8788
#   테스트(run) 목록 · 결과 파일 제공 · 페이지에서 새 파이프라인 실행(tests/motion-pipeline.py 를 백그라운드로)
import http.server, json, mimetypes, os, re, subprocess, sys, urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
VENDOR = os.path.join(ROOT, "gallery", "vendor")
OUT = os.path.expanduser(os.environ.get("GEN3D_OUTPUT_ROOT", "~/Desktop/ondo/output"))
RUNS = os.path.join(OUT, "motion")
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8788
NAME_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,39}$")
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("model/gltf-binary", ".glb")
procs = {}


def runs():
    res = []
    for d in sorted(os.listdir(RUNS)) if os.path.isdir(RUNS) else []:
        p = os.path.join(RUNS, d, "run.json")
        if not os.path.isfile(p):
            continue
        try:
            r = json.load(open(p))
        except ValueError:
            continue
        r["running"] = d in procs and procs[d].poll() is None
        r["mtime"] = os.path.getmtime(p)
        res.append(r)
    return sorted(res, key=lambda r: -r["mtime"])


class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=HERE, **kw)

    def _json(self, obj, code=200):
        b = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("content-type", "application/json; charset=utf-8")
        self.send_header("content-length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def _file(self, base, rel):
        p = os.path.realpath(os.path.join(base, rel))
        if not p.startswith(os.path.realpath(base) + os.sep) or not os.path.isfile(p):
            return self.send_error(404)
        self.send_response(200)
        self.send_header("content-type", mimetypes.guess_type(p)[0] or "application/octet-stream")
        self.send_header("content-length", str(os.path.getsize(p)))
        self.send_header("cache-control", "no-cache")
        self.end_headers()
        with open(p, "rb") as f:
            while chunk := f.read(1 << 20):
                self.wfile.write(chunk)

    def do_GET(self):
        path = urllib.parse.unquote(urllib.parse.urlparse(self.path).path)
        if path == "/api/runs":
            return self._json(runs())
        m = re.match(r"^/api/runs/([a-z0-9-]+)/log$", path)
        if m:
            p = os.path.join(RUNS, m.group(1), "pipeline.log")
            return self._json({"log": open(p).read()[-6000:] if os.path.exists(p) else ""})
        if path.startswith("/data/"):
            return self._file(OUT, path[6:])
        if path.startswith("/vendor/"):
            return self._file(VENDOR, path[8:])
        return super().do_GET()

    def do_POST(self):
        if urllib.parse.urlparse(self.path).path != "/api/runs":
            return self.send_error(404)
        try:
            b = json.loads(self.rfile.read(int(self.headers.get("content-length", 0))))
            name, image = b["name"].strip(), b["image_url"].strip()
            prompts = [p.strip() for p in b.get("prompts", []) if p.strip()][:6]
        except (ValueError, KeyError, AttributeError):
            return self._json({"error": "invalid_request", "message": "name · image_url 이 필요합니다"}, 400)
        if not NAME_RE.match(name):
            return self._json({"error": "invalid_name", "message": "이름은 영문 소문자·숫자·하이픈 40자 이내"}, 400)
        if not image.startswith(("http://", "https://")):
            return self._json({"error": "invalid_url", "message": "이미지는 공개 http(s) URL 이어야 합니다"}, 400)
        if name in procs and procs[name].poll() is None:
            return self._json({"error": "busy", "message": "이미 실행 중입니다"}, 409)
        os.makedirs(os.path.join(RUNS, name), exist_ok=True)
        args = [sys.executable, "-u", os.path.join(ROOT, "tests", "motion-pipeline.py"), name, image,
                *(prompts or ["An object walks forward."])]
        if b.get("kimodo_prompt", "").strip():
            args += ["--kimodo", b["kimodo_prompt"].strip()]
        log = open(os.path.join(RUNS, name, "pipeline.log"), "w")
        procs[name] = subprocess.Popen(args, cwd=ROOT, stdout=log, stderr=subprocess.STDOUT)
        self._json({"ok": True, "name": name}, 202)

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    print(f"motion test page → http://127.0.0.1:{PORT}  (data: {OUT})")
    http.server.ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
