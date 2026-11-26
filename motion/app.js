// 모션 테스트 페이지 — 테스트 목록 · 단계 카드 · UniMate/Kimodo 동기 재생 비교 · 새 테스트 실행
import { createPane } from "/pane.js";

const $ = (s) => document.querySelector(s);
const STEPS = [
  { key: "mesh", title: "① 메시", sub: "Hunyuan3D 2.1" },
  { key: "rig", title: "② 리깅", sub: "UniRig" },
  { key: "unimate", title: "③ 애니메이션", sub: "UniMate" },
  { key: "kimodo", title: "비교", sub: "Kimodo" },
];
const fileUrl = (st, f) => `/data/gen3d/${encodeURIComponent(st.dir)}/${encodeURIComponent(f)}`;

const A = createPane($("#pane-a canvas")), B = createPane($("#pane-b canvas"));
let runs = [], cur = null, t = 0, playing = true, speed = 1, last = performance.now();

function msg(pane, text) { pane.querySelector(".pane-msg").textContent = text || ""; }

async function refresh(keepSelection = true) {
  runs = await (await fetch("/api/runs")).json();
  $("#runs").replaceChildren(...runs.map((r) => {
    const li = document.createElement("li");
    const b = document.createElement("button");
    const done = STEPS.filter((s) => r.steps[s.key]?.status === "succeeded").length;
    const run = Object.values(r.steps).find((s) => s.status === "running");
    b.innerHTML = `${r.name}<small>${r.running || run ? `실행 중 · ${run ? run.model : "준비"}` : `완료 단계 ${done}/${r.kimodo_prompt ? 4 : 3}`}</small>`;
    b.setAttribute("aria-current", String(cur?.name === r.name));
    b.onclick = () => select(r.name);
    li.append(b);
    return li;
  }));
  if (!runs.length) { $("#steps").innerHTML = `<p class="hint">아직 테스트가 없습니다. 왼쪽에서 새 테스트를 실행하세요.</p>`; return; }
  const name = keepSelection && cur ? cur.name : runs[0].name;
  const fresh = runs.find((r) => r.name === name) || runs[0];
  if (!cur || JSON.stringify(fresh.steps) !== JSON.stringify(cur.steps)) select(fresh.name);
}

function stepCard(r, s) {
  const st = r.steps[s.key];
  const div = document.createElement("div");
  div.className = "step";
  const status = st?.status || (s.key === "kimodo" && !r.kimodo_prompt ? "생략" : "대기");
  const sec = st?.info?.sec ?? (st?.info?.shape_sec != null ? Math.round(st.info.shape_sec + st.info.texture_sec) : null);
  div.innerHTML = `<div class="t">${s.title}<span class="badge ${st?.status || ""}">${status}</span></div>
    <div class="d">${s.sub}${sec != null ? ` · ${sec}초` : ""}${st?.error ? `<br>${st.error.slice(0, 120)}` : ""}</div>`;
  if (s.key === "mesh") div.insertAdjacentHTML("afterbegin", `<img alt="입력 이미지" src="${r.image}" loading="lazy">`);
  const view = { mesh: "textured.glb", rig: "rigged.glb" }[s.key];
  if (st?.status === "succeeded" && view) {
    const b = document.createElement("button");
    b.textContent = s.key === "rig" ? "골격 보기" : "메시 보기";
    b.onclick = () => showStatic(st, view);
    div.append(b);
  }
  return div;
}

async function showStatic(st, f) {
  msg($("#pane-a"), "불러오는 중…");
  const s = await A.loadGlb(fileUrl(st, f));
  msg($("#pane-a"), "");
  $("#clip-a").value = "";
  $("#pane-a h3").textContent = `${f === "rigged.glb" ? "리깅 결과" : "메시"} · 관절 ${s.boneCount}개`;
}

function select(name) {
  cur = runs.find((r) => r.name === name);
  document.querySelectorAll("#runs button").forEach((b) => b.setAttribute("aria-current", String(b.firstChild.textContent === name)));
  $("#steps").replaceChildren(...STEPS.map((s) => stepCard(cur, s)));
  const um = cur.steps.unimate, km = cur.steps.kimodo;
  const ua = (um?.files || []).filter((f) => f.endsWith(".glb"));
  const kb = (km?.files || []).filter((f) => f.endsWith(".bvh"));
  fillClips($("#clip-a"), ua, um, "UniMate 결과가 아직 없습니다");
  fillClips($("#clip-b"), kb, km, cur.kimodo_prompt ? "Kimodo 결과가 아직 없습니다" : "이 테스트는 Kimodo 비교를 하지 않습니다(사람형 전용)");
  loadA(); loadB();
}

function fillClips(sel, files, st, empty) {
  sel.replaceChildren(...files.map((f) => new Option(clipLabel(f, st), f)));
  sel.hidden = !files.length;
  msg(sel.closest(".pane"), files.length ? "" : empty);
}

// UniMate 파일명에는 프롬프트 순번이 붙는다 — 매니페스트가 있으면 프롬프트 문장으로 보여 준다
function clipLabel(f, st) {
  const prompts = st?.info?.prompts || (st?.info?.prompt ? [st.info.prompt] : []);
  const hit = prompts.find((p) => f.toLowerCase().includes(p.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 20)));
  return hit ? `${hit} — ${f}` : f;
}

async function loadA() {
  const f = $("#clip-a").value;
  if (!f) return;
  msg($("#pane-a"), "불러오는 중…");
  try { const s = await A.loadGlb(fileUrl(cur.steps.unimate, f)); $("#pane-a h3").textContent = `UniMate · 관절 ${s.boneCount}개`; msg($("#pane-a"), ""); }
  catch (e) { msg($("#pane-a"), `불러오지 못함: ${e.message}`); }
  syncTransport();
}

async function loadB() {
  const f = $("#clip-b").value;
  if (!f) return;
  msg($("#pane-b"), "불러오는 중…");
  try { const s = await B.loadBvh(fileUrl(cur.steps.kimodo, f)); $("#pane-b h3").textContent = `Kimodo · SOMA ${s.boneCount}관절`; msg($("#pane-b"), ""); }
  catch (e) { msg($("#pane-b"), `불러오지 못함: ${e.message}`); }
  syncTransport();
}
$("#clip-a").onchange = loadA;
$("#clip-b").onchange = loadB;

const dur = () => Math.max(A.state.duration, B.state.duration) || 1;
function syncTransport() { t = 0; }
$("#play").onclick = () => { playing = !playing; $("#play").setAttribute("aria-pressed", String(playing)); $("#play").textContent = playing ? "일시정지" : "재생"; };
$("#scrub").oninput = (e) => { t = (e.target.value / 1000) * dur(); };
$("#speed").onchange = (e) => { speed = Number(e.target.value); };
$("#bones").onchange = (e) => { A.showBones(e.target.checked); B.showBones(e.target.checked); };
$("#mesh").onchange = (e) => { A.showMesh(e.target.checked); };
document.addEventListener("keydown", (e) => { if (e.key === " " && !e.target.matches("input, textarea, select, button")) { e.preventDefault(); $("#play").click(); } });

function loop(now) {
  requestAnimationFrame(loop);
  if (playing) t = (t + ((now - last) / 1000) * speed) % dur();
  last = now;
  A.setTime(t); B.setTime(t);
  if (playing) $("#scrub").value = Math.round((t / dur()) * 1000);
  $("#time").textContent = `${t.toFixed(1)}s`;
  A.render(); B.render();
}
requestAnimationFrame(loop);

$("#new-form").onsubmit = async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const body = { name: fd.get("name"), image_url: fd.get("image_url"), kimodo_prompt: fd.get("kimodo_prompt"),
    prompts: String(fd.get("prompts")).split("\n") };
  const r = await fetch("/api/runs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  $("#form-msg").textContent = r.ok ? "시작했습니다. 단계가 끝날 때마다 자동으로 갱신됩니다(메시~애니메이션 약 5~10분)." : j.message;
  if (r.ok) { cur = { name: body.name, steps: {} }; setTimeout(() => refresh(true), 1500); }
};

refresh(false);
setInterval(() => refresh(true), 15000);
