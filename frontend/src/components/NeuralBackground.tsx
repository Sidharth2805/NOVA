import { useEffect, useRef } from "react";

interface FloatingCell {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  depth: number; // 0 (far) to 1 (near)
  rot: number;
  vRot: number;
  wobblePhase: number;
  corePulsePhase: number;
  granules: { dx: number; dy: number; r: number; alpha: number }[];
}

interface NeuralPathway {
  startX: number;
  startY: number;
  cp1X: number;
  cp1Y: number;
  cp2X: number;
  cp2Y: number;
  endX: number;
  endY: number;
  width: number;
  branches: {
    t: number;
    cpX: number;
    cpY: number;
    endX: number;
    endY: number;
  }[];
}

interface ElectricSignal {
  pathwayIdx: number;
  isBranch: boolean;
  branchIdx: number;
  progress: number;
  speed: number;
  size: number;
  color: string;
}

export function NeuralBackground() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let rafId = 0;
    let tick = 0;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const onResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
      initBrainAndPathways();
    };
    window.addEventListener("resize", onResize);

    // Exact user-uploaded brain image in enhanced high resolution (Lanczos-4, CLAHE & Deep Teal blended)
    const brainImg = new Image();
    brainImg.src = "/neural_brain_enhanced_rgba.webp?v=2";
    let brainImgLoaded = false;
    brainImg.onload = () => {
      brainImgLoaded = true;
    };

    // 1. Floating Cells in background with glowing cores (Inspired by Reference Image 2) - Delicate Micro Sizing
    const cellCount = Math.min(26, Math.max(16, Math.floor((width * height) / 50000)));
    const cells: FloatingCell[] = Array.from({ length: cellCount }, (_, i) => {
      const depth = 0.35 + (i / cellCount) * 0.65;
      const baseR = 5 + depth * 9; // Delicate micro-cell radius (6.5px to 14px)
      const granules = Array.from({ length: 6 }, () => {
        const ang = Math.random() * Math.PI * 2;
        const dist = Math.random() * (baseR * 0.65);
        return {
          dx: Math.cos(ang) * dist,
          dy: Math.sin(ang) * dist,
          r: 0.5 + Math.random() * 0.8,
          alpha: 0.3 + Math.random() * 0.4,
        };
      });

      return {
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * (0.16 + depth * 0.12),
        vy: (Math.random() - 0.5) * (0.14 + depth * 0.1),
        radius: baseR,
        depth,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.002,
        wobblePhase: Math.random() * Math.PI * 2,
        corePulsePhase: Math.random() * Math.PI * 2,
        granules,
      };
    });

    // 2. Central Brain Geometry and Glowing Pathways (Inspired by Reference Image 1)
    let pathways: NeuralPathway[] = [];
    let signals: ElectricSignal[] = [];

    const initBrainAndPathways = () => {
      pathways = [];
      const cx = width * 0.5;
      const cy = height * 0.48;
      const bScale = Math.min(width * 0.28, Math.max(160, Math.min(260, height * 0.26)));

      // Subtle synaptic circuits strictly confined inside central brain (NO radiating side lines)
      const circuitCount = 16;
      for (let i = 0; i < circuitCount; i++) {
        const ang1 = (i / circuitCount) * Math.PI * 2;
        const ang2 = ang1 + (Math.random() - 0.5) * 1.0;
        const r1 = bScale * (0.12 + (i % 4) * 0.07);
        const r2 = bScale * (0.1 + ((i + 2) % 4) * 0.07);

        const startX = cx + Math.cos(ang1) * r1;
        const startY = cy + Math.sin(ang1) * (r1 * 0.82);
        const endX = cx + Math.cos(ang2) * r2;
        const endY = cy + Math.sin(ang2) * (r2 * 0.82);

        const midX = (startX + endX) * 0.5 + (Math.random() - 0.5) * 18;
        const midY = (startY + endY) * 0.5 + (Math.random() - 0.5) * 18;

        pathways.push({
          startX,
          startY,
          cp1X: midX,
          cp1Y: midY,
          cp2X: midX,
          cp2Y: midY,
          endX,
          endY,
          width: 1.0,
          branches: [],
        });
      }

      // Subtle synaptic spark pulses confined strictly to brain core
      signals = Array.from({ length: 20 }, (_, i) => ({
        pathwayIdx: i % pathways.length,
        isBranch: false,
        branchIdx: 0,
        progress: Math.random(),
        speed: 0.003 + Math.random() * 0.004,
        size: 2.0 + Math.random() * 1.6,
        color: i % 3 === 0 ? "#fde047" : i % 2 === 0 ? "#fb923c" : "#f97316",
      }));
    };

    initBrainAndPathways();

    // Helper: Bezier point calculation
    const getCubicBezier = (
      p0x: number,
      p0y: number,
      p1x: number,
      p1y: number,
      p2x: number,
      p2y: number,
      p3x: number,
      p3y: number,
      t: number
    ) => {
      const u = 1 - t;
      const tt = t * t;
      const uu = u * u;
      const uuu = uu * u;
      const ttt = tt * t;

      const x = uuu * p0x + 3 * uu * t * p1x + 3 * u * tt * p2x + ttt * p3x;
      const y = uuu * p0y + 3 * uu * t * p1y + 3 * u * tt * p2y + ttt * p3y;
      return { x, y };
    };



    // Draw background 3D floating biological cells (Reference Image 2) - Delicate Micro Sizing
    const drawFloatingCell = (cell: FloatingCell) => {
      ctx.save();
      ctx.translate(cell.x, cell.y);
      ctx.rotate(cell.rot);

      const wobble = Math.sin(tick * 1.5 + cell.wobblePhase) * (cell.radius * 0.08);
      const r = Math.max(3, cell.radius + wobble);
      const alpha = 0.32 + cell.depth * 0.48;

      // 1. Outer Translucent Cytoplasmic Halo & Bilayer Membrane (Rich Deep Teal)
      const haloGrad = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r);
      haloGrad.addColorStop(0, `rgba(8, 58, 70, ${0.15 * alpha})`);
      haloGrad.addColorStop(0.65, `rgba(13, 85, 100, ${0.35 * alpha})`);
      haloGrad.addColorStop(0.9, `rgba(19, 115, 134, ${0.65 * alpha})`);
      haloGrad.addColorStop(1, `rgba(28, 148, 172, ${0.85 * alpha})`);

      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      // Organic membrane contour with subtle undulations
      const steps = 18;
      for (let i = 0; i <= steps; i++) {
        const ang = (i / steps) * Math.PI * 2;
        const undulate = Math.sin(ang * 5 + tick * 2 + cell.wobblePhase) * (r * 0.04);
        const pr = r + undulate;
        const px = Math.cos(ang) * pr;
        const py = Math.sin(ang) * pr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.fill();

      // Refractive membrane edge highlight (Deep teal rim bioluminescence)
      ctx.strokeStyle = `rgba(45, 185, 212, ${0.75 * alpha})`;
      ctx.lineWidth = 1.0;
      ctx.stroke();

      // 2. Cytoplasmic Granules & Micro-vesicles
      for (const g of cell.granules) {
        ctx.fillStyle = `rgba(253, 247, 238, ${g.alpha * alpha * 0.6})`;
        ctx.beginPath();
        ctx.arc(g.dx, g.dy, g.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Glowing Inner Nucleus / Energetic Core (Pink-Orange bioluminescence like in Ref 2)
      const coreR = Math.max(1.8, r * 0.4);
      const corePulse = 1 + Math.sin(tick * 2 + cell.corePulsePhase) * 0.08;
      const coreGrad = ctx.createRadialGradient(-coreR * 0.2, -coreR * 0.2, coreR * 0.1, 0, 0, coreR * corePulse);
      coreGrad.addColorStop(0, `rgba(255, 237, 213, ${0.95 * alpha})`); // Bright white-cream center
      coreGrad.addColorStop(0.35, `rgba(249, 115, 22, ${0.85 * alpha})`); // Vibrant sunset orange
      coreGrad.addColorStop(0.7, `rgba(244, 63, 94, ${0.65 * alpha})`); // Rose-coral luminescence
      coreGrad.addColorStop(1, `rgba(13, 148, 136, 0)`);

      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(0, 0, coreR * corePulse, 0, Math.PI * 2);
      ctx.fill();

      // Dense chromatin speckles inside core
      ctx.fillStyle = `rgba(255, 255, 255, ${0.8 * alpha})`;
      for (let s = 0; s < 4; s++) {
        const sa = (s / 4) * Math.PI * 2 + tick;
        const sd = coreR * 0.45 * Math.sin(s * 2);
        ctx.beginPath();
        ctx.arc(Math.cos(sa) * sd, Math.sin(sa) * sd, 0.7, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    };

    // Draw Central 3D Illuminated Brain (Inspired by Reference Image 1)
    const drawCentralBrain = (cx: number, cy: number, bScale: number) => {
      ctx.save();
      ctx.translate(cx, cy);

      // Deep ambient glow surrounding the central brain (Rich Deep Teal)
      const ambientPulse = 1 + 0.04 * Math.sin(tick * 1.8);
      const bgGlow = ctx.createRadialGradient(0, 0, bScale * 0.3, 0, 0, bScale * 1.5 * ambientPulse);
      bgGlow.addColorStop(0, "rgba(14, 76, 90, 0.45)");
      bgGlow.addColorStop(0.45, "rgba(9, 50, 60, 0.28)");
      bgGlow.addColorStop(0.8, "rgba(249, 115, 22, 0.08)");
      bgGlow.addColorStop(1, "rgba(3, 28, 34, 0)");

      ctx.fillStyle = bgGlow;
      ctx.beginPath();
      ctx.arc(0, 0, bScale * 1.5 * ambientPulse, 0, Math.PI * 2);
      ctx.fill();

      // Anatomical Cerebral Hemispheres Profile (Sculpted 3D Brain Anatomy)
      // Main Cerebrum Body
      ctx.beginPath();
      // Frontal lobe -> Cranial vault (Parietal) -> Occipital pole -> Cerebellum -> Temporal -> Brainstem
      const wR = bScale * 1.15;
      const hR = bScale * 0.92;

      // Volumetric shading fill (Deep Teal Cortex)
      const brainVolGrad = ctx.createRadialGradient(-wR * 0.25, -hR * 0.3, hR * 0.2, 0, 0, wR);
      brainVolGrad.addColorStop(0, "#135d6e"); // Illuminated deep teal upper cortex
      brainVolGrad.addColorStop(0.4, "#0b414d"); // Deep teal mid-cortex
      brainVolGrad.addColorStop(0.8, "#062a32"); // Shadowed basal cortex
      brainVolGrad.addColorStop(1, "#031a20"); // Deep oceanic perimeter

      ctx.fillStyle = brainVolGrad;

      // Smooth anatomical brain perimeter contour
      ctx.beginPath();
      ctx.moveTo(-wR * 0.85, -hR * 0.1); // Frontal anterior pole
      ctx.bezierCurveTo(-wR * 0.9, -hR * 0.65, -wR * 0.45, -hR * 0.98, 0, -hR * 0.95); // Superior cranial curve
      ctx.bezierCurveTo(wR * 0.55, -hR * 0.92, wR * 0.98, -hR * 0.55, wR * 0.88, 0.0); // Occipital curve
      ctx.bezierCurveTo(wR * 0.95, hR * 0.45, wR * 0.65, hR * 0.82, wR * 0.35, hR * 0.75); // Cerebellar bulge
      ctx.bezierCurveTo(wR * 0.15, hR * 0.95, -wR * 0.1, hR * 0.95, -wR * 0.18, hR * 0.65); // Brainstem transition
      ctx.bezierCurveTo(-wR * 0.5, hR * 0.72, -wR * 0.8, hR * 0.35, -wR * 0.85, -hR * 0.1); // Temporal lobe
      ctx.closePath();
      ctx.fill();

      // Outer cortical rim glow (Deep teal with luminous crest)
      ctx.strokeStyle = "rgba(45, 185, 212, 0.75)";
      ctx.lineWidth = 2.0;
      ctx.stroke();

      // Deep Cerebellum horizontal folia striations (Inferior posterior)
      ctx.strokeStyle = "rgba(28, 148, 172, 0.45)";
      ctx.lineWidth = 1.2;
      for (let f = 0; f < 5; f++) {
        const fy = hR * 0.42 + f * 7;
        ctx.beginPath();
        ctx.moveTo(wR * 0.35, fy);
        ctx.quadraticCurveTo(wR * 0.62, fy + 4, wR * 0.75, fy - 6);
        ctx.stroke();
      }

      // Sculpted 3D Cortical Gyri and Sulci (Organic brain folding convolutions)
      const sulciCurves = [
        // Sylvian / Lateral sulcus (Temporal-Frontal fissure)
        [[-wR * 0.65, hR * 0.12], [-wR * 0.25, hR * 0.05], [wR * 0.15, hR * 0.18], [wR * 0.55, hR * 0.05]],
        // Central sulcus of Rolando
        [[-wR * 0.08, -hR * 0.88], [-wR * 0.05, -hR * 0.45], [0.0, -hR * 0.15], [wR * 0.05, hR * 0.05]],
        // Precentral and Postcentral gyri folds
        [[-wR * 0.35, -hR * 0.78], [-wR * 0.28, -hR * 0.42], [-wR * 0.22, -hR * 0.1]],
        [[-wR * 0.62, -hR * 0.45], [-wR * 0.52, -hR * 0.25], [-wR * 0.45, 0.0]],
        // Parietal-Occipital gyri ribbons
        [[wR * 0.22, -hR * 0.82], [wR * 0.32, -hR * 0.48], [wR * 0.45, -hR * 0.18]],
        [[wR * 0.52, -hR * 0.72], [wR * 0.68, -hR * 0.38], [wR * 0.72, -hR * 0.05]],
        // Frontal gyri lobes
        [[-wR * 0.75, -hR * 0.25], [-wR * 0.55, -hR * 0.35], [-wR * 0.38, -hR * 0.58]],
        [[-wR * 0.68, 0.0], [-wR * 0.48, hR * 0.12], [-wR * 0.28, hR * 0.25]],
        // Temporal convolutions
        [[-wR * 0.45, hR * 0.35], [-wR * 0.15, hR * 0.42], [wR * 0.18, hR * 0.45]],
        [[-wR * 0.35, hR * 0.55], [-wR * 0.05, hR * 0.58], [wR * 0.25, hR * 0.58]],
      ];

      for (let sIdx = 0; sIdx < sulciCurves.length; sIdx++) {
        const pts = sulciCurves[sIdx];
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);

        for (let p = 1; p < pts.length; p++) {
          const prev = pts[p - 1];
          const cur = pts[p];
          const mx = (prev[0] + cur[0]) * 0.5;
          const my = (prev[1] + cur[1]) * 0.5 + Math.sin(tick * 1.5 + sIdx) * 1.2;
          ctx.quadraticCurveTo(prev[0], prev[1], mx, my);
        }

        // Shaded groove
        ctx.strokeStyle = "rgba(4, 22, 26, 0.85)";
        ctx.lineWidth = 3.2;
        ctx.stroke();

        // Luminous ridge crest (Deep teal highlight)
        ctx.strokeStyle = "rgba(45, 185, 212, 0.65)";
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      // Radiant Core Nexus (Where major neural trunks connect into the brain)
      const nexusGrad = ctx.createRadialGradient(0, 0, 5, 0, 0, bScale * 0.45);
      nexusGrad.addColorStop(0, "rgba(255, 247, 237, 0.95)"); // Brilliant cream core
      nexusGrad.addColorStop(0.2, "rgba(249, 115, 22, 0.75)"); // Intense orange spark
      nexusGrad.addColorStop(0.5, "rgba(23, 132, 153, 0.55)"); // Deep teal transition
      nexusGrad.addColorStop(1, "rgba(3, 28, 34, 0)");

      ctx.fillStyle = nexusGrad;
      ctx.beginPath();
      ctx.arc(0, 0, bScale * 0.45, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    };

    // Draw Subtle Confined Synaptic Pulses (ZERO radiating side lines)
    const drawNeuralPathwaysAndSignals = () => {
      // NOTE: Outer radiating side lines have been completely removed!
      // Only delicate synaptic flashes pulse within the central brain cortex.
      for (let s = 0; s < signals.length; s++) {
        const sig = signals[s];
        if (!reducedMotion) {
          sig.progress += sig.speed;
          if (sig.progress >= 1) {
            sig.progress = 0;
            sig.pathwayIdx = Math.floor(Math.random() * pathways.length);
            sig.speed = 0.003 + Math.random() * 0.004;
          }
        }

        const p = pathways[sig.pathwayIdx];
        if (!p) continue;

        const pt = getCubicBezier(
          p.startX,
          p.startY,
          p.cp1X,
          p.cp1Y,
          p.cp2X,
          p.cp2Y,
          p.endX,
          p.endY,
          sig.progress
        );

        // Radiant subtle synaptic spark burst on the central brain
        const sparkGrad = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, sig.size * 2.6);
        sparkGrad.addColorStop(0, "#ffffff"); // Pure white hot center
        sparkGrad.addColorStop(0.35, sig.color); // Sunset orange / amber
        sparkGrad.addColorStop(0.7, "rgba(249, 115, 22, 0.25)");
        sparkGrad.addColorStop(1, "rgba(3, 28, 34, 0)");

        ctx.fillStyle = sparkGrad;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, sig.size * 2.6, 0, Math.PI * 2);
        ctx.fill();

        // Hot center spark point
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, sig.size * 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    // Main animation loop
    const render = () => {
      tick += 0.016;

      const cx = width * 0.5;
      const cy = height * 0.48;
      const bScale = Math.min(width * 0.28, Math.max(160, Math.min(260, height * 0.26)));

      // 1. Paint rich, immersive Deep Teal atmospheric canvas background
      const bgGrad = ctx.createRadialGradient(
        cx,
        cy,
        bScale * 0.2,
        cx,
        cy,
        Math.max(width, height) * 0.85
      );
      bgGrad.addColorStop(0, "#093d4a"); // Luminous deep teal core epicenter
      bgGrad.addColorStop(0.35, "#062b34"); // Rich deep oceanic teal mid-field
      bgGrad.addColorStop(0.72, "#031c22"); // True deep teal environment
      bgGrad.addColorStop(1, "#021216"); // Deepest oceanic boundary
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // 2. Draw background floating biological cells (Distant fluid layer: depth < 0.65)
      for (const cell of cells) {
        if (cell.depth < 0.65) {
          if (!reducedMotion) {
            cell.x += cell.vx;
            cell.y += cell.vy;
            cell.rot += cell.vRot;
            const pad = cell.radius * 2;
            if (cell.x < -pad) cell.x = width + pad;
            if (cell.x > width + pad) cell.x = -pad;
            if (cell.y < -pad) cell.y = height + pad;
            if (cell.y > height + pad) cell.y = -pad;
          }
          drawFloatingCell(cell);
        }
      }

      // 3. Draw EXACT ENHANCED 3D BRAIN & NEURAL PATHWAYS (User Reference 1 in enhanced 2000x1125 quality)
      if (brainImgLoaded && brainImg.complete) {
        ctx.save();
        const imgAspect = (brainImg.naturalWidth && brainImg.naturalHeight) ? (brainImg.naturalWidth / brainImg.naturalHeight) : (1838 / 1202);
        const targetW = Math.min(width * 0.94, Math.max(760, Math.min(1320, height * 1.45)));
        const targetH = targetW / imgAspect;

        // Subtle biological breathing pulse
        const pulse = 1 + 0.012 * Math.sin(tick * 1.4);
        const pw = targetW * pulse;
        const ph = targetH * pulse;
        const px = cx - pw * 0.5;
        const py = cy - ph * 0.49;

        ctx.globalAlpha = 0.58;
        ctx.drawImage(brainImg, px, py, pw, ph);
        ctx.restore();
      } else {
        // Fallback procedural brain during asset load
        drawCentralBrain(cx, cy, bScale);
      }

      // 4. Draw dynamic glowing electric signal pulses along neural pathways
      drawNeuralPathwaysAndSignals();

      // 5. Draw foreground floating biological cells (Near fluid layer: depth >= 0.65)
      for (const cell of cells) {
        if (cell.depth >= 0.65) {
          if (!reducedMotion) {
            cell.x += cell.vx;
            cell.y += cell.vy;
            cell.rot += cell.vRot;
            const pad = cell.radius * 2;
            if (cell.x < -pad) cell.x = width + pad;
            if (cell.x > width + pad) cell.x = -pad;
            if (cell.y < -pad) cell.y = height + pad;
            if (cell.y > height + pad) cell.y = -pad;
          }
          drawFloatingCell(cell);
        }
      }

      if (!reducedMotion) {
        rafId = requestAnimationFrame(render);
      }
    };

    render();

    return () => {
      window.removeEventListener("resize", onResize);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-0 opacity-70"
    />
  );
}
