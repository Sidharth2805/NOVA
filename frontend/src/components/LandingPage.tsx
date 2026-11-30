import { useState, useEffect, useRef } from "react";
import {
  Accessibility,
  Activity,
  ArrowRight,
  Brain,
  Compass,
  FileSpreadsheet,
  GitCompareArrows,
  Microscope,
  Play,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { useAccessibility } from "../hooks/useAccessibility";
import { NeuralBackground } from "./NeuralBackground";

interface LandingPageProps {
  onStart: () => void;
  onOpenPrivacy: () => void;
  onOpenTerms: () => void;
}

type MorphoStage = 0 | 1 | 2 | 3;

interface StageInfo {
  step: string;
  title: string;
  subtitle: string;
  description: string;
  marker: string;
  metricLabel: string;
  metricValue: string;
}

const STAGES: StageInfo[] = [
  {
    step: "01",
    title: "Dual-Modality Ingestion & Calibration",
    subtitle: "TIFF Microscopy + 64-Channel MEA Ingestion",
    description:
      "Ingests 16-bit multi-channel fluorescence or transmitted brightfield organoid images alongside 64-channel MEA raw voltage recordings (.csv or MCS .h5). Automatically audits embedded micron-per-pixel metadata and computes Laplacian focus variance.",
    marker: "Embedded TIFF Calibration (µm/px) + Laplacian Blur Variance",
    metricLabel: "Calibration & Focus QC",
    metricValue: "98.4% Validated",
  },
  {
    step: "02",
    title: "Neural Segmentation & MEA Filtering",
    subtitle: "Cellpose 4.2.1 + SciPy Bandpass & MAD Filtering",
    description:
      "Executes Cellpose cyto2 deep learning segmentation to resolve dense soma boundaries, paired with brightfield boundary tracking. Electrophysiology data runs through 300-3000 Hz bandpass filtering and Median Absolute Deviation (MAD) channel rejection to isolate true action potentials.",
    marker: "Cellpose Soma Masks + 5*sigma MEA Spikes",
    metricLabel: "Segmentation Dice / MEA SNR",
    metricValue: "70.5% Dice / 14.2 dB",
  },
  {
    step: "03",
    title: "NeuroMismatch Divergence Detection",
    subtitle: "Structural vs. Functional Discordance Matrix",
    description:
      "Cross-evaluates morphological shrinkage against electrical network firing shifts relative to vehicle control. Flags neuroactive decoupling where acute synaptic silencing or hyperexcitability occurs independently of gross tissue shrinkage.",
    marker: "Discordance Threshold: |ΔMFR| ≥ 25% with |ΔMorph| < 12%",
    metricLabel: "Mismatch Detection AUC",
    metricValue: "91.75% Test AUC",
  },
  {
    step: "04",
    title: "DriftGuard Audit & Evidence Trace",
    subtitle: "Deterministic QC + SHA-256 Traceable PDF Reports",
    description:
      "Evaluates statistical outlier z-scores (|z| > 2.2), biological replicate adequacy (n ≥ 3), and batch illumination. Compiles reproducible Normal and Extended AI reports with every observation grounded in cryptographic SHA-256 file hashes.",
    marker: "SHA-256 Verified Data Hashes + Welch's t-test",
    metricLabel: "Evidence Traceability",
    metricValue: "100% Cryptographic",
  },
];

export function LandingPage({ onStart, onOpenPrivacy, onOpenTerms }: LandingPageProps) {
  const { openModal: openA11y, activeFeaturesCount } = useAccessibility();
  const [activeStage, setActiveStage] = useState<MorphoStage>(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const stageCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Auto-advance stages if playing
  useEffect(() => {
    if (!isPlaying) return;
    const interval = setInterval(() => {
      setActiveStage((prev) => ((prev + 1) % 4) as MorphoStage);
    }, 4500);
    return () => clearInterval(interval);
  }, [isPlaying]);

  // Canvas interactive simulation of Brain Morphogenesis & Neural Network Flow
  useEffect(() => {
    const canvas = stageCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId = 0;
    let t = 0;
    const w = (canvas.width = canvas.parentElement?.clientWidth || 540);
    const h = (canvas.height = 360);

    const render = () => {
      t += 0.025;
      ctx.clearRect(0, 0, w, h);

      const cx = w * 0.5;
      const cy = h * 0.5;

      // STAGE 0: Dual-Modality Ingestion & Calibration (Brightfield Scan + Live Voltage Waveform)
      if (activeStage === 0) {
        // Left: Microscopy scanning boundary
        const scanX = 140;
        const scanY = cy;
        const scanR = 75;

        // Organoid silhouette
        ctx.beginPath();
        for (let i = 0; i <= 36; i++) {
          const ang = (i / 36) * Math.PI * 2;
          const wobble = Math.sin(ang * 4 + t) * 4 + Math.cos(ang * 6) * 3;
          const r = scanR + wobble;
          const px = scanX + Math.cos(ang) * r;
          const py = scanY + Math.sin(ang) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.fillStyle = "rgba(45, 212, 191, 0.14)";
        ctx.fill();
        ctx.strokeStyle = "#2dd4bf";
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Laser scan line
        const scanLineY = scanY - scanR + ((t * 40) % (scanR * 2));
        ctx.strokeStyle = "rgba(249, 115, 22, 0.85)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(scanX - scanR - 10, scanLineY);
        ctx.lineTo(scanX + scanR + 10, scanLineY);
        ctx.stroke();

        // Scale bar & label
        ctx.fillStyle = "#fbf7ee";
        ctx.fillRect(scanX - 50, scanY + scanR + 20, 100, 3);
        ctx.font = "10px monospace";
        ctx.fillStyle = "#fbf7ee";
        ctx.fillText("SCALE: 100 µm (0.65 µm/px)", scanX - 70, scanY + scanR + 38);
        ctx.fillText("LAPLACIAN VAR: 418.2 [PASS]", scanX - 75, scanY - scanR - 20);

        // Right: 64-Channel MEA raw voltage trace streaming
        const waveStartX = 290;
        const waveWidth = w - waveStartX - 30;
        ctx.strokeStyle = "rgba(45, 212, 191, 0.25)";
        ctx.lineWidth = 0.8;
        ctx.strokeRect(waveStartX, 60, waveWidth, h - 120);

        // Baseline grid lines
        for (let g = 0; g < 4; g++) {
          const gy = 80 + g * 55;
          ctx.strokeStyle = "rgba(20, 184, 166, 0.15)";
          ctx.beginPath();
          ctx.moveTo(waveStartX, gy);
          ctx.lineTo(waveStartX + waveWidth, gy);
          ctx.stroke();
        }

        // Live spiking voltage waveform
        ctx.beginPath();
        ctx.strokeStyle = "#f97316";
        ctx.lineWidth = 1.6;
        for (let x = 0; x < waveWidth; x += 2) {
          const wx = waveStartX + x;
          const phase = (x * 0.05 - t * 2);
          let vy = cy + Math.sin(phase) * 6 + Math.cos(phase * 2.3) * 3;
          // Spikes at intervals
          if (Math.sin(x * 0.06 - t * 1.5) > 0.82) {
            vy -= 42 * (Math.sin(x * 0.06 - t * 1.5) - 0.82) * 5;
          }
          if (x === 0) ctx.moveTo(wx, vy);
          else ctx.lineTo(wx, vy);
        }
        ctx.stroke();

        ctx.font = "10px monospace";
        ctx.fillStyle = "#f97316";
        ctx.fillText("MEA RAW TRACE: CH_24 (±1000 µV)", waveStartX + 10, 80);
        ctx.fillText("SAMPLING RATE: 25,000 Hz", waveStartX + 10, h - 75);
      }

      // STAGE 1: Neural Segmentation & MEA Filtering (Cellpose Soma Masks + Spike Rasters)
      else if (activeStage === 1) {
        // Left: Cellpose segmented individual soma masks
        const segX = 140;
        const segY = cy;
        const cellsCount = 38;

        for (let i = 0; i < cellsCount; i++) {
          const angle = (i / cellsCount) * Math.PI * 2 + Math.sin(i * 1.7) * 0.4;
          const dist = 15 + ((i * 17) % 65);
          const cx_cell = segX + Math.cos(angle) * dist;
          const cy_cell = segY + Math.sin(angle) * dist;
          const r = 5 + (i % 4) * 2;

          ctx.fillStyle = i % 2 === 0 ? "rgba(45, 212, 191, 0.45)" : "rgba(45, 212, 191, 0.4)";
          ctx.beginPath();
          ctx.arc(cx_cell, cy_cell, r, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = i % 2 === 0 ? "#2dd4bf" : "#fbf7ee";
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        ctx.font = "10px monospace";
        ctx.fillStyle = "#fbf7ee";
        ctx.fillText("CELLPOSE 4.2.1 CYTO2", segX - 60, segY - 95);
        ctx.fillText("SOMAS: 38 | DICE: 70.5%", segX - 65, segY + 105);

        // Right: 64-Channel Spike Raster matrix (16 channels displayed)
        const rasterX = 290;
        const rasterWidth = w - rasterX - 30;
        const channels = 12;
        const rowH = 18;

        ctx.font = "9px monospace";
        ctx.fillStyle = "#fbf7ee";
        ctx.fillText("SPIKE RASTER (300-3000 Hz BANDPASS + MAD QC)", rasterX, 55);

        for (let ch = 0; ch < channels; ch++) {
          const ry = 75 + ch * rowH;
          ctx.fillStyle = "rgba(110, 231, 183, 0.4)";
          ctx.fillText(`CH${ch < 9 ? '0' : ''}${ch + 1}`, rasterX, ry + 4);

          ctx.strokeStyle = "rgba(20, 184, 166, 0.18)";
          ctx.beginPath();
          ctx.moveTo(rasterX + 35, ry);
          ctx.lineTo(rasterX + rasterWidth, ry);
          ctx.stroke();

          // Action potential raster tick marks
          for (let sp = 0; sp < 14; sp++) {
            const spikeX = rasterX + 40 + ((sp * 37 + ch * 19 + Math.floor(t * 25)) % (rasterWidth - 45));
            ctx.strokeStyle = ch % 4 === 0 ? "#fbf7ee" : "#2dd4bf";
            ctx.lineWidth = 1.3;
            ctx.beginPath();
            ctx.moveTo(spikeX, ry - 6);
            ctx.lineTo(spikeX, ry + 6);
            ctx.stroke();
          }
        }
      }

      // STAGE 2: NeuroMismatch Divergence Detection (2D Structural vs Functional Matrix)
      else if (activeStage === 2) {
        const plotX = cx;
        const plotY = cy;
        const half = 120;

        // Coordinate axes
        ctx.strokeStyle = "rgba(45, 212, 191, 0.35)";
        ctx.lineWidth = 1;
        ctx.strokeRect(plotX - half, plotY - half, half * 2, half * 2);

        ctx.strokeStyle = "rgba(20, 184, 166, 0.25)";
        ctx.beginPath();
        ctx.moveTo(plotX - half, plotY);
        ctx.lineTo(plotX + half, plotY);
        ctx.moveTo(plotX, plotY - half);
        ctx.lineTo(plotX, plotY + half);
        ctx.stroke();

        // Quadrant labels
        ctx.font = "9px monospace";
        ctx.fillStyle = "#2dd4bf";
        ctx.fillText("SYNAPTIC POTENTIATION", plotX - half + 8, plotY - half + 16);
        ctx.fillStyle = "#f97316";
        ctx.fillText("NEUROMISMATCH (SILENT TOXICITY)", plotX - half + 8, plotY + half - 8);
        ctx.fillStyle = "#fbf7ee";
        ctx.fillText("CONCORDANT LOSS", plotX + 10, plotY + half - 8);
        ctx.fillStyle = "#fbf7ee";
        ctx.fillText("MATURATION ACTIVE", plotX + 10, plotY - half + 16);

        // Control point at origin (0,0)
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(plotX, plotY, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillText("Control (0,0)", plotX + 8, plotY - 6);

        // Treated clusters
        const treated = [
          { name: "Drug_A 10µM", dx: -15, dy: -65, color: "#f97316", mismatch: true },
          { name: "Drug_B 50µM", dx: -70, dy: -55, color: "#2dd4bf", mismatch: false },
          { name: "Drug_C 5µM", dx: 45, dy: 50, color: "#fbf7ee", mismatch: false },
          { name: "Drug_D 20µM", dx: -8, dy: 60, color: "#2dd4bf", mismatch: true },
        ];

        for (const tr of treated) {
          const px = plotX + tr.dx;
          const py = plotY + tr.dy;
          const pulseR = 5 + Math.sin(t * 3) * 1.5;

          ctx.fillStyle = tr.color;
          ctx.beginPath();
          ctx.arc(px, py, pulseR, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = "#e2e8f0";
          ctx.fillText(tr.name, px + 8, py + 3);

          if (tr.mismatch) {
            ctx.strokeStyle = "rgba(249, 115, 22, 0.4)";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.arc(px, py, pulseR + 6, 0, Math.PI * 2);
            ctx.stroke();
          }
        }

        ctx.font = "10px monospace";
        ctx.fillStyle = "#fbf7ee";
        ctx.fillText("X: Δ MORPHOLOGY AREA (%)  |  Y: Δ MEAN FIRING RATE (%)", plotX - 140, plotY + half + 26);
      }

      // STAGE 3: DriftGuard Audit & Evidence Trace (8x8 MEA Heatmap + Cryptographic Audit)
      else if (activeStage === 3) {
        // Left: 8x8 MEA spatial array heatmap
        const gridX = 130;
        const gridY = cy;
        const cols = 8;
        const rows = 8;
        const cellS = 18;
        const burstPhase = (t * 2) % (Math.PI * 2);

        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const ex = gridX - (cols * cellS) / 2 + c * cellS;
            const ey = gridY - (rows * cellS) / 2 + r * cellS;
            const distFromC = Math.hypot(c - 3.5, r - 3.5);
            const intensity = Math.max(0, Math.sin(distFromC * 0.8 - burstPhase));

            ctx.fillStyle = `rgba(45, 212, 191, ${0.15 + intensity * 0.55})`;
            ctx.fillRect(ex, ey, cellS - 2, cellS - 2);

            ctx.strokeStyle = "rgba(45, 212, 191, 0.35)";
            ctx.lineWidth = 0.6;
            ctx.strokeRect(ex, ey, cellS - 2, cellS - 2);

            if (intensity > 0.6) {
              ctx.fillStyle = "#ffffff";
              ctx.beginPath();
              ctx.arc(ex + cellS / 2 - 1, ey + cellS / 2 - 1, 2, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }

        ctx.font = "10px monospace";
        ctx.fillStyle = "#2dd4bf";
        ctx.fillText("64-CH SPATIAL BURST HEATMAP", gridX - 75, gridY - 85);
        ctx.fillText("BURST FREQ: 1.42 Hz [SYNCHRONY 0.892]", gridX - 100, gridY + 95);

        // Right: Cryptographic evidence trace panel
        const auditX = 280;
        const auditW = w - auditX - 25;
        ctx.strokeStyle = "rgba(45, 212, 191, 0.35)";
        ctx.lineWidth = 0.8;
        ctx.strokeRect(auditX, 60, auditW, h - 120);

        ctx.font = "10px monospace";
        ctx.fillStyle = "#fbf7ee";
        ctx.fillText("CRYPTOGRAPHIC EVIDENCE AUDIT", auditX + 15, 85);

        const logs = [
          "SHA256: 4f9e12c8...bf9a [VALIDATED]",
          "REPLICATES: n = 4 (≥ 3 REQUIREMENT MET)",
          "OUTLIER AUDIT: |z| < 2.2 [ALL PASS]",
          "WELCH'S T-TEST: p = 0.0034 [SIGNIFICANT]",
          "AI REPORT: GENERATED & TRACEABLE",
        ];

        for (let l = 0; l < logs.length; l++) {
          ctx.fillStyle = l === 4 ? "#fbf7ee" : "#fbf7ee";
          ctx.fillText(`✓ ${logs[l]}`, auditX + 15, 115 + l * 26);
        }
      }

      animId = requestAnimationFrame(render);
    };

    render();
    return () => cancelAnimationFrame(animId);
  }, [activeStage]);

  const engines = [
    {
      idx: "01",
      title: "Cellular & Organoid Morphology",
      desc: "Segments 2-channel fluorescence via Cellpose and brightfield organoids via adaptive Otsu with border clearance and physical calibration audits.",
      icon: Microscope,
      accent: "text-orange-400 border-teal-500/30",
    },
    {
      idx: "02",
      title: "Multi-Electrode Array Intelligence",
      desc: "Processes 64-channel .csv and .h5 electrophysiology through 300 to 3000 Hz bandpass filtering, MAD channel QC, and cross-channel burst synchrony.",
      icon: Activity,
      accent: "text-teal-200 border-teal-500/30",
    },
    {
      idx: "03",
      title: "NeuroMismatch Detection",
      desc: "Detects discordant phenotypes when neuroactive compounds alter electrical firing rates before or independently of gross morphological shrinkage.",
      icon: GitCompareArrows,
      accent: "text-teal-300 border-teal-500/30",
    },
    {
      idx: "04",
      title: "Organoid DriftGuard",
      desc: "Audits focus sharpness through Laplacian variance, checks illumination gradients, flags statistical outliers (|z| > 2.2), and validates replicate power.",
      icon: ShieldAlert,
      accent: "text-orange-400 border-teal-500/30",
    },
    {
      idx: "05",
      title: "NeuroTimeline Dynamics",
      desc: "Tracks longitudinal organoid growth and firing patterns across culture days, computing growth velocity and early electrical shift trajectories.",
      icon: TrendingUp,
      accent: "text-orange-400 border-teal-500/30",
    },
    {
      idx: "06",
      title: "NextBestExperiment & Traceability",
      desc: "Scans for unpaired microscopy and MEA assays, binds every AI conclusion to verifiable SHA-256 data artifacts, and compiles audited PDF reports.",
      icon: Compass,
      accent: "text-teal-200 border-teal-500/30",
    },
  ];

  return (
    <div className="relative min-h-screen bg-[#031c22] lab-grid-bg text-white flex flex-col font-sans">
      <NeuralBackground />

      {/* Top Header */}
      <header className="relative z-10 border-b border-teal-800/40 bg-[#062932] backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src="/nova_logo.png"
              alt="Project NOVA Logo"
              className="h-10 w-10 rounded-md object-cover border border-orange-500/40 shrink-0"
            />
            <div>
              <span className="text-base font-bold text-white tracking-tight">OrganoidScope</span>
              <span className="hidden sm:inline-block ml-2.5 text-xs font-mono text-orange-400/90 tracking-wider">
                NEUROVERSE AI
              </span>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-[#ede3ce]">
            <a href="#morphogenesis" className="hover:text-teal-200 transition-colors">
              Morphogenesis & Flow
            </a>
            <a href="#engines" className="hover:text-teal-200 transition-colors">
              Engines
            </a>
            <a href="#outputs" className="hover:text-teal-200 transition-colors">
              Validated Benchmarks
            </a>
            <a href="#methodology" className="hover:text-teal-200 transition-colors">
              Methodology
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              onClick={openA11y}
              className="inline-flex items-center gap-2 rounded-md border border-teal-700/50 bg-[#0c3d49]/90 hover:bg-[#174450] px-3.5 py-2 text-sm font-medium text-white transition-colors cursor-pointer"
            >
              <Accessibility className="h-4 w-4 text-orange-400" />
              Accessibility
              {activeFeaturesCount > 0 && (
                <span className="px-1.5 rounded bg-teal-500/20 text-teal-200 text-xs font-mono">
                  {activeFeaturesCount}
                </span>
              )}
            </button>
            <button
              onClick={onStart}
              className="hidden sm:inline-flex items-center gap-2 rounded-md bg-orange-600 hover:bg-orange-500 text-white font-semibold px-4 py-2 text-sm font-semibold transition-colors cursor-pointer shadow-md shadow-orange-950/30"
            >
              Enter Workspace
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative z-10 max-w-7xl mx-auto px-6 pt-10 pb-8 space-y-8">
        <div className="max-w-4xl space-y-4 animate-panel">
          <div className="inline-flex items-center gap-2 rounded-md border border-teal-500/30 bg-teal-500/10 px-3 py-1 text-[11px] font-mono text-teal-200">
            <span className="h-1.5 w-1.5 rounded-full bg-orange-500 animate-pulse" />
            CNS SCREENING : BRAIN ORGANOID MORPHOGENESIS + MULTI-ELECTRODE ARRAYS
          </div>
          <h1 className="text-3xl sm:text-5xl font-bold text-white leading-tight tracking-tight">
            Brain Organoid Morphogenesis & Neural Activity Platform
          </h1>
          <p className="text-sm sm:text-base text-[#ede3ce] leading-relaxed max-w-3xl">
            Correlate 3D cellular cytoarchitecture with living electrophysiological network flow.
            Upload microscopy images and 64-channel MEA recordings under shared sample metadata,
            detect structural-functional mismatches, and trace every insight back to SHA-256 data.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              onClick={onStart}
              className="inline-flex items-center gap-2 rounded-md bg-orange-600 hover:bg-orange-500 text-white font-semibold px-5 py-2.5 text-sm font-semibold transition-colors cursor-pointer shadow-lg shadow-orange-950/40"
            >
              Let's Start <ArrowRight className="h-4 w-4" />
            </button>
            <a
              href="#morphogenesis"
              className="inline-flex items-center gap-2 rounded-md border border-teal-700/50 bg-[#08323c]/80 hover:bg-[#0c3d49] px-4 py-2.5 text-sm font-medium text-white transition-colors"
            >
              <Brain className="h-4 w-4 text-orange-400" /> Inspect Pipeline Flow
            </a>
            <a
              href="#outputs"
              className="inline-flex items-center gap-2 rounded-md border border-teal-700/50 bg-[#08323c]/80 hover:bg-[#0c3d49] px-4 py-2.5 text-sm font-medium text-white transition-colors"
            >
              <FileSpreadsheet className="h-4 w-4 text-orange-400" /> View Validated Outputs
            </a>
          </div>
        </div>

        {/* Platform Scope + Live Pipeline Outputs Side-by-Side */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch animate-panel">
          <div className="lg:col-span-5 rounded-lg border border-teal-700/50 bg-[#062932]/75 backdrop-blur-md p-6 flex flex-col justify-between space-y-5 shadow-xl">
            <div className="space-y-4">
              <div className="text-xs font-semibold text-orange-400 font-mono uppercase tracking-wider flex items-center gap-2">
                <Sparkles className="h-3.5 w-3.5" />
                Platform Scope & Benchmarks
              </div>
              <div className="space-y-3.5 text-sm text-[#ede3ce] leading-relaxed">
                <p>
                  <span className="font-semibold text-white">Structural + Functional Synthesis:</span>{" "}
                  Links brightfield and fluorescence organoid contours directly to micro-electrode
                  firing dynamics, burst rates, and synaptic synchrony on identical organoid samples.
                </p>
                <p>
                  <span className="font-semibold text-white">Quality-Aware Evaluation:</span>{" "}
                  Organoid DriftGuard validates physical micron calibrations, sharpness metrics,
                  outliers, and replicate counts before downstream statistical comparisons.
                </p>
                <p>
                  <span className="font-semibold text-white">Grounded Reasoning:</span> AI
                  evaluations query backend computational tools and cite local SHA-256 data hashes.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3 pt-4 border-t border-teal-800/40">
              <div>
                <div className="font-mono text-xl font-bold text-orange-400">94.90%</div>
                <div className="text-sm text-[#fbf7ee]">Train/Dev AUC</div>
              </div>
              <div>
                <div className="font-mono text-xl font-bold text-orange-400">91.75%</div>
                <div className="text-sm text-[#fbf7ee]">Test ROC-AUC</div>
              </div>
              <div>
                <div className="font-mono text-xl font-bold text-orange-400">6 Engines</div>
                <div className="text-sm text-[#fbf7ee]">Orchestrated QC</div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 rounded-lg border border-teal-700/50 bg-[#062932]/75 backdrop-blur-md p-3.5 shadow-xl flex flex-col justify-between">
            <div className="flex items-center justify-between px-1 pb-2 text-xs font-mono text-[#d8cbbb]">
              <span>LIVE PIPELINE OUTPUTS: CELLPOSE + MEA TRACE / RASTER / HEATMAP</span>
              <span className="text-orange-400 font-semibold">VERIFIED</span>
            </div>
            <img
              src="/showcase/pipeline_outputs.jpg"
              alt="OrganoidScope live microscopy segmentation and MEA electrophysiology outputs"
              className="w-full max-h-[430px] rounded border border-teal-700/50 object-contain"
            />
          </div>
        </div>
      </section>

      {/* Orbits Oncology-inspired Interactive Showcase: Brain Morphogenesis & Neural Network Flow */}
      <section
        id="morphogenesis"
        className="relative z-10 max-w-7xl mx-auto px-6 py-10 space-y-6"
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-mono text-orange-400 uppercase tracking-wider">
              <Brain className="h-3.5 w-3.5" />
              Multimodal Screening Architecture
            </div>
            <h2 className="text-2xl font-bold text-white tracking-tight">
              Multimodal Analysis & Quality Orchestration Pipeline
            </h2>
            <p className="text-sm text-[#fbf7ee]">
              Interactive trace through our four-stage ingestion, deep segmentation, NeuroMismatch detection, and evidence-grounded reporting workflow
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsPlaying(!isPlaying)}
              className="inline-flex items-center gap-1.5 rounded-md border border-teal-700/50 bg-[#0c3d49]/80 hover:bg-[#174450] px-3 py-1.5 text-xs font-medium text-white transition cursor-pointer"
            >
              <Play className={`h-3 w-3 ${isPlaying ? "text-orange-400" : "text-[#d8cbbb]"}`} />
              {isPlaying ? "Pause Flow" : "Resume Flow"}
            </button>
            <button
              onClick={() => setActiveStage(0)}
              className="inline-flex items-center gap-1 rounded-md border border-teal-700/50 bg-[#0c3d49]/80 hover:bg-[#174450] px-2.5 py-1.5 text-xs font-medium text-white transition cursor-pointer"
              title="Reset to Stage 1"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* Master Kinetic Stage Box */}
        <div className="rounded-lg border border-teal-700/50 bg-[#062932]/80 backdrop-blur-md overflow-hidden shadow-2xl">
          {/* Top Stage Navigation Tabs */}
          <div className="grid grid-cols-2 md:grid-cols-4 border-b border-teal-800/40 divide-x divide-zinc-800/80">
            {STAGES.map((stg, i) => {
              const active = activeStage === i;
              return (
                <button
                  key={stg.step}
                  onClick={() => {
                    setActiveStage(i as MorphoStage);
                    setIsPlaying(false);
                  }}
                  className={`text-left p-4 transition-all cursor-pointer relative ${
                    active
                      ? "bg-teal-500/10 text-white"
                      : "bg-transparent text-[#d8cbbb] hover:bg-[#0c3d49]/40 hover:text-white"
                  }`}
                >
                  {active && (
                    <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-teal-400 to-orange-400" />
                  )}
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs text-orange-400 font-semibold">{stg.step}</span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#0c3d49] text-[#ede3ce]">
                      {stg.metricValue}
                    </span>
                  </div>
                  <div className="text-sm font-semibold mt-1 tracking-tight">{stg.title}</div>
                </button>
              );
            })}
          </div>

          {/* Interactive Simulation & Stage Deep Dive */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-0 items-stretch">
            {/* Left: Canvas Simulation of the Active Stage */}
            <div className="lg:col-span-7 p-6 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-teal-800/40 relative">
              <div className="flex items-center justify-between text-xs font-mono text-[#d8cbbb] pb-2">
                <span className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-orange-500 animate-ping" />
                  LIVE COMPUTATIONAL STREAM : STAGE {STAGES[activeStage].step}
                </span>
                <span className="text-orange-400">{STAGES[activeStage].subtitle}</span>
              </div>

              <div className="relative w-full rounded border border-teal-800/50 bg-[#031c22] overflow-hidden my-2">
                <canvas ref={stageCanvasRef} className="w-full h-[360px] block" />
              </div>

              <div className="flex items-center justify-between text-sm text-[#fbf7ee] pt-2 font-mono">
                <span>STAGE {activeStage + 1} OF 4</span>
                <span className="text-[#ede3ce]">REPRODUCIBLE RESEARCH PIPELINE : VERIFIED</span>
              </div>
            </div>

            {/* Right: Stage Scientific Metrics & Details (Orbits Oncology Box style) */}
            <div className="lg:col-span-5 p-6 flex flex-col justify-between space-y-6 bg-[#08323c]/30">
              <div className="space-y-4">
                <div className="space-y-1">
                  <div className="text-xs font-mono text-orange-400 tracking-wider">
                    PIPELINE STAGE // {STAGES[activeStage].step}
                  </div>
                  <h3 className="text-xl font-bold text-white tracking-tight">
                    {STAGES[activeStage].title}
                  </h3>
                  <div className="text-xs font-medium text-[#fbf7ee]">
                    {STAGES[activeStage].subtitle}
                  </div>
                </div>

                <p className="text-sm text-[#ede3ce] leading-relaxed">
                  {STAGES[activeStage].description}
                </p>

                <div className="rounded border border-teal-700/50 bg-[#08323c]/80 p-3.5 space-y-2">
                  <div className="text-[11px] font-mono text-[#d8cbbb] uppercase">
                    Verified Analysis Artifacts
                  </div>
                  <div className="text-xs font-semibold text-teal-200 font-mono">
                    {STAGES[activeStage].marker}
                  </div>
                </div>
              </div>

              {/* Kinetic Quantitative Metric Card */}
              <div className="rounded border border-teal-500/20 bg-teal-500/5 p-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#d8cbbb] font-mono uppercase">
                    {STAGES[activeStage].metricLabel}
                  </span>
                  <span className="text-orange-400 font-mono font-bold">ACTIVE TARGET</span>
                </div>
                <div className="text-2xl font-bold font-mono text-white tracking-tight">
                  {STAGES[activeStage].metricValue}
                </div>
                <div className="w-full bg-[#0c3d49] h-1.5 rounded overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-teal-400 to-orange-400 transition-all duration-500"
                    style={{ width: `${(activeStage + 1) * 25}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Six Coordinated Engines */}
      <section id="engines" className="relative z-10 max-w-7xl mx-auto px-6 py-10 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-xs font-mono text-orange-400 uppercase tracking-wider">
              System Architecture
            </div>
            <h2 className="text-xl font-semibold text-white tracking-tight mt-1">
              Six Coordinated Analysis & Quality Engines
            </h2>
            <p className="text-sm text-[#fbf7ee] mt-1">
              Every engine operates deterministically over local data artifacts before invoking agentic synthesis
            </p>
          </div>
          <button
            onClick={onStart}
            className="rounded-md border border-teal-500/40 bg-teal-500/10 hover:bg-teal-500/20 px-3.5 py-1.5 text-xs font-medium text-teal-200 transition-colors cursor-pointer"
          >
            Open Workspace
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {engines.map((eng) => {
            const Icon = eng.icon;
            return (
              <div
                key={eng.title}
                className="rounded-lg border border-teal-800/50 bg-[#062932]/75 backdrop-blur-md p-5 space-y-3 hover:border-teal-500/40 transition-all shadow-md group"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs text-teal-200/60 group-hover:text-orange-400 transition-colors">
                    // {eng.idx}
                  </span>
                  <div className={`p-1.5 rounded border ${eng.accent} bg-[#08323c]`}>
                    <Icon className="h-4 w-4" />
                  </div>
                </div>
                <div className="text-sm font-semibold text-white tracking-tight">{eng.title}</div>
                <p className="text-sm text-[#fbf7ee] leading-relaxed">{eng.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Validated Visuals Gallery */}
      <section id="outputs" className="relative z-10 max-w-7xl mx-auto px-6 py-10 space-y-6">
        <div>
          <div className="text-xs font-mono text-orange-400 uppercase tracking-wider">
            Verified Benchmarks
          </div>
          <h2 className="text-xl font-semibold text-white tracking-tight mt-1">
            Validated Model Accuracy & Technical Architecture
          </h2>
          <p className="text-sm text-[#fbf7ee] mt-1">
            Generated directly from Zenodo 10301912 ground-truth masks and our FastAPI + Supabase backend
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-lg border border-teal-700/50 bg-[#062932]/75 backdrop-blur-md p-4 space-y-2.5 shadow-xl">
            <div className="text-xs font-semibold text-orange-400 font-mono">
              ROC CURVE (ZENODO 10301912 ORGANOID-GROUPED SPLITS)
            </div>
            <img
              src="/showcase/roc_curve.jpg"
              alt="Pixel-level ROC Curve for Train/Dev vs Held-Out Test"
              className="w-full rounded border border-teal-700/50"
            />
          </div>
          <div className="rounded-lg border border-teal-700/50 bg-[#062932]/75 backdrop-blur-md p-4 space-y-2.5 shadow-xl">
            <div className="text-xs font-semibold text-orange-400 font-mono">
              TRAIN VS. HELD-OUT TEST ACCURACY METRICS (%)
            </div>
            <img
              src="/showcase/accuracy_metrics.jpg"
              alt="ROC-AUC, Dice, IoU, Precision, and Recall comparison"
              className="w-full rounded border border-teal-700/50"
            />
          </div>
        </div>

        <div className="rounded-lg border border-teal-700/50 bg-[#062932]/75 backdrop-blur-md p-5 space-y-3 shadow-xl">
          <div className="text-xs font-semibold text-teal-200 font-mono">
            ORCHESTRATED MULTIMODAL SYSTEM ARCHITECTURE
          </div>
          <img
            src="/showcase/architecture.jpg"
            alt="OrganoidScope System Architecture Diagram"
            className="mx-auto max-h-[520px] w-auto rounded border border-teal-700/50 object-contain"
          />
        </div>
      </section>

      {/* Methodology Section */}
      <section id="methodology" className="relative z-10 max-w-7xl mx-auto px-6 pb-12">
        <div className="rounded-lg border border-teal-700/50 bg-[#062932]/75 backdrop-blur-md p-6 flex flex-wrap items-center justify-between gap-6 shadow-xl">
          <div className="space-y-1.5 max-w-2xl">
            <h3 className="text-base font-semibold text-white">
              Ready to analyze your brain organoid cohort?
            </h3>
            <p className="text-sm text-[#fbf7ee] leading-relaxed">
              Launch the workspace to seed the verified benchmark cohort, upload brightfield or
              fluorescence .tif and MEA recordings, inspect segmentation masks, or compile audited PDF reports.
            </p>
          </div>
          <button
            onClick={onStart}
            className="inline-flex items-center gap-2 rounded-md bg-orange-600 hover:bg-orange-500 text-white font-semibold px-5 py-2.5 text-sm font-semibold transition-colors cursor-pointer shadow-lg shadow-orange-950/40"
          >
            Let's Start <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </section>

      {/* Footer */}
      <footer className="relative z-10 mt-auto border-t border-teal-800/40 bg-[#062932] px-6 py-4">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4 text-[11px] text-teal-200/60">
          <span>OrganoidScope Research Software : For Experimental Screening & Computational Phenotyping</span>
          <div className="flex items-center gap-4">
            <button
              onClick={onOpenPrivacy}
              className="hover:text-[#ede3ce] transition-colors cursor-pointer"
            >
              Privacy Policy
            </button>
            <button
              onClick={onOpenTerms}
              className="hover:text-[#ede3ce] transition-colors cursor-pointer"
            >
              Terms and Conditions
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
