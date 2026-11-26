// 비교 화면 하나 — 애니메이션 glb(스킨 메시) 또는 BVH(골격만)를 궤도 카메라로 보여 주고 외부 시간으로 재생한다
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { BVHLoader } from "three/addons/loaders/BVHLoader.js";

export function createPane(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1000);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x556677, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.position.set(2, 4, 3);
  scene.add(sun);
  const grid = new THREE.GridHelper(4, 16, 0x888888, 0xbbbbbb);
  grid.material.opacity = 0.35; grid.material.transparent = true;
  scene.add(grid);

  const root = new THREE.Group();
  scene.add(root);
  let mixer = null, action = null, helper = null, joints = null, meshes = [];
  const state = { duration: 0, boneCount: 0 };

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);

  function clear() {
    if (mixer) mixer.stopAllAction();
    mixer = action = null;
    for (const o of [...root.children]) root.remove(o);
    if (helper) { scene.remove(helper); helper = null; }
    if (joints) { scene.remove(joints); joints = null; }
    meshes = []; state.duration = 0; state.boneCount = 0;
  }

  // 첫 프레임 기준으로 바닥(그리드)과 카메라를 맞춘다
  function frame(obj) {
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3();
    if (helper) helper.bones.forEach((b) => box.expandByPoint(b.getWorldPosition(new THREE.Vector3())));
    box.union(new THREE.Box3().setFromObject(obj, true));
    const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    const r = Math.max(size.x, size.y, size.z) || 1;
    grid.position.set(c.x, box.min.y, c.z); grid.scale.setScalar(r);
    controls.target.copy(c);
    camera.near = r / 100; camera.far = r * 100;
    camera.position.copy(c).add(new THREE.Vector3(0.9, 0.45, 1.6).normalize().multiplyScalar(r * 2.2));
    camera.updateProjectionMatrix(); controls.update();
  }

  function addSkeleton(rootBone) {
    helper = new THREE.SkeletonHelper(rootBone);
    helper.material.linewidth = 2; helper.material.depthTest = false; helper.renderOrder = 2;
    scene.add(helper);
    // 관절을 점으로도 찍어 얇은 선만으로 안 보이는 걸 막는다
    joints = new THREE.Points(new THREE.BufferGeometry().setFromPoints(helper.bones.map(() => new THREE.Vector3())),
      new THREE.PointsMaterial({ color: 0xff5a36, size: 7, sizeAttenuation: false, depthTest: false }));
    joints.renderOrder = 3; joints.frustumCulled = false;
    scene.add(joints);
    state.boneCount = helper.bones.length;
  }

  async function loadGlb(url) {
    clear();
    const gltf = await new GLTFLoader().loadAsync(url);
    root.add(gltf.scene);
    let skinned = null;
    gltf.scene.traverse((o) => { if (o.isMesh) meshes.push(o); if (o.isSkinnedMesh && !skinned) skinned = o; });
    const rootBone = skinned?.skeleton.bones[0] || gltf.scene.getObjectByProperty("isBone", true);
    if (rootBone) addSkeleton(gltf.scene);
    if (gltf.animations.length) {
      mixer = new THREE.AnimationMixer(gltf.scene);
      action = mixer.clipAction(gltf.animations[0]); action.play();
      state.duration = gltf.animations[0].duration;
    }
    if (mixer) mixer.setTime(0);
    frame(gltf.scene);
    return state;
  }

  async function loadBvh(url) {
    clear();
    const { skeleton, clip } = await new BVHLoader().loadAsync(url);
    const holder = new THREE.Group();
    holder.add(skeleton.bones[0]);
    holder.scale.setScalar(0.01); // SOMA BVH 는 cm 단위
    root.add(holder);
    addSkeleton(skeleton.bones[0]);
    mixer = new THREE.AnimationMixer(skeleton.bones[0]);
    action = mixer.clipAction(clip); action.play();
    state.duration = clip.duration;
    mixer.setTime(0);
    frame(holder);
    return state;
  }

  const tmp = new THREE.Vector3();
  return {
    state, loadGlb, loadBvh, clear,
    setTime(t) { if (mixer && state.duration) mixer.setTime(t % state.duration); },
    showBones(v) { if (helper) helper.visible = v; if (joints) joints.visible = v; },
    showMesh(v) { meshes.forEach((m) => { m.visible = v; }); },
    render() {
      controls.update();
      if (joints && helper) {
        const pos = joints.geometry.attributes.position;
        helper.bones.forEach((b, i) => { b.getWorldPosition(tmp); pos.setXYZ(i, tmp.x, tmp.y, tmp.z); });
        pos.needsUpdate = true;
      }
      renderer.render(scene, camera);
    },
  };
}
