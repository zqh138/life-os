import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js'
import { CATEGORIES, fmtTime, type Category } from '../db'
import { useServerState } from '../api'
import { chartTheme, useThemeVersion, withAlpha } from '../chartTheme'

/**
 * 人生星环 —— 全屏 3D 沉浸页。
 *
 * 结构：中心一颗用 fbm 噪声着色器驱动的核心星体（脉动频率 = 你的打卡活跃度），
 * 外围七条倾斜轨道（六类原则 + 一条决策圈），轨道上有流动的光带，
 * 每颗原则是绕着它那一类轨道公转的行星（球体越大 = 被引用越多），
 * 每个决策是外圈的八面体（绿色=做，红色=不做）。
 *
 * 交互：拖拽旋转 / 滚轮缩放 / 悬停高亮 / 单击相机飞过去并弹出详情。
 */

/** 六类原则的轨道半径，决策统一在最外圈 */
const RADIUS = [30, 44, 58, 72, 86, 100]
const DECISION_RADIUS = 118

interface OrbitNode {
  id: string
  kind: 'principle' | 'decision'
  title: string
  category: Category | '决策'
  color: string
  /** 轨道序号：0-5 为六类，6 为决策圈 */
  orbit: number
  radius: number
  angle: number
  speed: number
  size: number
  usage: number
  createdAt: number
  note?: string
  question?: string
  conclusion?: '做' | '不做' | '待决策'
  reason?: string
}

/** 轨道倾角：让七条环错开成不同盘面，形成星系般的层次 */
function tiltOf(orbit: number): number {
  return (orbit - 3) * 0.055
}

function webglSupported(): boolean {
  try {
    const canvas = document.createElement('canvas')
    return !!(canvas.getContext('webgl2') || canvas.getContext('webgl'))
  } catch {
    return false
  }
}

/** 径向渐变贴图，让球体周围有一圈辉光（bloom 会把亮部进一步晕开） */
function glowTexture(color: string): THREE.CanvasTexture {
  const px = 128
  const canvas = document.createElement('canvas')
  canvas.width = px
  canvas.height = px
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const g = ctx.createRadialGradient(px / 2, px / 2, 0, px / 2, px / 2, px / 2)
    g.addColorStop(0, withAlpha(color, 1))
    g.addColorStop(0.2, withAlpha(color, 0.7))
    g.addColorStop(0.45, withAlpha(color, 0.22))
    g.addColorStop(1, withAlpha(color, 0))
    ctx.fillStyle = g
    ctx.fillRect(0, 0, px, px)
  }
  return new THREE.CanvasTexture(canvas)
}

const CORE_VERT = `
varying vec3 vNormalV;
varying vec3 vPosV;
void main() {
  vNormalV = normalize(normalMatrix * normal);
  vPosV = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const CORE_FRAG = `
uniform float uTime;
uniform vec3 uColorA;
uniform vec3 uColorB;
varying vec3 vNormalV;
varying vec3 vPosV;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float noise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1.0, 0.0, 0.0)), f.x),
        mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x),
        mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z);
}

float fbm(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int k = 0; k < 4; k++) {
    v += a * noise(p);
    p *= 2.03;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 q = vPosV * 0.085;
  float n = fbm(q + vec3(0.0, uTime * 0.10, uTime * 0.05));
  float fres = pow(1.0 - abs(dot(normalize(vNormalV), vec3(0.0, 0.0, 1.0))), 2.4);
  vec3 col = mix(uColorA, uColorB, smoothstep(0.34, 0.78, n));
  col += uColorB * fres * 1.15;
  col += uColorB * smoothstep(0.62, 0.95, n) * 0.5;
  gl_FragColor = vec4(col, 1.0);
}
`

const RING_VERT = `
varying float vAngle;
void main() {
  vAngle = atan(position.y, position.x) / 6.28318530718 + 0.5;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const RING_FRAG = `
uniform vec3 uColor;
uniform float uTime;
uniform float uOpacity;
uniform float uSpeed;
varying float vAngle;

void main() {
  float flow = 0.0;
  for (int i = 0; i < 3; i++) {
    float p = fract(uTime * uSpeed + float(i) * 0.3333);
    float d = abs(fract(vAngle - p + 0.5) - 0.5);
    flow += smoothstep(0.085, 0.0, d);
  }
  float a = uOpacity * (0.30 + flow * 0.85);
  gl_FragColor = vec4(uColor * (0.55 + flow * 1.9), a);
}
`

interface Item {
  node: OrbitNode
  mesh: THREE.Mesh
  glow: THREE.Sprite
  label: CSS2DObject
  div: HTMLDivElement
  world: THREE.Vector3
}

export default function Orbit() {
  const state = useServerState()
  const principles = useMemo(() => state?.principles ?? [], [state])
  const decisions = useMemo(() => state?.decisions ?? [], [state])
  const actions = useMemo(() => state?.actions ?? [], [state])
  const checkins = useMemo(() => state?.checkins ?? [], [state])

  const themeVersion = useThemeVersion()
  const t = useMemo(() => chartTheme(), [themeVersion])

  const stageRef = useRef<HTMLDivElement>(null)
  const controlsRef = useRef<OrbitControls | null>(null)
  const [selected, setSelected] = useState<OrbitNode | null>(null)
  const [hover, setHover] = useState<OrbitNode | null>(null)
  const [autoRotate, setAutoRotate] = useState(true)
  const supported = useMemo(() => webglSupported(), [])

  const catColor = useCallback(
    (cat: Category) => t.accents[CATEGORIES.indexOf(cat) % t.accents.length],
    [t],
  )

  /** 把库里的数据摆成轨道模型 */
  const model = useMemo<OrbitNode[]>(() => {
    const ps = principles
    const ds = decisions
    const nodes: OrbitNode[] = []

    CATEGORIES.forEach((cat, ci) => {
      const group = ps.filter((p) => p.category === cat)
      group.forEach((p, i) => {
        nodes.push({
          id: `p-${p.id}`,
          kind: 'principle',
          title: p.title,
          category: cat,
          color: catColor(cat),
          orbit: ci,
          radius: RADIUS[ci],
          angle: (i / Math.max(group.length, 1)) * Math.PI * 2 + ci * 0.7,
          speed: 0.055 + (i % 4) * 0.014,
          size: 2.1 + Math.min(p.usageCount, 8) * 0.42,
          usage: p.usageCount,
          createdAt: p.createdAt,
          note: p.note,
        })
      })
    })

    ds.forEach((d, i) => {
      nodes.push({
        id: `d-${d.id}`,
        kind: 'decision',
        title: d.question,
        category: '决策',
        color: d.conclusion === '不做' ? t.danger : t.brand,
        orbit: 6,
        radius: DECISION_RADIUS,
        angle: (i / Math.max(ds.length, 1)) * Math.PI * 2,
        speed: 0.03 + (i % 3) * 0.01,
        size: 3.4,
        usage: d.principleIds.length,
        createdAt: d.createdAt,
        question: d.question,
        conclusion: d.conclusion,
        reason: d.reason,
      })
    })

    return nodes
  }, [principles, decisions, catColor, t.brand, t.danger])

  const stats = useMemo(() => {
    const ps = principles
    const ds = decisions
    const as = actions
    const cs = checkins
    const latest = cs.slice().sort((a, b) => b.day.localeCompare(a.day))[0]
    return {
      principles: ps.length,
      decisions: ds.length,
      cited: ps.reduce((s, p) => s + p.usageCount, 0),
      actions: as.length,
      done: as.filter((a) => a.status === 'done').length,
      checkins: cs.length,
      mood: latest?.mood ?? 0,
      energy: latest?.energy ?? 0,
    }
  }, [principles, decisions, actions, checkins])

  // 这三个值变化时不该重建 WebGL 场景，用 ref 带进帧循环
  const autoRotateRef = useRef(autoRotate)
  const selectedRef = useRef('')
  const checkinRef = useRef(0)

  // 自动旋转开关单独同步，避免重建整个场景
  useEffect(() => {
    autoRotateRef.current = autoRotate
    if (controlsRef.current) controlsRef.current.autoRotate = autoRotate
  }, [autoRotate])

  useEffect(() => {
    selectedRef.current = selected?.id ?? ''
  }, [selected])

  useEffect(() => {
    checkinRef.current = stats.checkins
  }, [stats.checkins])

  // 主题/数据变化都重建场景（t 变则颜色变，model 变则节点变）
  useEffect(() => {
    const el = stageRef.current
    if (!el || !supported || model.length === 0) return

    const width = () => Math.max(el.clientWidth, 1)
    const height = () => Math.max(el.clientHeight, 1)

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(width(), height())
    renderer.setClearColor(0x02040c, 1)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.15
    el.appendChild(renderer.domElement)

    const labelRenderer = new CSS2DRenderer()
    labelRenderer.setSize(width(), height())
    Object.assign(labelRenderer.domElement.style, {
      position: 'absolute',
      top: '0',
      left: '0',
      pointerEvents: 'none',
    })
    el.appendChild(labelRenderer.domElement)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(52, width() / height(), 1, 4000)
    camera.position.set(0, 82, 196)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.06
    controls.minDistance = 45
    controls.maxDistance = 560
    controls.maxPolarAngle = Math.PI * 0.94
    controls.autoRotate = autoRotate
    controls.autoRotateSpeed = 0.42
    controlsRef.current = controls

    // 拖拽时暂停自转，安静 6 秒后恢复
    let idleTimer: ReturnType<typeof setTimeout> | undefined
    const onStart = () => {
      controls.autoRotate = false
      if (idleTimer) clearTimeout(idleTimer)
    }
    const onEnd = () => {
      if (idleTimer) clearTimeout(idleTimer)
      idleTimer = setTimeout(() => {
        controls.autoRotate = autoRotateRef.current
      }, 6000)
    }
    controls.addEventListener('start', onStart)
    controls.addEventListener('end', onEnd)

    // ---- 星尘背景 ----
    const dustCount = 900
    const dustPos = new Float32Array(dustCount * 3)
    for (let i = 0; i < dustCount; i++) {
      const r = 260 + Math.random() * 1100
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)
      dustPos[i * 3] = r * Math.sin(phi) * Math.cos(theta)
      dustPos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta) * 0.7
      dustPos[i * 3 + 2] = r * Math.cos(phi)
    }
    const dustGeo = new THREE.BufferGeometry()
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3))
    const dustMat = new THREE.PointsMaterial({
      color: 0x93a8dd,
      size: 1.6,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    })
    const dust = new THREE.Points(dustGeo, dustMat)
    scene.add(dust)

    // ---- 核心星体 ----
    const coreGeo = new THREE.SphereGeometry(15, 72, 72)
    const coreMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColorA: { value: new THREE.Color(t.brand).multiplyScalar(0.55) },
        uColorB: { value: new THREE.Color(t.blue) },
      },
      vertexShader: CORE_VERT,
      fragmentShader: CORE_FRAG,
    })
    const core = new THREE.Mesh(coreGeo, coreMat)
    scene.add(core)

    const coreGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture(t.brand),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0.6,
      }),
    )
    coreGlow.scale.setScalar(72)
    scene.add(coreGlow)

    // ---- 轨道环 ----
    const orbitIds = [...new Set(model.map((n) => n.orbit))].sort((a, b) => a - b)
    const ringMats: THREE.ShaderMaterial[] = []
    const orbitLabelEls: HTMLDivElement[] = []
    const orbitNodes: THREE.Object3D[] = []
    for (const id of orbitIds) {
      const radius = id === 6 ? DECISION_RADIUS : RADIUS[id]
      const isDecision = id === 6
      const color = isDecision ? t.text3 : catColor(CATEGORIES[id])

      const ringGeo = new THREE.RingGeometry(radius - 0.34, radius + 0.34, 260, 1)
      const ringMat = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(color) },
          uTime: { value: 0 },
          uOpacity: { value: isDecision ? 0.5 : 0.78 },
          uSpeed: { value: isDecision ? 0.035 : 0.05 + id * 0.006 },
        },
        vertexShader: RING_VERT,
        fragmentShader: RING_FRAG,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
      ringMats.push(ringMat)

      const ring = new THREE.Mesh(ringGeo, ringMat)
      const tiltGroup = new THREE.Group()
      tiltGroup.rotation.x = tiltOf(id)
      const flat = new THREE.Group()
      flat.rotation.x = -Math.PI / 2
      flat.add(ring)
      tiltGroup.add(flat)
      scene.add(tiltGroup)
      orbitNodes.push(tiltGroup)

      // 轨道名：七条环各自分散到一个角度，避免透视下挤成一堆
      const div = document.createElement('div')
      div.className = 'orbit-ring-label'
      div.textContent = isDecision ? '决策圈' : CATEGORIES[id]
      const labelObj = new CSS2DObject(div)
      const la = id * (Math.PI * 2 / orbitIds.length) + 0.5
      const lr = radius + 10
      const ls = Math.sin(la) * lr
      const lt = tiltOf(id)
      const lcos = 1 / Math.sqrt(1 + lt * lt)
      labelObj.position.set(Math.cos(la) * lr, ls * (-lt * lcos), -ls * lcos)
      scene.add(labelObj)
      orbitLabelEls.push(div)
      orbitNodes.push(labelObj)
    }

    // ---- 行星节点 ----
    const sphereGeo = new THREE.SphereGeometry(1, 22, 22)
    const octaGeo = new THREE.OctahedronGeometry(1, 0)
    const items: Item[] = []

    for (const node of model) {
      const geo = node.kind === 'decision' ? octaGeo : sphereGeo
      const mesh = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(node.color).multiplyScalar(1.18),
          transparent: true,
          opacity: 0.98,
        }),
      )
      mesh.scale.setScalar(node.size)
      mesh.userData.node = node
      scene.add(mesh)

      const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: glowTexture(node.color),
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          opacity: 0.5,
        }),
      )
      glow.scale.setScalar(node.size * 4)
      scene.add(glow)

      const div = document.createElement('div')
      div.className = 'orbit-label'
      div.textContent = node.title.length > 16 ? node.title.slice(0, 16) + '…' : node.title
      const label = new CSS2DObject(div)
      scene.add(label)

      items.push({ node, mesh, glow, label, div, world: new THREE.Vector3() })
    }

    const meshes = items.map((it) => it.mesh)

    // ---- 后处理：全局辉光 ----
    const composer = new EffectComposer(renderer)
    composer.setSize(width(), height())
    composer.addPass(new RenderPass(scene, camera))
    const bloom = new UnrealBloomPass(new THREE.Vector2(width(), height()), 0.72, 0.6, 0.22)
    composer.addPass(bloom)
    composer.addPass(new OutputPass())

    // ---- 交互 ----
    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2(-10, -10)
    let pointerInside = false
    let hovered: Item | null = null
    let downX = 0
    let downY = 0
    let downAt = 0
    let flyTo: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null

    const onMove = (e: PointerEvent) => {
      const box = el.getBoundingClientRect()
      pointer.x = ((e.clientX - box.left) / box.width) * 2 - 1
      pointer.y = -((e.clientY - box.top) / box.height) * 2 + 1
      pointerInside = true
    }
    const onLeave = () => {
      pointerInside = false
      pointer.set(-10, -10)
    }
    const onDown = (e: PointerEvent) => {
      downX = e.clientX
      downY = e.clientY
      downAt = Date.now()
    }
    const onUp = (e: PointerEvent) => {
      const moved = Math.hypot(e.clientX - downX, e.clientY - downY)
      if (moved > 6 || Date.now() - downAt > 700) return
      if (!hovered) {
        setSelected(null)
        return
      }
      const node = hovered.node
      setSelected(node)
      const p = hovered.mesh.position
      const dir = p.clone()
      if (dir.lengthSq() < 1) dir.set(0, 1, 0)
      dir.normalize()
      flyTo = {
        pos: p.clone().add(dir.multiplyScalar(52)).add(new THREE.Vector3(0, 20, 0)),
        look: p.clone(),
      }
    }

    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerleave', onLeave)
    el.addEventListener('pointerdown', onDown)
    el.addEventListener('pointerup', onUp)

    const ro = new ResizeObserver(() => {
      const w = width()
      const h = height()
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
      composer.setSize(w, h)
      bloom.setSize(w, h)
      labelRenderer.setSize(w, h)
    })
    ro.observe(el)

    // ---- 帧循环 ----
    // 用 rAF 自带的时间戳计时：THREE.Clock 已标记废弃
    let raf = 0
    let last = performance.now()
    const startedAt = last
    const tmp = new THREE.Vector3()

    const animate = (now: number) => {
      raf = requestAnimationFrame(animate)
      const dt = Math.min((now - last) / 1000, 0.05)
      last = now
      const time = (now - startedAt) / 1000

      coreMat.uniforms.uTime.value = time
      // 核心随打卡活跃度轻微呼吸
      const pulse = 1 + Math.sin(time * (0.6 + checkinRef.current * 0.12)) * 0.035
      core.scale.setScalar(pulse)
      coreGlow.scale.setScalar(96 * pulse)
      core.rotation.y += dt * 0.06

      for (const m of ringMats) m.uniforms.uTime.value = time
      dust.rotation.y += dt * 0.008

      // 行星公转：位置按「环倾斜」解析式直接算，标签才能始终朝上
      for (const it of items) {
        const n = it.node
        n.angle += n.speed * dt
        const tilt = tiltOf(n.orbit)
        const s = Math.sin(n.angle) * n.radius
        const cosT = 1 / Math.sqrt(1 + tilt * tilt)
        const sinT = -tilt * cosT
        const x = Math.cos(n.angle) * n.radius
        const y = s * sinT
        const z = -s * cosT

        tmp.set(x, y, z)
        it.mesh.position.copy(tmp)
        it.glow.position.copy(tmp)
        it.world.copy(tmp)
        it.label.position.set(x, y + n.size + 3.2, z)
      }

      // 悬停检测（每帧一次，节点数量很少）
      if (pointerInside) {
        raycaster.setFromCamera(pointer, camera)
        const hits = raycaster.intersectObjects(meshes, false)
        const hitMesh = hits.length > 0 ? (hits[0].object as THREE.Mesh) : null
        const next = hitMesh ? items.find((it) => it.mesh === hitMesh) ?? null : null
        if (next !== hovered) {
          hovered = next
          setHover(next ? next.node : null)
          el.style.cursor = next ? 'pointer' : 'grab'
        }
      } else if (hovered) {
        hovered = null
        setHover(null)
      }

      // 悬停/选中态：放大 + 显示标签
      // 注意：不能用 style.display 控制显隐——CSS2DRenderer 每帧都会重写它
      for (const it of items) {
        const isHot = it === hovered || it.node.id === selectedRef.current
        const target = isHot ? it.node.size * 1.45 : it.node.size
        it.mesh.scale.setScalar(it.mesh.scale.x + (target - it.mesh.scale.x) * 0.22)
        it.glow.scale.setScalar(it.mesh.scale.x * 4)
        it.div.className = 'orbit-label' + (isHot ? ' orbit-label-hot' : '')
      }

      // 相机飞行
      if (flyTo) {
        camera.position.lerp(flyTo.pos, 0.07)
        controls.target.lerp(flyTo.look, 0.09)
        if (camera.position.distanceTo(flyTo.pos) < 0.8) flyTo = null
      }

      controls.update()
      composer.render()
      labelRenderer.render(scene, camera)
    }
    raf = requestAnimationFrame(animate)

    return () => {
      cancelAnimationFrame(raf)
      if (idleTimer) clearTimeout(idleTimer)
      controls.removeEventListener('start', onStart)
      controls.removeEventListener('end', onEnd)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerleave', onLeave)
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointerup', onUp)
      ro.disconnect()
      controls.dispose()
      controlsRef.current = null

      for (const it of items) it.div.remove()
      for (const d of orbitLabelEls) d.remove()

      scene.traverse((obj) => {
        const meshLike = obj as unknown as {
          geometry?: THREE.BufferGeometry
          material?: THREE.Material | THREE.Material[]
        }
        meshLike.geometry?.dispose()
        const mat = meshLike.material
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose())
        else mat?.dispose()
      })
      scene.clear()
      composer.dispose()
      renderer.dispose()
      renderer.domElement.remove()
      labelRenderer.domElement.remove()
    }
    // autoRotateRef / selectedRef / checkinRef 用 ref 读取，不进依赖：它们变化不该重建场景
  }, [supported, model, t, catColor])

  const resetView = useCallback(() => {
    setSelected(null)
    const c = controlsRef.current
    if (!c) return
    c.object.position.set(0, 82, 196)
    c.target.set(0, 0, 0)
    c.update()
  }, [])

  const isEmpty = model.length === 0

  return (
    <div className="orbit-page">
      <div className="orbit-stage" ref={stageRef}>
        {!supported && (
          <div className="orbit-fallback">
            <b>当前浏览器不支持 WebGL</b>
            星环需要 WebGL 才能渲染。换用 Chrome / Edge 打开即可，其他页面的图表不受影响。
          </div>
        )}
        {supported && isEmpty && (
          <div className="orbit-fallback">
            <b>星环还是空的</b>
            去「原则库」添几条原则，再去「决策台」做一个决定，这里就会长出轨道和行星。
          </div>
        )}

        {supported && !isEmpty && (
          <>
            <div className="orbit-hud orbit-hud-tl">
              <div className="orbit-title">
                人生星环<span>Life Orbit</span>
              </div>
              <div className="orbit-stats">
                <span>
                  <b>{stats.principles}</b> 条原则
                </span>
                <span>
                  <b>{stats.decisions}</b> 个决策
                </span>
                <span>
                  <b>{stats.cited}</b> 次引用
                </span>
                <span>
                  <b>{stats.done}</b>/{stats.actions} 行动
                </span>
                <span>
                  <b>{stats.checkins}</b> 天打卡
                </span>
              </div>
            </div>

            <div className="orbit-hud orbit-hud-tr">
              <button className="orbit-btn" onClick={() => setAutoRotate((v) => !v)}>
                {autoRotate ? '暂停自转' : '恢复自转'}
              </button>
              <button className="orbit-btn" onClick={resetView}>
                重置视角
              </button>
            </div>

            <div className="orbit-hud orbit-hud-bl">
              <div className="orbit-tip">
                拖拽旋转 · 滚轮缩放 · 悬停看名称 · 单击飞过去
              </div>
              <div className="orbit-legend">
                {CATEGORIES.map((c) => (
                  <span key={c} className="orbit-legend-item">
                    <i style={{ background: catColor(c) }} />
                    {c}
                  </span>
                ))}
                <span className="orbit-legend-item">
                  <i style={{ background: t.brand }} />
                  决策：做
                </span>
                <span className="orbit-legend-item">
                  <i style={{ background: t.danger }} />
                  决策：不做
                </span>
              </div>
            </div>

            {hover && !selected && (
              <div className="orbit-hud orbit-hud-br orbit-hover">
                <div className="orbit-hover-kind">{hover.kind === 'principle' ? '原则' : '决策'}</div>
                <div className="orbit-hover-title">{hover.title}</div>
              </div>
            )}

            {selected && (
              <div className="orbit-panel">
                <button className="orbit-panel-close" onClick={() => setSelected(null)} title="关闭">
                  ×
                </button>
                <div className="orbit-panel-kind">{selected.kind === 'principle' ? '原则' : '决策'}</div>
                <div className="orbit-panel-title">{selected.title}</div>
                <div className="orbit-panel-tags">
                  <span className="tag">{selected.category}</span>
                  {selected.kind === 'decision' && (
                    <span className={`tag ${selected.conclusion === '做' ? 'tag-green' : 'tag-red'}`}>
                      {selected.conclusion}
                    </span>
                  )}
                  <span className="tag tag-blue">
                    第 {selected.orbit + 1} 环 · 半径 {Math.round(selected.radius)}
                  </span>
                </div>
                {selected.kind === 'principle' ? (
                  <>
                    <div className="orbit-panel-row">
                      <b>被引用</b> {selected.usage} 次
                    </div>
                    <div className="orbit-panel-row">
                      <b>公转速度</b> {selected.speed.toFixed(3)} rad/s
                    </div>
                    {selected.note && <div className="orbit-panel-row">{selected.note}</div>}
                  </>
                ) : (
                  <>
                    <div className="orbit-panel-row">
                      <b>引用原则</b> {selected.usage} 条
                    </div>
                    <div className="orbit-panel-row">
                      <b>理由</b> {selected.reason || '（未填写）'}
                    </div>
                  </>
                )}
                <div className="orbit-panel-row muted">创建于 {fmtTime(selected.createdAt)}</div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
