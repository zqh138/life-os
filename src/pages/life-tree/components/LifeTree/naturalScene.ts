import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Tree } from '@dgreenheck/ez-tree';
import { fitDistance, placeCallout } from '../../lib/sceneMath';
import { foliageMeaning, inheritProjects, type TreePick } from '../../lib/treeMeaning';
import type { Branch, RootNode } from '../../lib/types';

type GeneratedBranch = Parameters<Tree['generateBranch']>[0];
type Skeleton = { parent: number; level: number; centers: THREE.Vector3[]; faceStart: number; faceEnd: number };
type LeafSurface = { node: number; ordinal: number; faceStart: number; faceEnd: number };
type Label = { point: THREE.Vector3; button: HTMLButtonElement; leader: HTMLSpanElement };

export class InteractiveTree extends Tree {
  skeleton: Skeleton[] = [];
  surfaces: LeafSurface[] = [];
  private parents = new WeakMap<GeneratedBranch, number>();
  private current = 0;
  override generate() {
    // loadPreset also generates once. Face ownership must describe only the
    // current mesh, never retain triangles or anchors from the previous preset.
    this.skeleton = [];
    this.surfaces = [];
    this.parents = new WeakMap();
    this.current = 0;
    super.generate();
  }
  override generateBranch(branch: GeneratedBranch) {
    const start = this.branches.verts.length / 3;
    const queued = this.branchQueue.length;
    this.current = this.skeleton.length;
    const node: Skeleton = { parent: this.parents.get(branch) ?? -1, level: branch.level, centers: [], faceStart: this.branches.indices.length / 3, faceEnd: 0 };
    this.skeleton.push(node);
    super.generateBranch(branch);
    // EZ Tree queues children breadth-first. Record exact genealogy as they are queued.
    for (const child of this.branchQueue.slice(queued)) this.parents.set(child, this.current);
    node.faceEnd = this.branches.indices.length / 3;
    for (let ring = 0; ring <= branch.sectionCount; ring++) {
      const center = new THREE.Vector3();
      for (let segment = 0; segment < branch.segmentCount; segment++) {
        const offset = (start + ring * (branch.segmentCount + 1) + segment) * 3;
        center.add(new THREE.Vector3(...this.branches.verts.slice(offset, offset + 3)));
      }
      node.centers.push(center.divideScalar(branch.segmentCount));
    }
  }
  override generateLeaf(origin: THREE.Vector3, orientation: THREE.Euler) {
    const faceStart = this.leaves.indices.length / 3;
    super.generateLeaf(origin, orientation);
    this.surfaces.push({ node: this.current, ordinal: this.surfaces.length, faceStart, faceEnd: this.leaves.indices.length / 3 });
  }
}

export function createNaturalScene(viewport: HTMLDivElement, layer: HTMLDivElement, onPick: (pick: TreePick) => void, onHint: (hint: string) => void) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#eef3e5');
  scene.fog = new THREE.Fog('#eef3e5', 260, 520);
  const camera = new THREE.PerspectiveCamera(34, 1, .1, 600);
  const tree = new InteractiveTree();
  tree.loadPreset('Oak Medium');
  Object.assign(tree.options.branch, {
    length: { 0: 29, 1: 18, 2: 12, 3: 7.5 }, radius: { 0: 1.45, 1: .79, 2: .67, 3: .65 },
    sections: { 0: 16, 1: 12, 2: 7, 3: 4 }, segments: { 0: 14, 1: 10, 2: 6, 3: 4 },
    children: { 0: 7, 1: 5, 2: 3 }, start: { 1: .42, 2: .2, 3: .22 }, angle: { 1: 57, 2: 49, 3: 36 },
    gnarliness: { 0: .015, 1: .1, 2: .14, 3: .085 }, taper: { 0: .71, 1: .56, 2: .71, 3: .94 },
  });
  tree.options.seed = 35729;
  Object.assign(tree.options.leaves, { count: 14, size: 2.6, sizeVariance: .75, tint: 0xeff3c3 });
  tree.options.bark.tint = 0xf1d4a8;
  tree.generate();
  const bark = tree.branchesMesh.material as THREE.MeshPhongMaterial;
  const foliage = tree.leavesMesh.material as THREE.MeshPhongMaterial;
  bark.shininess = foliage.shininess = 0;
  tree.leavesMesh.receiveShadow = false;
  scene.add(tree);
  const rootGroup = new THREE.Group();
  scene.add(rootGroup);
  scene.add(new THREE.HemisphereLight('#fff9e8', '#82906b', 2.45), new THREE.AmbientLight('#fff8de', 1.2));
  const sun = new THREE.DirectionalLight('#fff1cc', 2.4);
  sun.position.set(-24, 40, 24);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 38, bottom: -22, near: 1, far: 95 });
  sun.shadow.bias = -.0004;
  sun.shadow.normalBias = .15;
  scene.add(sun);
  const fill = new THREE.DirectionalLight('#deeddb', 1.05);
  fill.position.set(20, 20, -30);
  scene.add(fill);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1000, 1000), new THREE.MeshLambertMaterial({ color: '#dce4c8' }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -.25;
  ground.receiveShadow = true;
  scene.add(ground);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.4;
  viewport.prepend(renderer.domElement);
  renderer.domElement.setAttribute('aria-label', '拖动旋转大树；点树干编辑种子，点枝叶查看项目与行动，点根查看原则');
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = .07;
  controls.enablePan = false;
  controls.minDistance = 24;
  controls.maxDistance = 250;
  controls.minPolarAngle = .65;
  controls.maxPolarAngle = 1.48;
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const labels: Label[] = [];
  let owners: (Branch | null)[] = [];
  let roots: RootNode[] = [];
  let rootView = false;
  let wind = false;
  let windTime = 0;
  let disposed = false;
  let frame = 0;
  let last = 0;
  let previous = 0;
  let selected: string | null = null;
  let alphaMask: ImageData | null = null;

  function label(point: THREE.Vector3, text: string, kind: string, id: string, pick: TreePick, image?: string) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `n-tree-label ${kind}`;
    button.title = text;
    button.setAttribute('aria-label', text);
    button.dataset.identity = id;
    button.dataset.kind = kind;
    if (image) {
      const img = document.createElement('img');
      img.src = `/life-tree/${image}.png`;
      img.alt = '';
      img.draggable = false;
      button.append(img);
    } else button.textContent = text;
    button.addEventListener('click', () => onPick(pick));
    const leader = document.createElement('span');
    leader.className = 'n-tree-leader';
    layer.append(leader, button);
    labels.push({ point, button, leader });
  }

  function rootMesh(points: THREE.Vector3[], radius: number, material: THREE.MeshPhongMaterial, root: RootNode) {
    const curve = new THREE.CatmullRomCurve3(points);
    const geometry = new THREE.TubeGeometry(curve, 36, 1, 10, false);
    const position = geometry.attributes.position;
    for (let ring = 0; ring <= 36; ring++) {
      const t = ring / 36, center = curve.getPointAt(t);
      const thickness = radius * Math.pow(1 - t, 1.35) + .015;
      for (let side = 0; side <= 10; side++) {
        const index = ring * 11 + side;
        const vector = new THREE.Vector3().fromBufferAttribute(position, index).sub(center).multiplyScalar(thickness).add(center);
        position.setXYZ(index, vector.x, vector.y, vector.z);
      }
    }
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.root = root;
    rootGroup.add(mesh);
    return curve;
  }

  function releaseRoots() {
    const materials = new Set<THREE.Material>();
    for (const mesh of rootGroup.children as THREE.Mesh[]) {
      mesh.geometry.dispose();
      materials.add(mesh.material as THREE.Material);
    }
    materials.forEach((material) => material.dispose());
    rootGroup.clear();
  }

  function setData(branches: Branch[], principles: RootNode[]) {
    roots = principles;
    foliage.color.set(branches.length && branches.every((branch) => branch.status === 'pruned') ? 0xc4ba91 : 0xeff3c3);
    labels.splice(0);
    layer.replaceChildren();
    releaseRoots();
    const primary = tree.skeleton.map((node, index) => ({ node, index })).filter(({ node }) => node.level === 1)
      .sort((a, b) => a.node.centers.at(-1)!.x - b.node.centers.at(-1)!.x);
    owners = inheritProjects(tree.skeleton.map((node) => node.parent), primary.map(({ index }) => index), branches);
    const endpoints = tree.skeleton.map((node, index) => ({ node, index, point: node.centers.at(-1)! }))
      .filter(({ node }) => node.level === 3).sort((a, b) => a.point.x - b.point.x);
    branches.forEach((branch) => {
      const anchor = primary.find(({ index }) => owners[index]?.id === branch.id);
      if (!anchor) return;
      label(anchor.node.centers[Math.floor(anchor.node.centers.length * .62)].clone(), branch.name, 'project-label', branch.id, { kind: 'branch', id: branch.id });
      const all = endpoints.filter(({ index }) => owners[index]?.id === branch.id);
      const front = all.filter(({ point }) => point.z > 0 && point.y > 12 && point.y < 38);
      const assigned = front.length >= 3 ? front : all;
      // Unique pins show a bounded sample. Every remaining action has a clickable
      // real foliage surface and a keyboard-accessible entry in the full directory.
      const leaves = branch.leaves.slice(0, 8);
      leaves.forEach((leaf, index) => {
        const endpoint = assigned[Math.floor((index + .35) * (assigned.length - 1) / Math.max(1, leaves.length))];
        if (!endpoint) return;
        label(endpoint.point.clone().add(new THREE.Vector3(0, .15, 0)), `${leaf.status === 'done' ? '已开花' : '行动叶子'}：${leaf.title}`, `action-label${leaf.status === 'done' ? ' flower-label' : ''}`, leaf.id,
          { kind: 'leaf', id: leaf.id, branchId: branch.id }, leaf.status === 'done' ? 'living-blossom' : 'living-leaf');
      });
      if (branch.leaves.length > 8) label(anchor.node.centers.at(-1)!.clone(), `全部 ${branch.leaves.length} 个行动`, 'more-label', `${branch.id}-more`, { kind: 'branch', id: branch.id });
      if (!branch.leaves.length && branch.status !== 'pruned') label(anchor.node.centers.at(-1)!.clone(), '挂第一片叶子', 'more-label', `${branch.id}-add`, { kind: 'addLeaf', branchId: branch.id });
      branch.fruits.slice(0, 2).forEach((fruit, index) => {
        const point = (assigned.at(-1 - index)?.point ?? anchor.node.centers.at(-1)!).clone().add(new THREE.Vector3(0, -.65, .5));
        label(point, `查看${fruit.type === 'golden' ? '金果' : '果实'}：${fruit.title}`, `fruit-label${fruit.type === 'fruit' ? ' project-fruit' : ''}`, fruit.id, { kind: 'fruit', id: fruit.id, branchId: branch.id }, 'golden-fruit');
      });
    });
    [...roots].sort((a, b) => a.id.localeCompare(b.id)).forEach((root, index) => {
      const angle = .24 + index / Math.max(1, roots.length - 1) * 2.66;
      const length = 10.2 + index % 3 * .85, dx = Math.cos(angle), dz = Math.sin(angle);
      const material = bark.clone();
      material.color.set('#f1d4a8');
      const curve = rootMesh([new THREE.Vector3(dx * .4, 1.35, dz * .4), new THREE.Vector3(dx * 1.7, .45, dz * 1.7), new THREE.Vector3(dx * length * .5, .08, dz * length * .5), new THREE.Vector3(dx * length, -.12, dz * length)], .55 + root.strength * .007, material, root);
      for (let side = 0; side < 2; side++) {
        const origin = curve.getPointAt(.48 + side * .15), off = angle + (side ? -.5 : .6);
        rootMesh([origin, origin.clone().add(new THREE.Vector3(Math.cos(off) * 1.2, -.03, Math.sin(off) * 1.2)), origin.clone().add(new THREE.Vector3(Math.cos(off) * 3, -.14, Math.sin(off) * 3))], .16 + root.strength * .001, material, root);
      }
      label(curve.getPointAt(.87).add(new THREE.Vector3(0, .65, 0)), `${root.name} · ${root.strength}`, 'root-label', root.id, { kind: 'root', id: root.id });
    });
    setSelected(selected);
  }

  function setSelected(id: string | null) {
    selected = id;
    labels.forEach(({ button }) => { button.dataset.selected = String(button.dataset.identity === id); button.setAttribute('aria-pressed', String(button.dataset.identity === id)); });
    for (const mesh of rootGroup.children as THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhongMaterial>[]) mesh.material.emissive.set(mesh.userData.root.id === id ? '#283e17' : '#000000');
  }

  function fit(mode: 'tree' | 'roots' = rootView ? 'roots' : 'tree') {
    rootView = mode === 'roots' && roots.length > 0;
    tree.leavesMesh.visible = !rootView;
    const object = rootView ? rootGroup : tree;
    const bounds = new THREE.Box3().setFromObject(object);
    if (!rootView) bounds.min.y = Math.min(-1.5, bounds.min.y);
    const center = bounds.getCenter(new THREE.Vector3());
    const direction = new THREE.Vector3(...(rootView ? [.22, .75, 1] : [.3, .13, 1]) as [number, number, number]).normalize();
    const arrays = (rootGroup.children as THREE.Mesh[]).map((mesh) => mesh.geometry.attributes.position.array);
    if (!rootView) arrays.push(tree.branchesMesh.geometry.attributes.position.array, tree.leavesMesh.geometry.attributes.position.array);
    const distance = fitDistance(arrays, center, direction, camera.fov, camera.aspect);
    controls.target.copy(center);
    camera.position.copy(center).addScaledVector(direction, distance);
    camera.lookAt(center);
    camera.updateMatrixWorld();
    controls.maxDistance = Math.max(250, distance * 1.5);
    controls.update();
  }
  const observer = new ResizeObserver(() => {
    if (!viewport.clientWidth || !viewport.clientHeight) return;
    camera.aspect = viewport.clientWidth / viewport.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(viewport.clientWidth, viewport.clientHeight);
    fit();
  });
  observer.observe(viewport);

  function visibleLeaf(hit: THREE.Intersection) {
    if (!hit.uv || !foliage.map) return true;
    const image = foliage.map.image as HTMLImageElement;
    if (!alphaMask && image?.complete && image.naturalWidth) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 128;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (context) { context.drawImage(image, 0, 0, 128, 128); alphaMask = context.getImageData(0, 0, 128, 128); }
    }
    if (!alphaMask) return true;
    const x = Math.min(127, Math.max(0, Math.floor(hit.uv.x * 128)));
    const y = Math.min(127, Math.max(0, Math.floor((1 - hit.uv.y) * 128)));
    return alphaMask.data[(y * 128 + x) * 4 + 3] >= 128;
  }

  function hitAt(event: PointerEvent): { pick: TreePick; hint: string } {
    const box = renderer.domElement.getBoundingClientRect();
    pointer.set((event.clientX - box.left) / box.width * 2 - 1, -(event.clientY - box.top) / box.height * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    for (const hit of raycaster.intersectObjects([tree.branchesMesh, ...(rootView ? [] : [tree.leavesMesh]), ...rootGroup.children], false)) {
      if (hit.object.userData.root) { const root = hit.object.userData.root as RootNode; return { pick: { kind: 'root', id: root.id }, hint: `${root.name}根系 · 查看真实原则与扎实度` }; }
      const face = hit.faceIndex ?? -1;
      if (hit.object === tree.leavesMesh) {
        if (!visibleLeaf(hit)) continue;
        const surface = tree.surfaces.find((leaf) => face >= leaf.faceStart && face < leaf.faceEnd);
        if (!surface) continue;
        const branch = owners[surface.node];
        const pick = foliageMeaning(branch, surface.ordinal);
        const leaf = branch?.leaves.find((leaf) => pick.kind === 'leaf' && leaf.id === pick.id);
        return { pick: pick.kind === 'addLeaf' && branch?.status === 'pruned' ? { kind: 'branch', id: branch.id } : pick,
          hint: leaf ? `${leaf.status === 'done' ? '已完成' : '行动'} · ${leaf.title}` : branch ? `${branch.name} · 挂第一片叶子` : '树干与种子 · 编辑人生方向' };
      }
      const index = tree.skeleton.findIndex((node) => face >= node.faceStart && face < node.faceEnd);
      const branch = owners[index];
      if (branch) return { pick: { kind: 'branch', id: branch.id }, hint: `项目枝 · ${branch.name}` };
      return { pick: { kind: 'seed' }, hint: '树干与种子 · 编辑人生方向' };
    }
    return { pick: { kind: 'clear' }, hint: '拖动旋转 · 滚轮 / 双指缩放 · 点空白取消选择' };
  }
  let down: { x: number; y: number; pointers: number } | null = null;
  const pressed = new Set<number>();
  let hoverAt = 0;
  const abort = new AbortController();
  renderer.domElement.addEventListener('pointerdown', (event) => {
    pressed.add(event.pointerId);
    if (pressed.size === 1) down = { x: event.clientX, y: event.clientY, pointers: 1 };
    else if (down) down.pointers = pressed.size;
  }, { signal: abort.signal });
  renderer.domElement.addEventListener('pointerup', (event) => {
    pressed.delete(event.pointerId);
    if (down?.pointers === 1 && Math.hypot(event.clientX - down.x, event.clientY - down.y) <= 6) onPick(hitAt(event).pick);
    if (!pressed.size) down = null;
  }, { signal: abort.signal });
  renderer.domElement.addEventListener('pointercancel', () => { down = null; pressed.clear(); }, { signal: abort.signal });
  renderer.domElement.addEventListener('pointermove', (event) => {
    if (pressed.size || performance.now() - hoverAt < 120) return;
    hoverAt = performance.now();
    const hit = hitAt(event);
    renderer.domElement.style.cursor = hit.pick.kind === 'clear' ? 'grab' : 'pointer';
    onHint(hit.hint);
  }, { signal: abort.signal });
  renderer.domElement.addEventListener('pointerleave', () => onHint('拖动旋转 · 滚轮 / 双指缩放 · 点空白取消选择'), { signal: abort.signal });
  renderer.domElement.addEventListener('webglcontextlost', (event) => { event.preventDefault(); onHint('树的图形暂时中断。可继续使用下方完整清单，或切换页面后重试。'); }, { signal: abort.signal });

  function render(now: number) {
    if (disposed) return;
    frame = requestAnimationFrame(render);
    if (document.hidden || now - last < 1000 / 30) { previous = now; return; }
    const delta = Math.min((now - previous) / 1000, .08);
    previous = last = now;
    if (wind) windTime += delta;
    tree.update(windTime);
    controls.update();
    const shader = foliage.userData.shader;
    if (shader) shader.uniforms.uWindStrength.value.set(.22, 0, .15);
    camera.updateMatrixWorld();
    const projected = labels.map((entry) => {
      const screen = entry.point.clone().project(camera);
      entry.button.hidden = screen.z > 1 || screen.z < -1 || (entry.button.classList.contains('root-label') ? !rootView : rootView);
      return { ...entry, x: (screen.x + 1) * viewport.clientWidth / 2, y: (1 - screen.y) * viewport.clientHeight / 2 };
    });
    const priority = (button: HTMLButtonElement) => button.classList.contains('fruit-label') ? 0 : button.classList.contains('project-label') ? 2 : 1;
    const obstacles: { left: number; right: number; top: number; bottom: number }[] = [];
    // Keep the real twig anchor fixed. Only its HTML hit target may be moved,
    // with a visible leader, so one record never intercepts another record.
    for (const { button, leader, x, y } of projected.sort((a, b) => priority(a.button) - priority(b.button))) {
      if (button.hidden) { leader.hidden = true; continue; }
      const position = placeCallout({ x, y }, { width: button.offsetWidth, height: button.offsetHeight }, obstacles, { width: viewport.clientWidth, height: viewport.clientHeight });
      obstacles.push({ left: position.x - button.offsetWidth / 2, right: position.x + button.offsetWidth / 2, top: position.y - button.offsetHeight / 2, bottom: position.y + button.offsetHeight / 2 });
      button.style.left = `${position.x}px`; button.style.top = `${position.y}px`;
      const length = Math.hypot(position.x - x, position.y - y);
      leader.hidden = button.hidden || length < 1;
      if (!leader.hidden) { leader.style.left = `${x}px`; leader.style.top = `${y}px`; leader.style.width = `${length}px`; leader.style.transform = `rotate(${Math.atan2(position.y - y, position.x - x)}rad)`; }
    }
    renderer.render(scene, camera);
    viewport.dataset.ready = 'true';
  }
  frame = requestAnimationFrame(render);
  return {
    setData, setSelected, fit,
    setWind(value: boolean) { wind = value; },
    zoom(factor: number) { const offset = camera.position.clone().sub(controls.target); offset.setLength(THREE.MathUtils.clamp(offset.length() * factor, controls.minDistance, controls.maxDistance)); camera.position.copy(controls.target).add(offset); controls.update(); },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      abort.abort(); observer.disconnect(); controls.dispose(); releaseRoots();
      const materials = new Set<THREE.Material>();
      scene.traverse((object) => { if (object instanceof THREE.Mesh) { object.geometry.dispose(); (Array.isArray(object.material) ? object.material : [object.material]).forEach((material) => materials.add(material)); } });
      materials.forEach((material) => material.dispose());
      // Library texture objects are shared across tree instances; don't dispose them.
      sun.shadow.dispose(); renderer.dispose(); renderer.forceContextLoss();
      renderer.domElement.remove(); layer.replaceChildren(); delete viewport.dataset.ready;
    },
  };
}
