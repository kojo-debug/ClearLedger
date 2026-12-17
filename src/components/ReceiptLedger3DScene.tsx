import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Float, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

interface WebGLSupportInfo {
  supported: boolean;
  isSoftwareGl: boolean;
}

function detectWebGLSupport(): WebGLSupportInfo {
  if (typeof document === 'undefined') {
    return { supported: false, isSoftwareGl: true };
  }
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl2') as WebGL2RenderingContext | null) ||
      (canvas.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) {
      return { supported: false, isSoftwareGl: true };
    }
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const param = debugInfo ? debugInfo.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const rendererName = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererName);
    return { supported: true, isSoftwareGl };
  } catch {
    return { supported: false, isSoftwareGl: true };
  }
}

function StudioEnvironment() {
  const { gl, scene } = useThree();

  useEffect(() => {
    const pmremGenerator = new THREE.PMREMGenerator(gl);
    const roomEnv = new RoomEnvironment();
    const renderTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = renderTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    return () => {
      scene.environment = null;
      renderTarget.dispose();
    };
  }, [gl, scene]);

  return null;
}

interface ReceiptSpec {
  vendor: string;
  subtitle: string;
  date: string;
  refNo: string;
  items: [string, string][];
  total: string;
  badge: string;
  accent: string;
}

function createReceiptTexture(spec: ReceiptSpec, maxAnisotropy: number): THREE.CanvasTexture {
  const width = 512;
  const height = 680;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Crisp thermal receipt paper base
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(0, 0, width, height);

    // Subtle paper grain / top accent band
    ctx.fillStyle = spec.accent;
    ctx.fillRect(0, 0, width, 16);

    // Header
    ctx.fillStyle = '#64748B';
    ctx.font = '600 18px "JetBrains Mono", monospace';
    ctx.fillText('CLEARLEDGER OCR VERIFIED', 36, 56);

    ctx.fillStyle = '#0F172A';
    ctx.font = '700 32px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(spec.vendor, 36, 108);

    ctx.fillStyle = '#475569';
    ctx.font = '500 20px "DM Sans", sans-serif';
    ctx.fillText(spec.subtitle, 36, 140);

    // Date & Receipt #
    ctx.fillStyle = '#64748B';
    ctx.font = '500 18px "JetBrains Mono", monospace';
    ctx.fillText(`${spec.date}   #${spec.refNo}`, 36, 182);

    // Dashed rule
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(36, 208);
    ctx.lineTo(width - 36, 208);
    ctx.stroke();
    ctx.setLineDash([]);

    // Line items
    let y = 258;
    spec.items.forEach(([label, price]) => {
      ctx.fillStyle = '#1E293B';
      ctx.font = '500 21px "DM Sans", sans-serif';
      ctx.fillText(label, 36, y);

      ctx.fillStyle = '#0F172A';
      ctx.font = '600 21px "JetBrains Mono", monospace';
      const priceW = ctx.measureText(price).width;
      ctx.fillText(price, width - 36 - priceW, y);
      y += 48;
    });

    // Total divider
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(36, y + 10);
    ctx.lineTo(width - 36, y + 10);
    ctx.stroke();

    // Total row
    ctx.fillStyle = '#0F172A';
    ctx.font = '700 26px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('TOTAL PAID', 36, y + 60);

    ctx.font = '700 30px "JetBrains Mono", monospace';
    const totalW = ctx.measureText(spec.total).width;
    ctx.fillText(spec.total, width - 36 - totalW, y + 60);

    // Deduction summary box
    const boxY = y + 92;
    ctx.fillStyle = '#ECFDF5';
    ctx.fillRect(36, boxY, width - 72, 54);
    ctx.strokeStyle = '#A7F3D0';
    ctx.lineWidth = 2;
    ctx.strokeRect(36, boxY, width - 72, 54);

    ctx.fillStyle = '#047857';
    ctx.font = '700 19px "JetBrains Mono", monospace';
    ctx.fillText(spec.badge, 54, boxY + 34);

    // Receipt barcode lines at bottom
    const barY = height - 86;
    ctx.fillStyle = '#1E293B';
    for (let x = 44; x < width - 44; x += 9) {
      const barW = (x * 7) % 5 === 0 ? 5 : 2.5;
      const barH = (x * 13) % 4 === 0 ? 34 : 28;
      ctx.fillRect(x, barY, barW, barH);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, maxAnisotropy);
  texture.needsUpdate = true;
  return texture;
}

function createRoundedTrayGeometry(width: number, depth: number, radius: number, height: number) {
  const shape = new THREE.Shape();
  const hw = width / 2;
  const hd = depth / 2;
  shape.moveTo(-hw + radius, -hd);
  shape.lineTo(hw - radius, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + radius);
  shape.lineTo(hw, hd - radius);
  shape.quadraticCurveTo(hw, hd, hw - radius, hd);
  shape.lineTo(-hw + radius, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - radius);
  shape.lineTo(-hw, -hd + radius);
  shape.quadraticCurveTo(-hw, -hd, -hw + radius, -hd);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: 0.035,
    bevelSize: 0.035,
    bevelSegments: 3,
  });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function createPieArcGeometry(
  innerR: number,
  outerR: number,
  startAngle: number,
  endAngle: number,
  depth: number
) {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outerR, startAngle, endAngle, false);
  shape.lineTo(Math.cos(endAngle) * innerR, Math.sin(endAngle) * innerR);
  shape.absarc(0, 0, innerR, endAngle, startAngle, true);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function TaxReceiptDeskModel({
  isSoftwareGl,
  reducedMotion,
}: {
  isSoftwareGl: boolean;
  reducedMotion: boolean;
}) {
  const { gl } = useThree();
  const parallaxRef = useRef<THREE.Group>(null);
  const scanBarRef = useRef<THREE.Group>(null);

  const {
    trayGeo,
    glassDeckGeo,
    frontTex,
    leftTex,
    rightTex,
    pieGeometries,
  } = useMemo(() => {
    const maxAniso = gl.capabilities.getMaxAnisotropy();

    const tGeo = createRoundedTrayGeometry(4.4, 2.7, 0.24, 0.14);
    const gGeo = createRoundedTrayGeometry(4.15, 2.45, 0.18, 0.04);

    const fTex = createReceiptTexture(
      {
        vendor: 'STAPLES BUSINESS',
        subtitle: 'Office Supplies · Schedule C Line 18',
        date: '2026-02-08',
        refNo: 'STP-44109',
        items: [
          ['HP Black Toner (2x)', '$112.00'],
          ['Archive File Folders', '$25.00'],
          ['Sales Tax (8.3%)', '$11.40'],
        ],
        total: '$148.40',
        badge: '100% TAX DEDUCTIBLE · $148.40',
        accent: '#059669',
      },
      maxAniso
    );

    const lTex = createReceiptTexture(
      {
        vendor: 'DELTA AIR LINES',
        subtitle: 'Travel & Lodging · Schedule C Line 24a',
        date: '2026-03-19',
        refNo: 'DL-78219',
        items: [
          ['Round-Trip Airfare', '$424.60'],
          ['Carrier Taxes & Fees', '$38.20'],
        ],
        total: '$462.80',
        badge: '100% TAX DEDUCTIBLE · $462.80',
        accent: '#2563EB',
      },
      maxAniso
    );

    const rTex = createReceiptTexture(
      {
        vendor: 'APPLE STORE',
        subtitle: 'Equipment · Schedule C Line 13',
        date: '2026-05-04',
        refNo: 'APL-33910',
        items: [
          ['27" Studio Display', '$1,195.08'],
          ['State Sales Tax', '$103.92'],
        ],
        total: '$1,299.00',
        badge: '100% TAX DEDUCTIBLE · $1,299.00',
        accent: '#0891B2',
      },
      maxAniso
    );

    // 4-segment extruded 3D donut/pie chart representing deduction categories
    const slices = [
      { start: 0.06, end: 2.35, color: '#059669' }, // Equipment & Supplies (emerald)
      { start: 2.43, end: 4.1, color: '#2563EB' }, // Travel & Lodging (cobalt)
      { start: 4.18, end: 5.35, color: '#0891B2' }, // Software & Cloud (teal)
      { start: 5.43, end: 6.22, color: '#4F46E5' }, // Meals & Other (indigo)
    ];

    const pGeos = slices.map((s) => ({
      geo: createPieArcGeometry(0.24, 0.56, s.start, s.end, 0.14),
      color: s.color,
    }));

    return {
      trayGeo: tGeo,
      glassDeckGeo: gGeo,
      frontTex: fTex,
      leftTex: lTex,
      rightTex: rTex,
      pieGeometries: pGeos,
    };
  }, [gl]);

  useEffect(() => {
    return () => {
      trayGeo.dispose();
      glassDeckGeo.dispose();
      frontTex.dispose();
      leftTex.dispose();
      rightTex.dispose();
      pieGeometries.forEach((p) => p.geo.dispose());
    };
  }, [trayGeo, glassDeckGeo, frontTex, leftTex, rightTex, pieGeometries]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);

    if (parallaxRef.current) {
      const targetX = reducedMotion ? 0.14 : 0.14 - state.pointer.y * 0.14;
      const targetY = reducedMotion ? -0.22 : -0.22 + state.pointer.x * 0.22;
      parallaxRef.current.rotation.x = THREE.MathUtils.damp(
        parallaxRef.current.rotation.x,
        targetX,
        4.5,
        dt
      );
      parallaxRef.current.rotation.y = THREE.MathUtils.damp(
        parallaxRef.current.rotation.y,
        targetY,
        4.5,
        dt
      );
    }

    if (!reducedMotion && scanBarRef.current) {
      const t = state.clock.getElapsedTime();
      scanBarRef.current.position.y = 0.96 + Math.sin(t * 1.45) * 0.72;
    }
  });

  const barData = [
    { x: 0.92, h: 0.36, color: '#2563EB' },
    { x: 1.14, h: 0.58, color: '#059669' },
    { x: 1.36, h: 0.84, color: '#059669' },
    { x: 1.58, h: 0.48, color: '#3B82F6' },
    { x: 1.8, h: 1.05, color: '#10B981' },
  ];

  return (
    <group ref={parallaxRef} position={[0, -0.45, 0]} rotation={[0.14, -0.22, 0]}>
      <Float
        speed={reducedMotion ? 0 : 1.15}
        rotationIntensity={reducedMotion ? 0 : 0.07}
        floatIntensity={reducedMotion ? 0 : 0.14}
        floatingRange={[-0.05, 0.05]}
      >
        {/* Base Brushed Aluminum & Slate Ledger Plinth */}
        <mesh geometry={trayGeo} position={[0, -0.14, 0]}>
          <meshStandardMaterial color="#1E293B" metalness={0.86} roughness={0.28} />
        </mesh>

        {/* Smoked Glass Ledger Surface Plate */}
        <mesh geometry={glassDeckGeo} position={[0, 0.01, 0]}>
          <meshPhysicalMaterial
            color="#0F172A"
            metalness={0.18}
            roughness={0.12}
            clearcoat={1}
            clearcoatRoughness={0.08}
            transparent
            opacity={isSoftwareGl ? 0.86 : 0.92}
          />
        </mesh>

        {/* Secondary Background Receipt Left (Delta Air Lines) */}
        <group position={[-0.78, 0.98, -0.42]} rotation={[-0.12, 0.24, 0.08]}>
          <mesh>
            <boxGeometry args={[1.38, 1.84, 0.025]} />
            <meshStandardMaterial map={leftTex} roughness={0.78} metalness={0.04} />
          </mesh>
        </group>

        {/* Secondary Background Receipt Right (Apple Store) */}
        <group position={[0.74, 0.94, -0.5]} rotation={[-0.1, -0.22, -0.07]}>
          <mesh>
            <boxGeometry args={[1.38, 1.84, 0.025]} />
            <meshStandardMaterial map={rightTex} roughness={0.78} metalness={0.04} />
          </mesh>
        </group>

        {/* Primary Hero Receipt Card (Staples Business) */}
        <group position={[0, 1.02, 0.04]} rotation={[-0.08, 0, 0]}>
          <mesh>
            <boxGeometry args={[1.64, 2.18, 0.035]} />
            <meshStandardMaterial map={frontTex} roughness={0.72} metalness={0.03} />
          </mesh>

          {/* Subtle frosted glass scanner frame around primary receipt */}
          <mesh position={[0, 0, 0.026]}>
            <boxGeometry args={[1.72, 2.26, 0.01]} />
            <meshPhysicalMaterial
              color="#93C5FD"
              metalness={0.1}
              roughness={0.08}
              clearcoat={1}
              transparent
              opacity={0.14}
              depthWrite={false}
            />
          </mesh>
        </group>

        {/* Sweeping Emerald OCR Laser Scanner Bar */}
        <group ref={scanBarRef} position={[0, 1.02, 0.14]}>
          <mesh>
            <boxGeometry args={[1.88, 0.036, 0.05]} />
            <meshStandardMaterial color="#334155" metalness={0.92} roughness={0.2} />
          </mesh>
          <mesh position={[0, 0, -0.03]}>
            <boxGeometry args={[1.74, 0.022, 0.14]} />
            <meshStandardMaterial
              color="#10B981"
              emissive="#10B981"
              emissiveIntensity={2.2}
              transparent
              opacity={0.85}
            />
          </mesh>
        </group>

        {/* Left Front Deck: Physical 3D Category Pie / Donut Chart */}
        <group position={[-1.34, 0.07, 0.62]}>
          {/* Mini circular brushed plinth */}
          <mesh position={[0, 0.01, 0]}>
            <cylinderGeometry args={[0.64, 0.68, 0.04, 48]} />
            <meshStandardMaterial color="#334155" metalness={0.88} roughness={0.24} />
          </mesh>
          {pieGeometries.map((slice, idx) => (
            <mesh key={idx} geometry={slice.geo} position={[0, 0.03, 0]}>
              <meshPhysicalMaterial
                color={slice.color}
                metalness={0.22}
                roughness={0.22}
                clearcoat={0.85}
                clearcoatRoughness={0.12}
              />
            </mesh>
          ))}
        </group>

        {/* Right Front Deck: Physical 3D Monthly Bar Chart */}
        <group position={[0, 0.06, 0.62]}>
          {/* Chart base rail */}
          <mesh position={[1.36, 0.01, 0]}>
            <boxGeometry args={[1.18, 0.03, 0.34]} />
            <meshStandardMaterial color="#334155" metalness={0.88} roughness={0.24} />
          </mesh>
          {barData.map((bar, idx) => (
            <mesh key={idx} position={[bar.x, bar.h / 2 + 0.03, 0]}>
              <boxGeometry args={[0.14, bar.h, 0.16]} />
              <meshPhysicalMaterial
                color={bar.color}
                metalness={0.2}
                roughness={0.22}
                clearcoat={0.9}
                clearcoatRoughness={0.1}
              />
            </mesh>
          ))}
        </group>
      </Float>
    </group>
  );
}

function StaticReceiptFallback() {
  return (
    <div className="relative w-full h-full flex items-center justify-center p-6">
      <div className="w-full max-w-sm rounded-xl bg-white text-slate-900 border border-slate-200 p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div>
            <div className="text-[11px] font-mono text-emerald-700 font-semibold">
              CLEARLEDGER OCR VERIFIED
            </div>
            <div className="text-base font-bold text-slate-900 mt-0.5">Staples Business Depot</div>
          </div>
          <span className="font-mono tabular-nums text-xs text-slate-500">#STP-44109</span>
        </div>
        <div className="space-y-2 text-xs">
          <div className="flex justify-between">
            <span className="text-slate-600">HP Black Toner (2x)</span>
            <span className="font-mono tabular-nums font-medium">$112.00</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-600">Archive File Folders</span>
            <span className="font-mono tabular-nums font-medium">$25.00</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-600">Sales Tax (8.3%)</span>
            <span className="font-mono tabular-nums font-medium">$11.40</span>
          </div>
        </div>
        <div className="pt-3 border-t border-slate-900 flex justify-between items-baseline">
          <span className="text-xs font-bold">TOTAL PAID</span>
          <span className="font-mono tabular-nums text-lg font-bold">$148.40</span>
        </div>
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11px] font-mono font-semibold text-emerald-800">
          SCHEDULE C LINE 18 · 100% TAX DEDUCTIBLE
        </div>
      </div>
    </div>
  );
}

export function ReceiptLedger3DScene({
  heightClass = 'h-[380px] sm:h-[450px] lg:h-[520px]',
}: {
  heightClass?: string;
} = {}) {
  const [webglInfo] = useState<WebGLSupportInfo>(() => detectWebGLSupport());
  const [contextLost, setContextLost] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(media.matches);
    const onChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  if (!webglInfo.supported || contextLost) {
    return (
      <div className={`relative w-full ${heightClass} flex items-center justify-center`}>
        <StaticReceiptFallback />
      </div>
    );
  }

  return (
    <div
      className={`relative w-full ${heightClass} select-none`}
      aria-label="Interactive 3D receipt OCR scanner and tax deduction charts"
    >
      <div
        className="pointer-events-none absolute inset-6 rounded-full opacity-75"
        style={{
          background:
            'radial-gradient(circle at 50% 50%, rgba(16,185,129,0.16) 0%, rgba(59,130,246,0.12) 44%, transparent 72%)',
        }}
      />

      <Canvas
        dpr={webglInfo.isSoftwareGl ? 1 : [1, 2]}
        camera={{ position: [0.35, 1.35, 5.1], fov: 38, near: 0.1, far: 40 }}
        gl={{
          antialias: !webglInfo.isSoftwareGl,
          alpha: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.08,
        }}
        onCreated={({ gl }) => {
          gl.outputColorSpace = THREE.SRGBColorSpace;
          const canvasEl = gl.domElement;
          const handleLost = (e: Event) => {
            e.preventDefault();
            setContextLost(true);
          };
          const handleRestored = () => {
            setContextLost(false);
          };
          canvasEl.addEventListener('webglcontextlost', handleLost, false);
          canvasEl.addEventListener('webglcontextrestored', handleRestored, false);
        }}
      >
        <StudioEnvironment />

        {/* Studio 3-point lighting tailored for crisp receipt paper & glossy 3D charts */}
        <hemisphereLight args={['#E2E8F0', '#090D16', 0.9]} />
        <directionalLight position={[4, 6, 5]} intensity={1.75} color="#FFFFFF" />
        <directionalLight position={[-4, 3, -3]} intensity={1.6} color="#60A5FA" />
        <pointLight position={[0, 1.1, 1.2]} intensity={0.9} distance={5} color="#10B981" />

        <TaxReceiptDeskModel
          isSoftwareGl={webglInfo.isSoftwareGl}
          reducedMotion={reducedMotion}
        />

        <OrbitControls
          enableZoom={false}
          enablePan={false}
          enableDamping={!webglInfo.isSoftwareGl}
          dampingFactor={0.05}
          minPolarAngle={Math.PI * 0.24}
          maxPolarAngle={Math.PI * 0.58}
          minAzimuthAngle={-Math.PI * 0.38}
          maxAzimuthAngle={Math.PI * 0.38}
        />
      </Canvas>

      <div className="pointer-events-none absolute bottom-2 inset-x-0 flex justify-center">
        <span className="text-xs text-slate-400/85 tracking-wide">
          Drag to inspect scanned receipts &amp; 3D deduction charts
        </span>
      </div>
    </div>
  );
}
