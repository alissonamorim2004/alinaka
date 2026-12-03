import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** Cor de cada filamento em estoque, como aparece no 3D. */
const FILAMENT: Record<string, string> = {
  Branco: "#f1eee9",
  Preto: "#262626",
  Marmorizado: "#b9b2a8",
};
/** Cor do nome na porta, para contrastar com a cabine. */
const TEXT_ON: Record<string, string> = {
  Branco: "#d7392b",
  Preto: "#ffffff",
  Marmorizado: "#1f1f1f",
};

/** Peças do GLB gerado por scripts/gen-caminhao-glb.ts (a cabine recebe a cor escolhida). */
const PART_MATERIAL: Record<string, THREE.MeshStandardMaterialParameters> = {
  chassi: { color: "#2e2e2e", roughness: 0.7 },
  pneus: { color: "#1a1a1a", roughness: 0.95 },
  aros: { color: "#cfcfcf", roughness: 0.4, metalness: 0.3 },
};

/**
 * Área rebaixada da porta (caminhao.scad: 40 × 15 mm, centro x = 34, z = 32, face em y = ±28).
 * Coordenadas já no padrão do GLB (Y para cima, z = −y do OpenSCAD).
 */
const DOOR = { x: 34, y: 32, z: 28.06, w: 38, h: 13 };

interface Props {
  url: string;
  color?: string;
  /** Nome na porta (só para o caminhão). Vazio mostra "Seu nome aqui" apagado. */
  doorText?: string;
}

interface Api {
  setColor: (c?: string) => void;
  setText: (t: string, c?: string) => void;
}

export default function Model3D({ url, color, doorText }: Props) {
  const mount = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const latest = useRef({ color, doorText });
  latest.current = { color, doorText };
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    const el = mount.current;
    if (!el) return;
    let disposed = false;
    setState("loading");

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setState("error"); // aparelho/navegador sem WebGL
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.className = "block h-full w-full cursor-grab active:cursor-grabbing";
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.6;

    const sun = new THREE.DirectionalLight("#ffffff", 1.3);
    sun.position.set(-120, 220, 140);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = sun.shadow.camera.bottom = -160;
    sun.shadow.camera.right = sun.shadow.camera.top = 160;
    sun.shadow.radius = 6;
    sun.shadow.bias = -0.0005;
    scene.add(sun);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), new THREE.ShadowMaterial({ opacity: 0.16 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const camera = new THREE.PerspectiveCamera(32, 1, 1, 3000);
    camera.position.set(-210, 120, 220);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 32, 0);
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 1.4;
    controls.addEventListener("start", () => (controls.autoRotate = false));

    // Peça que segue a cor escolhida pelo cliente: "cabine" (caminhão) ou "cor" (modelo de uma cor só).
    const cabMat = new THREE.MeshStandardMaterial({ roughness: 0.5, color: FILAMENT.Branco });
    let baseColor = FILAMENT.Branco;
    const materials: THREE.Material[] = [cabMat];
    const geometries: THREE.BufferGeometry[] = [floor.geometry];

    // Nome na porta: textura de canvas em um plano dentro do rebaixo de cada lado.
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = Math.round((1024 * DOOR.h) / DOOR.w);
    const textTex = new THREE.CanvasTexture(canvas);
    textTex.colorSpace = THREE.SRGBColorSpace;
    textTex.anisotropy = 4;
    const textMat = new THREE.MeshBasicMaterial({
      map: textTex,
      transparent: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const doorGeo = new THREE.PlaneGeometry(DOOR.w, DOOR.h);
    materials.push(textMat);
    geometries.push(doorGeo);

    function drawText(t: string, c?: string) {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const empty = t.trim() === "";
      const label = empty ? "Seu nome aqui" : t.trim();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      let size = canvas.height * 0.62;
      const font = (s: number) => `900 ${s}px Nunito, ui-sans-serif, system-ui, sans-serif`;
      ctx.font = font(size);
      while (ctx.measureText(label).width > canvas.width * 0.92 && size > 20) {
        size -= 4;
        ctx.font = font(size);
      }
      ctx.fillStyle = TEXT_ON[c ?? ""] ?? "#1f1f1f";
      ctx.globalAlpha = empty ? 0.35 : 1;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, canvas.width / 2, canvas.height / 2 + size * 0.04);
      textTex.needsUpdate = true;
    }

    api.current = {
      setColor: (c) => cabMat.color.set(FILAMENT[c ?? ""] ?? baseColor),
      setText: drawText,
    };

    // Enquadra o modelo inteiro, de 3/4 pela frente, para qualquer proporção de tela.
    let bounds: THREE.Box3 | null = null;
    let touched = false;
    controls.addEventListener("start", () => (touched = true));
    const fit = () => {
      if (!bounds || touched) return;
      const size = bounds.getSize(new THREE.Vector3());
      const radius = size.length() / 2;
      const vFov = THREE.MathUtils.degToRad(camera.fov);
      const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
      const dist = (radius / Math.sin(Math.min(vFov, hFov) / 2)) * 0.92;
      controls.target.set(0, size.y * 0.4, 0);
      camera.position.copy(controls.target).add(new THREE.Vector3(-1, 0.5, 1).normalize().multiplyScalar(dist));
      controls.minDistance = dist * 0.35;
      controls.maxDistance = dist * 1.8;
      controls.update();
    };

    const resize = () => {
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      fit();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    new GLTFLoader().load(
      url,
      (gltf) => {
        if (disposed) return;
        const model = gltf.scene;
        model.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const creased = toCreasedNormals(o.geometry, Math.PI / 5);
          (o.geometry as THREE.BufferGeometry).dispose();
          o.geometry = creased;
          geometries.push(creased);
          const own = (Array.isArray(o.material) ? o.material[0] : o.material) as THREE.MeshStandardMaterial;
          const params = PART_MATERIAL[o.name];
          if (params) {
            o.material = new THREE.MeshStandardMaterial(params);
            materials.push(o.material);
          } else if (o.name === "cabine" || o.name === "cor") {
            if (o.name === "cor" && own?.color) baseColor = `#${own.color.getHexString()}`;
            o.material = cabMat;
          } else if (own) {
            own.metalness = 0;
            own.roughness = Math.max(own.roughness ?? 0.5, 0.45);
            o.material = own;
          }
          if (own && own !== o.material) own.dispose();
          else if (own) materials.push(own);
          o.castShadow = true;
          o.receiveShadow = true;
        });

        const hasDoor = model.getObjectByName("cabine");
        if (hasDoor) {
          for (const side of [-1, 1]) {
            const plane = new THREE.Mesh(doorGeo, textMat);
            plane.position.set(DOOR.x, DOOR.y, side * DOOR.z);
            if (side < 0) plane.rotation.y = Math.PI;
            model.add(plane);
          }
        }

        // Centraliza no chão
        const box = new THREE.Box3().setFromObject(model);
        const center = box.getCenter(new THREE.Vector3());
        model.position.set(-center.x, -box.min.y, -center.z);
        scene.add(model);
        bounds = new THREE.Box3().setFromObject(model);
        // Luz, sombra e câmera proporcionais ao tamanho da peça (chaveiro de 5 cm ou caminhão de 18 cm).
        const r = bounds.getSize(new THREE.Vector3()).length() / 2;
        sun.position.set(-r * 1.3, r * 2.4, r * 1.5);
        const sc = sun.shadow.camera;
        sc.left = sc.bottom = -r * 1.6;
        sc.right = sc.top = r * 1.6;
        sc.near = r * 0.1;
        sc.far = r * 8;
        sc.updateProjectionMatrix();
        floor.scale.setScalar(r / 100);
        camera.near = r / 50;
        camera.far = r * 50;
        camera.updateProjectionMatrix();
        fit();

        api.current?.setColor(latest.current.color);
        api.current?.setText(latest.current.doorText ?? "", latest.current.color);
        document.fonts?.ready.then(() => {
          if (!disposed) api.current?.setText(latest.current.doorText ?? "", latest.current.color);
        });
        setState("ready");
      },
      undefined,
      () => !disposed && setState("error"),
    );

    renderer.setAnimationLoop(() => {
      controls.update();
      renderer.render(scene, camera);
    });

    return () => {
      disposed = true;
      api.current = null;
      ro.disconnect();
      renderer.setAnimationLoop(null);
      controls.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textTex.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [url]);

  useEffect(() => {
    api.current?.setColor(color);
    api.current?.setText(doorText ?? "", color);
  }, [color, doorText]);

  return (
    <div className="relative h-full w-full">
      <div ref={mount} className="h-full w-full" />
      {state === "loading" && (
        <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm font-bold text-ink/50">
          <Loader2 className="animate-spin" size={18} /> Carregando 3D…
        </div>
      )}
      {state === "error" && (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm font-bold text-ink/50">
          Não foi possível abrir o 3D neste aparelho. Veja a foto do produto.
        </div>
      )}
    </div>
  );
}
