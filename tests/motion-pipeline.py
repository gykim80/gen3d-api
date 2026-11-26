# 모델링 → 리깅 → 애니메이션 한 번에 — Hunyuan3D(메시) → UniRig(리깅) → UniMate(애니메이션) + Kimodo(같은 동작 비교)
#   python3 tests/motion-pipeline.py <이름> <이미지 URL> "<UniMate 프롬프트>"... [--kimodo "<Kimodo 프롬프트>"]
#   단계 결과는 ~/Desktop/ondo/output/motion/<이름>/run.json 에 쌓이고, 다시 실행하면 끝난 단계는 건너뛴다
import json, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib.util

spec = importlib.util.spec_from_file_location("e2e", os.path.join(os.path.dirname(__file__), "e2e-remote.py"))
e2e = importlib.util.module_from_spec(spec)
sys.argv, argv = sys.argv[:1], sys.argv[1:]  # e2e-remote 의 __main__ 이 돌지 않게
spec.loader.exec_module(e2e)

if "--kimodo" in argv:
    i = argv.index("--kimodo")
    kimodo_prompt, argv = argv[i + 1], argv[:i] + argv[i + 2:]
else:
    kimodo_prompt = None
name, image, *prompts = argv
prompts = prompts or ["An object walks forward."]
RUN = os.path.expanduser(f"~/Desktop/ondo/output/motion/{name}")
os.makedirs(RUN, exist_ok=True)
state_path = f"{RUN}/run.json"
state = json.load(open(state_path)) if os.path.exists(state_path) else {"name": name, "image": image, "steps": {}}
state["prompts"], state["kimodo_prompt"] = prompts, kimodo_prompt
json.dump(state, open(state_path, "w"), ensure_ascii=False, indent=1)


def step(key, model, urls, params):
    done = state["steps"].get(key)
    if done and done.get("status") == "succeeded":
        print(f"[{key}] 이미 완료 — {done['id']}")
        return done
    # 페이지가 진행 단계를 보여 줄 수 있게 실행 중 표시를 먼저 남긴다
    state["steps"][key] = {"model": model, "status": "running"}
    json.dump(state, open(state_path, "w"), ensure_ascii=False, indent=1)
    j = e2e.run(model, urls, params)
    if not j:
        sys.exit(f"[{key}] 제출 실패")
    state["steps"][key] = {k: j.get(k) for k in ("id", "model", "status", "files", "info", "error")}
    state["steps"][key]["dir"] = f"{model}-{j['id']}"
    json.dump(state, open(state_path, "w"), ensure_ascii=False, indent=1)
    if j["status"] != "succeeded":
        sys.exit(f"[{key}] 실패: {j.get('error')}")
    return state["steps"][key]


mesh = step("mesh", "hunyuan3d-2.1", [image], {"texture": True})
rig = step("rig", "unirig", [f"job://{mesh['id']}/textured.glb"], {"seed": 42})
anim = step("unimate", "unimate", [f"job://{rig['id']}/rigged.glb"], {"prompts": prompts, "num_repetitions": 2})
if kimodo_prompt:
    step("kimodo", "kimodo", [], {"prompt": kimodo_prompt, "num_samples": 2, "duration": 4.0})
json.dump(state, open(state_path, "w"), ensure_ascii=False, indent=1)
print("완료 →", state_path)
