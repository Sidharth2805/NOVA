import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Accessibility,
  Activity,
  AlertTriangle,
  ArrowUpDown,
  Bot,
  CheckCircle2,
  Clock,
  Compass,
  Database,
  FileDown,
  FileSpreadsheet,
  FlaskConical,
  Flag,
  GitCompareArrows,
  Home,
  Loader2,
  Microscope,
  Plus,
  Send,
  ShieldAlert,
  ShieldCheck,
  Upload,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { AccessibilityPanel } from "./components/AccessibilityPanel";
import { GuideChatbot, GuideTriggerButton } from "./components/GuideChatbot";
import { LandingPage } from "./components/LandingPage";
import { LegalPage } from "./components/LegalPages";
import { NeuralBackground } from "./components/NeuralBackground";
import { useAccessibility } from "./hooks/useAccessibility";
import { api, apiUrl, type AnalysisRun, type Experiment } from "./services/api";

type Tab = "overview" | "samples" | "inspector" | "validation" | "assistant";
type ViewMode = "landing" | "workspace" | "privacy" | "terms";
type InspectorSort =
  | "newest"
  | "oldest"
  | "max_elements"
  | "min_elements"
  | "not_approved_first"
  | "approved_first"
  | "highest_firing"
  | "microscopy_first"
  | "mea_first";

function FormattedAssistantText({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <div className="space-y-1.5 text-xs text-white leading-relaxed">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;
        const headingMatch = trimmed.match(/^(?:[-*]\s*)?\*\*(.+?)\*\*:?\s*(.*)$/);
        if (headingMatch) {
          return (
            <p key={i}>
              <span className="font-semibold text-orange-400">{headingMatch[1]}:</span>{" "}
              <span>{headingMatch[2]}</span>
            </p>
          );
        }
        return <p key={i}>{trimmed}</p>;
      })}
    </div>
  );
}

interface UploadTimerState {
  modality: "Microscopy" | "MEA";
  modeLabel: string;
  totalFiles: number;
  completedFiles: number;
  currentFileName: string;
  stage: "uploading" | "observations" | "done";
  startedAt: number;
  elapsedSec: number;
  estTotalSec: number;
  finishedDurationSec?: number;
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  if (mins === 0) return `${rem}s`;
  return `${mins}m ${rem.toString().padStart(2, "0")}s`;
}

export default function App() {
  const qc = useQueryClient();
  const { openModal: openA11y, activeFeaturesCount, settings, speakText } = useAccessibility();

  const [viewMode, setViewMode] = useState<ViewMode>("landing");
  const [selectedExpId, setSelectedExpId] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [inspectorSort, setInspectorSort] = useState<InspectorSort>("newest");
  const [inspectorModality, setInspectorModality] = useState<"all" | "microscopy" | "mea">("all");
  const [showNewExp, setShowNewExp] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  // New Experiment Form
  const [expName, setExpName] = useState("");
  const [studyCode, setStudyCode] = useState("");
  const [cellLine, setCellLine] = useState("iPSC-derived cortical organoid");

  // New Sample Form
  const [sampleCode, setSampleCode] = useState("");
  const [treatment, setTreatment] = useState("Control");
  const [conc, setConc] = useState("0");
  const [timepoint, setTimepoint] = useState("d14");
  const [bioRep, setBioRep] = useState("1");
  const [batchId, setBatchId] = useState("batch_1");

  // Upload state
  const [uploadSampleId, setUploadSampleId] = useState<number | null>(null);
  const [imgMode, setImgMode] = useState<"cellpose" | "organoid_brightfield">("cellpose");
  const [pixelSizeUm, setPixelSizeUm] = useState("");
  const [uploadTimer, setUploadTimer] = useState<UploadTimerState | null>(null);
  const [aiStartedAt, setAiStartedAt] = useState<number | null>(null);
  const [aiElapsedSec, setAiElapsedSec] = useState<number>(0);

  useEffect(() => {
    if (!uploadTimer || uploadTimer.stage === "done") return;
    const id = setInterval(() => {
      setUploadTimer((prev) => {
        if (!prev || prev.stage === "done") return prev;
        return { ...prev, elapsedSec: (Date.now() - prev.startedAt) / 1000 };
      });
    }, 250);
    return () => clearInterval(id);
  }, [uploadTimer?.startedAt, uploadTimer?.stage]);

  useEffect(() => {
    if (!aiStartedAt) {
      setAiElapsedSec(0);
      return;
    }
    const id = setInterval(() => {
      setAiElapsedSec((Date.now() - aiStartedAt) / 1000);
    }, 250);
    return () => clearInterval(id);
  }, [aiStartedAt]);

  // Wake backend silently on load and keep session warm while tab is visible
  useEffect(() => {
    fetch(apiUrl("/health")).catch(() => {});
    const id = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetch(apiUrl("/health")).catch(() => {});
      }
    }, 10 * 60 * 1000);
    return () => clearInterval(id);
  }, []);

  // AI Assistant state
  const [question, setQuestion] = useState("");
  const [aiHistory, setAiHistory] = useState<
    { q: string; a: string; tools: string[]; model: string }[]
  >([]);

  // Delete confirmations
  const [expToDelete, setExpToDelete] = useState<Experiment | null>(null);
  const [runToDelete, setRunToDelete] = useState<AnalysisRun | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const experimentsQuery = useQuery({
    queryKey: ["experiments"],
    queryFn: api.listExperiments,
  });

  const experiments = experimentsQuery.data ?? [];
  const activeExpId = selectedExpId ?? experiments[0]?.id ?? null;

  const detailQuery = useQuery({
    queryKey: ["exp-detail", activeExpId],
    queryFn: () => api.getExperimentDetail(activeExpId!),
    enabled: activeExpId !== null,
  });

  const qualityQuery = useQuery({
    queryKey: ["exp-qc", activeExpId],
    queryFn: () => api.getQuality(activeExpId!),
    enabled: activeExpId !== null,
  });

  const compareQuery = useQuery({
    queryKey: ["exp-compare", activeExpId],
    queryFn: () => api.getCompare(activeExpId!),
    enabled: activeExpId !== null,
  });

  const timecourseQuery = useQuery({
    queryKey: ["exp-tc", activeExpId],
    queryFn: () => api.getTimecourse(activeExpId!),
    enabled: activeExpId !== null,
  });

  const orchestratedQuery = useQuery({
    queryKey: ["exp-orch", activeExpId],
    queryFn: () => api.getOrchestrated(activeExpId!),
    enabled: activeExpId !== null,
  });

  const validationQuery = useQuery({
    queryKey: ["exp-validation", activeExpId],
    queryFn: () => api.getExperimentValidation(activeExpId!),
    enabled: activeExpId !== null && tab === "validation",
  });

  const invalidateExp = (id: number | null) => {
    const tasks: Promise<void>[] = [qc.invalidateQueries({ queryKey: ["experiments"] })];
    if (id) {
      tasks.push(
        qc.invalidateQueries({ queryKey: ["exp-detail", id] }),
        qc.invalidateQueries({ queryKey: ["exp-qc", id] }),
        qc.invalidateQueries({ queryKey: ["exp-compare", id] }),
        qc.invalidateQueries({ queryKey: ["exp-tc", id] }),
        qc.invalidateQueries({ queryKey: ["exp-orch", id] }),
        qc.invalidateQueries({ queryKey: ["exp-validation", id] })
      );
    }
    return Promise.all(tasks);
  };

  const seedMutation = useMutation({
    mutationFn: api.seedDemo,
    onSuccess: (res) => {
      setSelectedExpId(res.experiment_id);
      setViewMode("workspace");
      invalidateExp(res.experiment_id);
    },
  });

  const createExpMutation = useMutation({
    mutationFn: () =>
      api.createExperiment({
        name: expName,
        study_code: studyCode,
        cell_line: cellLine,
        is_synthetic: false,
      }),
    onSuccess: (exp) => {
      setShowNewExp(false);
      setExpName("");
      setStudyCode("");
      setSelectedExpId(exp.id);
      setViewMode("workspace");
      invalidateExp(exp.id);
    },
  });

  const createSampleMutation = useMutation({
    mutationFn: () =>
      api.createSample(activeExpId!, {
        sample_code: sampleCode,
        treatment,
        concentration: parseFloat(conc) || 0,
        concentration_unit: "uM",
        timepoint,
        biological_replicate: parseInt(bioRep, 10) || 1,
        batch_id: batchId || "batch_1",
      }),
    onSuccess: (s) => {
      setSampleCode("");
      setUploadSampleId(s.id);
      invalidateExp(activeExpId);
    },
  });

  const uploadImgMutation = useMutation({
    mutationFn: async ({ sampleId, files }: { sampleId: number; files: File[] }) => {
      const startedAt = Date.now();
      const basePerFile = imgMode === "cellpose" ? 8 : 3;
      const totalMb = files.reduce((acc, f) => acc + f.size / (1024 * 1024), 0);
      const initialEst = Math.max(3, Math.round(files.length * basePerFile + totalMb * 1.5 + 2));

      setUploadTimer({
        modality: "Microscopy",
        modeLabel: imgMode === "cellpose" ? "Cellpose Segmentation" : "Brightfield Organoid",
        totalFiles: files.length,
        completedFiles: 0,
        currentFileName: files[0]?.name ?? "",
        stage: "uploading",
        startedAt,
        elapsedSec: 0,
        estTotalSec: initialEst,
      });

      for (let i = 0; i < files.length; i++) {
        await api.uploadMicroscopy(sampleId, files[i], imgMode, pixelSizeUm || undefined);

        const nowElapsed = (Date.now() - startedAt) / 1000;
        const completed = i + 1;
        const avgPerFile = nowElapsed / completed;
        const remainingFiles = files.length - completed;
        const updatedEst = Math.max(
          Math.ceil(nowElapsed + 1.5),
          Math.round(nowElapsed + remainingFiles * avgPerFile + 1.5)
        );
        setUploadTimer((prev) =>
          prev
            ? {
                ...prev,
                completedFiles: completed,
                currentFileName:
                  completed < files.length
                    ? files[i + 1].name
                    : "Generating cross-modal observations & QC...",
                stage: completed < files.length ? "uploading" : "observations",
                elapsedSec: nowElapsed,
                estTotalSec: updatedEst,
              }
            : null
        );
      }

      await invalidateExp(activeExpId);
      const finishedSec = (Date.now() - startedAt) / 1000;
      setUploadTimer((prev) =>
        prev
          ? {
              ...prev,
              stage: "done",
              elapsedSec: finishedSec,
              finishedDurationSec: finishedSec,
            }
          : null
      );
    },
    onError: (err) => {
      setUploadTimer(null);
      setActionNotice(
        `Failed to analyze uploaded file: ${err instanceof Error ? err.message : String(err)}`
      );
      setTimeout(() => setActionNotice(null), 6000);
    },
  });

  const uploadMeaMutation = useMutation({
    mutationFn: async ({ sampleId, files }: { sampleId: number; files: File[] }) => {
      const startedAt = Date.now();
      const totalMb = files.reduce((acc, f) => acc + f.size / (1024 * 1024), 0);
      const initialEst = Math.max(2, Math.round(files.length * 1.5 + totalMb * 0.8 + 1.5));

      setUploadTimer({
        modality: "MEA",
        modeLabel: "Electrophysiology Spike & Burst Analysis",
        totalFiles: files.length,
        completedFiles: 0,
        currentFileName: files[0]?.name ?? "",
        stage: "uploading",
        startedAt,
        elapsedSec: 0,
        estTotalSec: initialEst,
      });

      for (let i = 0; i < files.length; i++) {
        await api.uploadMea(sampleId, files[i]);

        const nowElapsed = (Date.now() - startedAt) / 1000;
        const completed = i + 1;
        const avgPerFile = nowElapsed / completed;
        const remainingFiles = files.length - completed;
        const updatedEst = Math.max(
          Math.ceil(nowElapsed + 1),
          Math.round(nowElapsed + remainingFiles * avgPerFile + 1.5)
        );
        setUploadTimer((prev) =>
          prev
            ? {
                ...prev,
                completedFiles: completed,
                currentFileName:
                  completed < files.length
                    ? files[i + 1].name
                    : "Generating cross-modal observations & QC...",
                stage: completed < files.length ? "uploading" : "observations",
                elapsedSec: nowElapsed,
                estTotalSec: updatedEst,
              }
            : null
        );
      }

      await invalidateExp(activeExpId);
      const finishedSec = (Date.now() - startedAt) / 1000;
      setUploadTimer((prev) =>
        prev
          ? {
              ...prev,
              stage: "done",
              elapsedSec: finishedSec,
              finishedDurationSec: finishedSec,
            }
          : null
      );
    },
    onError: (err) => {
      setUploadTimer(null);
      setActionNotice(
        `Failed to analyze uploaded file: ${err instanceof Error ? err.message : String(err)}`
      );
      setTimeout(() => setActionNotice(null), 6000);
    },
  });

  const reviewMutation = useMutation({
    mutationFn: ({ runId, status }: { runId: number; status: "approved" | "flagged" }) =>
      api.reviewRun(runId, status),
    onSuccess: () => invalidateExp(activeExpId),
  });

  const askMutation = useMutation({
    mutationFn: (q: string) => {
      setAiStartedAt(Date.now());
      return api.askAssistant(activeExpId!, q);
    },
    onSuccess: (res, q) => {
      setAiStartedAt(null);
      setAiHistory((prev) => [
        ...prev,
        { q, a: res.answer, tools: res.tool_calls_used, model: res.model },
      ]);
      setQuestion("");
    },
    onError: () => setAiStartedAt(null),
  });

  const deleteExpMutation = useMutation({
    mutationFn: (id: number) => api.deleteExperiment(id),
    onSuccess: (res) => {
      setExpToDelete(null);
      setActionNotice(`Experiment "${res.name}" successfully deleted.`);
      setTimeout(() => setActionNotice(null), 5000);
      qc.invalidateQueries({ queryKey: ["experiments"] });
      setSelectedExpId((prev) => {
        if (prev === res.experiment_id) {
          const remaining = experiments.filter((e) => e.id !== res.experiment_id);
          return remaining[0]?.id ?? null;
        }
        return prev;
      });
    },
    onError: (err) => {
      setActionNotice(`Failed to delete experiment: ${err instanceof Error ? err.message : String(err)}`);
      setTimeout(() => setActionNotice(null), 5000);
    },
  });

  const deleteRunMutation = useMutation({
    mutationFn: (runId: number) => api.deleteRun(runId),
    onSuccess: (res) => {
      setRunToDelete(null);
      setActionNotice(`Analysis test run #${res.run_id} successfully deleted.`);
      setTimeout(() => setActionNotice(null), 5000);
      invalidateExp(activeExpId);
    },
    onError: (err) => {
      setActionNotice(`Failed to delete test run: ${err instanceof Error ? err.message : String(err)}`);
      setTimeout(() => setActionNotice(null), 5000);
    },
  });

  const activeExp: Experiment | undefined = detailQuery.data?.experiment;
  const samples = detailQuery.data?.samples ?? [];
  const runs = detailQuery.data?.runs ?? [];
  const sortedRuns = [...runs]
    .filter((r) => inspectorModality === "all" || r.modality === inspectorModality)
    .sort((a, b) => {
      const aElems = Number(a.metrics_json?.object_count ?? -1);
      const bElems = Number(b.metrics_json?.object_count ?? -1);
      const aRate = Number(a.metrics_json?.mean_firing_rate_hz ?? -1);
      const bRate = Number(b.metrics_json?.mean_firing_rate_hz ?? -1);
      const aApproved = a.review_status === "approved" ? 1 : 0;
      const bApproved = b.review_status === "approved" ? 1 : 0;

      switch (inspectorSort) {
        case "oldest":
          return a.id - b.id;
        case "max_elements":
          if (bElems !== aElems) return bElems - aElems;
          return b.id - a.id;
        case "min_elements":
          if (aElems !== bElems) return aElems - bElems;
          return a.id - b.id;
        case "not_approved_first":
          if (aApproved !== bApproved) return aApproved - bApproved;
          return b.id - a.id;
        case "approved_first":
          if (bApproved !== aApproved) return bApproved - aApproved;
          return b.id - a.id;
        case "highest_firing":
          if (bRate !== aRate) return bRate - aRate;
          return b.id - a.id;
        case "microscopy_first":
          if (a.modality !== b.modality) return a.modality === "microscopy" ? -1 : 1;
          return b.id - a.id;
        case "mea_first":
          if (a.modality !== b.modality) return a.modality === "mea" ? -1 : 1;
          return b.id - a.id;
        case "newest":
        default:
          return b.id - a.id;
      }
    });
  const qcReport = qualityQuery.data;
  const orch = orchestratedQuery.data;
  const compareGroups = compareQuery.data?.groups ?? [];
  const timecourseSeries = timecourseQuery.data?.series ?? [];

  const chartGroups = compareGroups.map((g) => ({
    label: `${g.treatment} ${g.concentration}${g.concentration_unit}`,
    object_count: g.structural.object_count.mean ?? 0,
    mean_firing_rate_hz: g.functional.mean_firing_rate_hz.mean ?? 0,
    mean_area_px: g.structural.mean_area_px.mean ?? 0,
  }));

  // Novelty Scatter Matrix: Structural % Change vs Functional % Change
  const quadrantPoints = compareGroups
    .filter((g) => g.vs_control.object_count_pct_change !== undefined)
    .map((g) => ({
      name: `${g.treatment} (${g.concentration} ${g.concentration_unit})`,
      structural_pct: g.vs_control.object_count_pct_change ?? 0,
      functional_pct: g.vs_control.mean_firing_rate_pct_change ?? 0,
      replicates: g.n_biological_replicates * 40,
    }));

  const allTimepoints = Array.from(
    new Set(timecourseSeries.flatMap((s) => s.points.map((p) => p.timepoint)))
  ).sort();
  const timecourseChartData = allTimepoints.map((tp) => {
    const row: Record<string, string | number | null> = { timepoint: tp };
    for (const s of timecourseSeries) {
      const pt = s.points.find((p) => p.timepoint === tp);
      row[`${s.group}_mfr`] = pt?.mean_firing_rate_hz.mean ?? null;
    }
    return row;
  });

  const hasMicro = runs.some((r) => r.modality === "microscopy");
  const hasMea = runs.some((r) => r.modality === "mea");

  const workflowSteps = [
    { label: "1. Study Created", done: Boolean(activeExp), target: "overview" as Tab },
    { label: "2. Samples Added", done: samples.length > 0, target: "samples" as Tab },
    { label: "3. Imaging & MEA", done: hasMicro && hasMea, target: "samples" as Tab },
    { label: "4. QC & Inspector", done: runs.length > 0 && qcReport !== undefined, target: "inspector" as Tab },
    { label: "5. Multimodal Report", done: compareGroups.length >= 2, target: "overview" as Tab },
  ];

  const qcBadge = () => {
    if (!qcReport) return null;
    if (qcReport.suitability_status === "suitable") {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-md bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-[#fbf7ee] border border-teal-500/30">
          <CheckCircle2 className="h-3.5 w-3.5" /> QC Suitable
        </span>
      );
    }
    if (qcReport.suitability_status === "suitable_with_warnings") {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-md bg-teal-500/10 px-2.5 py-1 text-xs font-medium text-[#fbf7ee] border border-teal-500/30">
          <AlertTriangle className="h-3.5 w-3.5" /> QC Warnings ({qcReport.issue_count})
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-[#fbf7ee] border border-teal-500/30">
        <ShieldAlert className="h-3.5 w-3.5" /> QC Limited ({qcReport.issue_count})
      </span>
    );
  };

  if (viewMode === "landing") {
    return (
      <>
        <LandingPage
          onStart={() => setViewMode("workspace")}
          onOpenPrivacy={() => setViewMode("privacy")}
          onOpenTerms={() => setViewMode("terms")}
        />
        <AccessibilityPanel />
      </>
    );
  }

  return (
    <div className="relative flex min-h-screen bg-[#031c22] lab-grid-bg text-white">
      <NeuralBackground />
      {/* Sidebar */}
      <aside className="relative z-10 w-72 shrink-0 border-r border-teal-800/40 bg-[#062932]/75 backdrop-blur-md backdrop-blur-xs p-4 flex flex-col gap-4">
        <div className="flex items-center gap-2.5 pb-3 border-b border-teal-800/30">
          <img
            src="/nova_logo.png"
            alt="Project NOVA Logo"
            className="h-9 w-9 rounded-md object-cover border border-orange-500/40 shrink-0"
          />
          <div>
            <h1 className="text-sm font-semibold text-white leading-tight tracking-tight">
              OrganoidScope
            </h1>
            <p className="text-[11px] text-[#d8cbbb]">Multimodal Organoid Analysis</p>
          </div>
        </div>

        <div className="flex gap-2">
          <button
            onClick={() => setShowNewExp((v) => !v)}
            className="flex-1 flex items-center justify-center gap-1.5 rounded-md bg-orange-600 hover:bg-orange-500 text-white font-semibold px-3 py-2 text-xs font-medium text-white transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> New Study
          </button>
          <button
            onClick={() => seedMutation.mutate()}
            disabled={seedMutation.isPending}
            className="flex-1 flex items-center justify-center gap-1.5 rounded-md bg-[#0c3d49] hover:bg-[#174450] border border-teal-700/50 px-3 py-2 text-xs font-medium text-white transition-colors cursor-pointer disabled:opacity-50"
          >
            {seedMutation.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-400" />
            ) : (
              <Database className="h-3.5 w-3.5 text-orange-400" />
            )}
            {seedMutation.isPending ? "Seeding..." : "Seed Demo"}
          </button>
        </div>

        {showNewExp && (
          <div className="rounded-md border border-teal-700/50 bg-[#031d24]/95 p-3 space-y-2 animate-panel">
            <input
              value={expName}
              onChange={(e) => setExpName(e.target.value)}
              placeholder="Experiment Name"
              className="w-full rounded-md bg-[#0c3d49] border border-teal-700/50 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-orange-500"
            />
            <input
              value={studyCode}
              onChange={(e) => setStudyCode(e.target.value)}
              placeholder="Study Code (e.g. ORG-2026-01)"
              className="w-full rounded-md bg-[#0c3d49] border border-teal-700/50 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-orange-500"
            />
            <input
              value={cellLine}
              onChange={(e) => setCellLine(e.target.value)}
              placeholder="Cell Line"
              className="w-full rounded-md bg-[#0c3d49] border border-teal-700/50 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-orange-500"
            />
            <button
              onClick={() => createExpMutation.mutate()}
              disabled={!expName || !studyCode || createExpMutation.isPending}
              className="w-full rounded-md bg-orange-600 hover:bg-orange-500 text-white font-semibold py-1.5 text-xs font-medium text-white disabled:opacity-50 transition-colors cursor-pointer"
            >
              Create Experiment
            </button>
          </div>
        )}

        <div className="text-[11px] uppercase tracking-wider text-[#fbf7ee]/60 font-semibold mt-1">
          Experiments ({experiments.length})
        </div>
        <div className="flex-1 overflow-y-auto space-y-1.5">
          {experiments.map((exp) => (
            <div
              key={exp.id}
              className={`group flex items-center justify-between rounded-md p-2.5 border transition-all ${
                activeExpId === exp.id && viewMode === "workspace"
                  ? "bg-teal-500/10 border-teal-500/40 text-white"
                  : "bg-[#031d24]/40 border-teal-800/40 text-[#ede3ce] hover:bg-[#0c3d49]/60 hover:border-teal-700/50"
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setSelectedExpId(exp.id);
                  setViewMode("workspace");
                }}
                className="flex-1 text-left min-w-0 pr-2 cursor-pointer"
              >
                <div className="text-xs font-medium truncate">{exp.name}</div>
                <div className="flex items-center justify-between mt-1">
                  <span className="text-[10px] text-[#d8cbbb] font-mono">{exp.study_code}</span>
                  {exp.is_synthetic && (
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#0c3d49] text-orange-400 border border-teal-700/50">
                      BENCHMARK
                    </span>
                  )}
                </div>
              </button>
              <button
                type="button"
                title={`Delete experiment ${exp.name}`}
                aria-label={`Delete experiment ${exp.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setExpToDelete(exp);
                }}
                className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1.5 rounded text-red-400 hover:text-red-300 hover:bg-red-950/40 border border-transparent hover:border-red-800/50 transition-all cursor-pointer shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          {experiments.length === 0 && (
            <p className="text-xs text-[#fbf7ee]/60 p-2">
              No experiments yet. Click <b>Seed Demo</b> to load the multimodal benchmark.
            </p>
          )}
        </div>
      </aside>

      {/* Main Content + Footer */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0">
        {/* Global Utility Header */}
        <div className="border-b border-teal-800/40 bg-[#08323c]/95 px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setViewMode("landing")}
              className="inline-flex items-center gap-1 rounded-md border border-teal-700/50 bg-[#0c3d49]/90 hover:bg-[#174450] px-2.5 py-1 text-[11px] font-medium text-white transition-colors cursor-pointer"
            >
              <Home className="h-3 w-3 text-orange-400" /> Home
            </button>
            <div className="text-[11px] text-[#d8cbbb] font-mono">
              Integrated Microscopy + MEA Neural Screening Workspace
            </div>
          </div>
          <div className="flex items-center gap-2">
            <GuideTriggerButton onClick={() => setGuideOpen((v) => !v)} />
            <button
              onClick={openA11y}
              className="inline-flex items-center gap-1.5 rounded-md border border-teal-700/50 bg-[#0c3d49]/90 hover:bg-[#174450] px-3 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer"
            >
              <Accessibility className="h-3.5 w-3.5 text-orange-400" />
              Accessibility
              {activeFeaturesCount > 0 && (
                <span className="px-1.5 py-0.2 rounded bg-teal-500/20 text-[#fbf7ee] text-[10px] font-mono">
                  {activeFeaturesCount}
                </span>
              )}
            </button>
          </div>
        </div>

        <main className="flex-1 flex flex-col min-w-0">
          {viewMode !== "workspace" ? (
            <LegalPage page={viewMode} onBack={() => setViewMode("workspace")} />
          ) : activeExp ? (
            <>
              {/* Study Header */}
              <header className="border-b border-teal-800/40 bg-[#062932]/85 px-6 py-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="text-lg font-semibold text-white tracking-tight">
                      {activeExp.name}
                    </h2>
                    {activeExp.is_synthetic && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[#0c3d49] text-orange-400 border border-teal-500/30">
                        SYNTHETIC BENCHMARK
                      </span>
                    )}
                    {qcBadge()}
                  </div>
                  <p className="text-xs text-[#d8cbbb] mt-1">
                    Study: <span className="font-mono text-[#ede3ce]">{activeExp.study_code}</span> |{" "}
                    {activeExp.cell_line} | {samples.length} samples | {runs.length} analysis runs
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <a
                    href={apiUrl(`/api/experiments/${activeExp.id}/export/csv`)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-md border border-teal-700/50 bg-[#0c3d49] hover:bg-[#174450] px-3 py-2 text-xs font-medium text-white transition-colors"
                    title="Export tabular metrics and SHA-256 checksums as CSV"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-orange-400" /> Export CSV
                  </a>
                  <a
                    href={apiUrl(`/api/experiments/${activeExp.id}/report?include_ai=false`)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-md border border-teal-700/50 bg-[#0c3d49] hover:bg-[#174450] px-3 py-2 text-xs font-medium text-white transition-colors"
                    title="Deterministic metrics, QC warnings, plots, and SHA-256 checksums"
                  >
                    <FileDown className="h-3.5 w-3.5 text-orange-400" /> Normal PDF
                  </a>
                  <a
                    href={apiUrl(`/api/experiments/${activeExp.id}/report?include_ai=true`)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-md bg-orange-600 hover:bg-orange-500 text-white font-semibold px-3.5 py-2 text-xs font-medium text-white transition-colors"
                    title="Full Normal PDF plus evidence-grounded Gemini executive summary"
                  >
                    <FileDown className="h-3.5 w-3.5" /> Extended PDF (AI)
                  </a>
                  <button
                    type="button"
                    onClick={() => setExpToDelete(activeExp)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-red-800/60 bg-red-950/40 hover:bg-red-900/50 hover:border-red-700 px-3 py-2 text-xs font-medium text-red-200 transition-colors cursor-pointer"
                    title="Delete this entire experiment test and all associated data"
                  >
                    <Trash2 className="h-3.5 w-3.5 text-red-400" /> Delete Test
                  </button>
                </div>
              </header>

              {/* 5-Step Workflow Progress Bar */}
              <div className="border-b border-teal-800/30 bg-[#031d24] px-6 py-2.5 flex flex-wrap items-center gap-2">
                {workflowSteps.map((st, idx) => (
                  <button
                    key={st.label}
                    onClick={() => setTab(st.target)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium border transition-colors cursor-pointer ${
                      st.done
                        ? "border-teal-500/30 bg-rose-500/10 text-[#fbf7ee]"
                        : "border-teal-800/30 bg-[#031d24]/60 text-[#d8cbbb] hover:border-teal-700/50"
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-sm ${
                        st.done ? "bg-orange-500" : "bg-zinc-600"
                      }`}
                    />
                    {st.label}
                    {idx < workflowSteps.length - 1 && (
                      <span className="text-zinc-600 ml-1">/</span>
                    )}
                  </button>
                ))}
              </div>

              {/* Navigation Tabs */}
              <nav className="border-b border-teal-800/40 px-6 flex gap-6 bg-[#08323c]">
                {(
                  [
                    ["overview", "Overview & Orchestrator", Activity],
                    ["samples", "Samples & Upload", Upload],
                    ["inspector", "Microscopy & MEA Inspector", Microscope],
                    ["validation", "Model Validation", ShieldCheck],
                    ["assistant", "Research Assistant", Bot],
                  ] as const
                ).map(([key, label, Icon]) => (
                  <button
                    key={key}
                    onClick={() => setTab(key)}
                    className={`flex items-center gap-2 py-3 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
                      tab === key
                        ? "border-orange-500 text-orange-400"
                        : "border-transparent text-[#d8cbbb] hover:text-white"
                    }`}
                  >
                    <Icon className="h-4 w-4" /> {label}
                  </button>
                ))}
              </nav>

              <div className="p-6 space-y-6 overflow-y-auto flex-1">
                {/* TAB 1: OVERVIEW & COMPARISON */}
                {tab === "overview" && (
                  <div className="space-y-6 animate-panel">
                    {/* Real Data Summary Strip */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                      <div className="rounded-lg border border-teal-700/50 border-l-4 border-l-orange-400 bg-[#062932]/75 backdrop-blur-md p-4 shadow-xl transition-colors hover:border-teal-600/60">
                        <div className="text-xs sm:text-sm font-bold text-orange-400 uppercase tracking-wider">
                          Registered Organoids
                        </div>
                        <div className="text-2xl sm:text-3xl font-extrabold text-white mt-1.5 font-mono">
                          {samples.length}
                        </div>
                      </div>
                      <div className="rounded-lg border border-teal-700/50 border-l-4 border-l-orange-400 bg-[#062932]/75 backdrop-blur-md p-4 shadow-xl transition-colors hover:border-teal-600/60">
                        <div className="text-xs sm:text-sm font-bold text-orange-400 uppercase tracking-wider">
                          Multimodal Runs
                        </div>
                        <div className="text-2xl sm:text-3xl font-extrabold text-white mt-1.5 font-mono">
                          {runs.length}
                        </div>
                      </div>
                      <div className="rounded-lg border border-teal-700/50 border-l-4 border-l-orange-400 bg-[#062932]/75 backdrop-blur-md p-4 shadow-xl transition-colors hover:border-teal-600/60">
                        <div className="text-xs sm:text-sm font-bold text-orange-400 uppercase tracking-wider">
                          Treatment Arms
                        </div>
                        <div className="text-2xl sm:text-3xl font-extrabold text-white mt-1.5 font-mono">
                          {compareGroups.length}
                        </div>
                      </div>
                      <div className="rounded-lg border border-teal-700/50 border-l-4 border-l-orange-400 bg-[#062932]/75 backdrop-blur-md p-4 shadow-xl transition-colors hover:border-teal-600/60">
                        <div className="text-xs sm:text-sm font-bold text-orange-400 uppercase tracking-wider">
                          DriftGuard Alerts
                        </div>
                        <div className="text-2xl sm:text-3xl font-extrabold text-white mt-1.5 font-mono">
                          {qcReport?.issue_count ?? 0}
                        </div>
                      </div>
                    </div>

                    {/* Orbits-Inspired Neural Plate / Well Phenotyping Grid */}
                    {samples.length > 0 && (
                      <div className="rounded-lg border border-teal-700/50 bg-[#062932]/75 backdrop-blur-md p-5 shadow-2xl relative z-10">
                        <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-2 border-b border-teal-800/40">
                          <div>
                            <h3 className="text-base sm:text-lg font-bold text-white">
                              Neural Organoid Plate & Well Phenotyping Map
                            </h3>
                            <p className="text-sm text-[#fbf7ee] mt-0.5">
                              Click any organoid well to inspect segmentation masks and MEA spike rasters
                            </p>
                          </div>
                          <div className="flex items-center gap-4 text-xs font-mono font-bold">
                            <span className="text-orange-400 bg-orange-500/10 px-2.5 py-1 rounded border border-orange-500/30">TEAL = Control</span>
                            <span className="text-[#fbf7ee] bg-teal-500/10 px-2.5 py-1 rounded border border-teal-500/30">ORANGE = Treated</span>
                            <span className="text-rose-300 bg-rose-500/10 px-2.5 py-1 rounded border border-rose-500/30">ROSE = Flagged</span>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                          {samples.map((s) => {
                            const sRuns = runs.filter((r) => r.sample_id === s.id);
                            const mRun = sRuns.find((r) => r.modality === "microscopy");
                            const eRun = sRuns.find((r) => r.modality === "mea");
                            const isFlagged = sRuns.some((r) => r.review_status === "flagged");
                            const isCtrl = s.treatment.toLowerCase().includes("control");
                            const borderCls = isFlagged
                              ? "border-rose-500/60 bg-[#02161b]/80 backdrop-blur-sm hover:border-rose-400"
                              : isCtrl
                              ? "border-teal-700/50 bg-[#02161b]/80 backdrop-blur-sm hover:border-teal-400"
                              : "border-orange-500/50 bg-[#02161b]/80 backdrop-blur-sm hover:border-orange-400";
                            return (
                              <button
                                key={s.id}
                                onClick={() => setTab("inspector")}
                                className={`text-left rounded-md border p-3 transition-all cursor-pointer shadow-sm hover:shadow-md ${borderCls}`}
                              >
                                <div className="flex items-center justify-between">
                                  <span className="text-xs sm:text-sm font-mono font-bold text-white truncate">
                                    {s.sample_code}
                                  </span>
                                  <span className="text-xs font-mono font-semibold text-orange-400">{s.timepoint}</span>
                                </div>
                                <div className="text-xs font-medium text-[#ede3ce] truncate mt-1">
                                  {s.treatment} {s.concentration}{s.concentration_unit}
                                </div>
                                <div className="mt-2.5 flex items-center justify-between text-xs font-mono font-bold pt-1.5 border-t border-teal-800/40">
                                  <span className="text-orange-400">
                                    C:{mRun?.metrics_json?.object_count ?? "-"}
                                  </span>
                                  <span className="text-[#fbf7ee]">
                                    {eRun?.metrics_json?.mean_firing_rate_hz ?? "-"}Hz
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Quality-Control Summary (High Contrast Opaque Deep Teal & Large Font) */}
                    {qcReport && qcReport.issues.length > 0 && (
                      <div className="rounded-lg border-2 border-orange-500/70 bg-[#062932]/80 backdrop-blur-md p-5 sm:p-6 shadow-2xl relative z-10">
                        <div className="flex items-start sm:items-center gap-3 text-base sm:text-lg font-bold text-white mb-3.5 pb-3 border-b border-teal-700/50">
                          <div className="p-1.5 rounded-md bg-orange-500/20 border border-orange-500/50 text-orange-400 shrink-0">
                            <AlertTriangle className="h-5 w-5 sm:h-6 sm:w-6" />
                          </div>
                          <div>
                            <span className="text-orange-400 font-extrabold text-base sm:text-lg">Quality-Control Summary:</span>{" "}
                            <span className="text-[#fbf7ee] font-semibold text-base sm:text-lg">{qcReport.summary}</span>
                          </div>
                        </div>
                        <ul className="space-y-2.5 text-sm sm:text-base text-[#fbf7ee] max-h-60 overflow-y-auto pr-1">
                          {qcReport.issues.map((iss, idx) => (
                            <li
                              key={idx}
                              className="flex flex-col sm:flex-row sm:items-center gap-2.5 p-3.5 rounded-md bg-[#02161b]/80 backdrop-blur-sm border border-teal-700/60 hover:border-teal-500/60 transition-colors shadow-sm"
                            >
                              <span
                                className={`font-mono text-xs sm:text-sm px-2.5 py-1 rounded font-bold uppercase tracking-wider shrink-0 ${
                                  iss.severity === "error"
                                    ? "bg-rose-950 border border-rose-500 text-rose-200"
                                    : "bg-teal-950 border border-teal-400 text-teal-200"
                                }`}
                              >
                                {iss.code}
                              </span>
                              <span className="font-medium text-white leading-relaxed text-sm sm:text-base">{iss.message}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Charts Row 1 */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                      <div className="rounded-lg border border-teal-700/50 bg-[#062932]/75 backdrop-blur-md p-5 transition-colors hover:border-teal-600/60 shadow-2xl">
                        <h3 className="text-base sm:text-lg font-bold text-white mb-1">
                          Structural vs. Functional Drug Response
                        </h3>
                        <p className="text-sm text-[#fbf7ee] mb-4">
                          Object count (morphology) alongside Mean Firing Rate (Hz)
                        </p>
                        <div className="h-64">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={chartGroups}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#133e49" />
                              <XAxis dataKey="label" tick={{ fill: "#a1a1aa", fontSize: 11 }} />
                              <YAxis yAxisId="left" tick={{ fill: "#f97316", fontSize: 11 }} />
                              <YAxis
                                yAxisId="right"
                                orientation="right"
                                tick={{ fill: "#f97316", fontSize: 11 }}
                              />
                              <Tooltip
                                contentStyle={{
                                  backgroundColor: "#062932",
                                  borderColor: "#133e49",
                                  fontSize: 12,
                                }}
                              />
                              <Legend wrapperStyle={{ fontSize: 11 }} />
                              <Bar
                                yAxisId="left"
                                dataKey="object_count"
                                name="Object Count"
                                fill="#f97316"
                                radius={[3, 3, 0, 0]}
                              />
                              <Bar
                                yAxisId="right"
                                dataKey="mean_firing_rate_hz"
                                name="Mean Firing Rate (Hz)"
                                fill="#f97316"
                                radius={[3, 3, 0, 0]}
                              />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>

                      <div className="rounded-lg border border-teal-700/50 bg-[#062932]/75 backdrop-blur-md p-5 transition-colors hover:border-teal-600/60 shadow-2xl">
                        <h3 className="text-base sm:text-lg font-bold text-white mb-1">
                          Longitudinal Neural Activity Timecourse
                        </h3>
                        <p className="text-sm text-[#fbf7ee] mb-4">
                          Mean Firing Rate (Hz) across culture timepoints
                        </p>
                        <div className="h-64">
                          <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={timecourseChartData}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#133e49" />
                              <XAxis dataKey="timepoint" tick={{ fill: "#a1a1aa", fontSize: 11 }} />
                              <YAxis tick={{ fill: "#a1a1aa", fontSize: 11 }} />
                              <Tooltip
                                contentStyle={{
                                  backgroundColor: "#062932",
                                  borderColor: "#133e49",
                                  fontSize: 12,
                                }}
                              />
                              <Legend wrapperStyle={{ fontSize: 11 }} />
                              {timecourseSeries.map((s, i) => (
                                <Line
                                  key={s.group}
                                  type="monotone"
                                  dataKey={`${s.group}_mfr`}
                                  name={s.group}
                                  stroke={["#f97316", "#f97316", "#f97316", "#f43f5e"][i % 4]}
                                  strokeWidth={2}
                                  dot={{ r: 4 }}
                                />
                              ))}
                            </LineChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                    </div>

                    {/* Novelty Panel: Linked Structural vs Functional Quadrant Matrix */}
                    {quadrantPoints.length > 0 && (
                      <div className="rounded-lg border border-teal-700/50 bg-[#062932]/75 backdrop-blur-md p-5 shadow-2xl">
                        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                          <div>
                            <h3 className="text-base sm:text-lg font-bold text-white">
                              Linked Structural vs. Functional Response Matrix
                            </h3>
                            <p className="text-sm text-[#fbf7ee]">
                              Compares % morphology change (X) vs. % MEA firing-rate change (Y) relative to Control
                            </p>
                          </div>
                          <span className="text-xs font-mono font-bold px-2.5 py-1 rounded bg-teal-500/15 text-orange-400 border border-teal-500/30">
                            MULTIMODAL CORRELATION
                          </span>
                        </div>
                        <div className="h-60">
                          <ResponsiveContainer width="100%" height="100%">
                            <ScatterChart>
                              <CartesianGrid strokeDasharray="3 3" stroke="#133e49" />
                              <XAxis
                                type="number"
                                dataKey="structural_pct"
                                name="Morphology Change"
                                unit="%"
                                tick={{ fill: "#a1a1aa", fontSize: 11 }}
                              />
                              <YAxis
                                type="number"
                                dataKey="functional_pct"
                                name="Firing Rate Change"
                                unit="%"
                                tick={{ fill: "#a1a1aa", fontSize: 11 }}
                              />
                              <ZAxis type="number" dataKey="replicates" range={[80, 300]} />
                              <ReferenceLine x={0} stroke="#1a4e5c" strokeDasharray="3 3" />
                              <ReferenceLine y={0} stroke="#1a4e5c" strokeDasharray="3 3" />
                              <Tooltip
                                cursor={{ strokeDasharray: "3 3" }}
                                contentStyle={{
                                  backgroundColor: "#062932",
                                  borderColor: "#133e49",
                                  fontSize: 12,
                                }}
                              />
                              <Scatter name="Treated Groups" data={quadrantPoints} fill="#f97316" />
                            </ScatterChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                    )}

                    {/* Group Statistics Table */}
                    <div className="rounded-lg border border-teal-700/50 bg-[#062932]/80 backdrop-blur-md shadow-2xl overflow-hidden">
                      <div className="px-5 py-3.5 border-b border-teal-800/40 text-base sm:text-lg font-bold text-white">
                        Group Comparison & Welch's t-test Statistics
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm text-left">
                          <thead className="bg-[#02161b] text-white font-bold">
                            <tr>
                              <th className="px-4 py-2.5">Group</th>
                              <th className="px-4 py-2.5">n (Bio Reps)</th>
                              <th className="px-4 py-2.5">Objects (Mean +/- SD)</th>
                              <th className="px-4 py-2.5">Mean Area (px)</th>
                              <th className="px-4 py-2.5">MFR (Hz)</th>
                              <th className="px-4 py-2.5">MFR Change vs Ctrl</th>
                              <th className="px-4 py-2.5">p-value (MFR)</th>
                              <th className="px-4 py-2.5">Neural Phenotype</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-800/70">
                            {compareGroups.map((g, idx) => {
                              const sPct = g.vs_control.object_count_pct_change;
                              const fPct = g.vs_control.mean_firing_rate_pct_change;
                              let phenotype = "BASELINE_CONTROL";
                              let phenoCls = "bg-teal-500/15 text-orange-400";
                              if (fPct !== undefined && fPct !== null) {
                                if (Math.abs(fPct) >= 25 && Math.abs(sPct ?? 0) < 12) {
                                  phenotype = "SYNAPTIC_MODULATION";
                                  phenoCls = "bg-teal-500/15 text-[#fbf7ee]";
                                } else if (fPct <= -20 && (sPct ?? 0) <= -15) {
                                  phenotype = "NEURODEGENERATIVE_LOSS";
                                  phenoCls = "bg-rose-500/15 text-[#fbf7ee]";
                                } else if (fPct >= 15 && (sPct ?? 0) >= 10) {
                                  phenotype = "MATURATION_ACTIVE";
                                  phenoCls = "bg-rose-500/15 text-[#fbf7ee]";
                                } else {
                                  phenotype = "CONCORDANT_RESPONSE";
                                  phenoCls = "bg-sky-500/15 text-sky-300";
                                }
                              }
                              return (
                                <tr key={idx} className="hover:bg-[#0c3d49]/30 transition-colors">
                                  <td className="px-4 py-2.5 font-medium text-white">
                                    {g.treatment} ({g.concentration} {g.concentration_unit})
                                  </td>
                                  <td className="px-4 py-2.5 font-mono">{g.n_biological_replicates}</td>
                                  <td className="px-4 py-2.5 font-mono">
                                    {g.structural.object_count.mean ?? "-"} +/-{" "}
                                    {g.structural.object_count.std ?? "-"}
                                  </td>
                                  <td className="px-4 py-2.5 font-mono">
                                    {g.structural.mean_area_px.mean ?? "-"}
                                  </td>
                                  <td className="px-4 py-2.5 text-[#fbf7ee] font-medium font-mono">
                                    {g.functional.mean_firing_rate_hz.mean ?? "-"}
                                  </td>
                                  <td className="px-4 py-2.5 font-mono">
                                    {fPct !== undefined && fPct !== null ? `${fPct}%` : "Baseline"}
                                  </td>
                                  <td className="px-4 py-2.5 font-mono">
                                    {g.vs_control.mean_firing_rate_hz_p_value ?? "-"}
                                  </td>
                                  <td className="px-4 py-2.5">
                                    <span className={`px-2 py-0.5 rounded text-[10px] font-mono ${phenoCls}`}>
                                      {phenotype}
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Orchestrated Engines: NeuroMismatch + NeuroTimeline + NextBestExperiment */}
                    {orch && (
                      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                        <div className="rounded-lg border border-teal-700/50 bg-[#062932]/75 backdrop-blur-md p-5 space-y-3 shadow-2xl">
                          <div className="flex items-center justify-between pb-2 border-b border-teal-800/40">
                            <span className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                              <GitCompareArrows className="h-5 w-5 text-orange-400" /> NeuroMismatch
                            </span>
                            <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-[#02161b] text-orange-400 border border-teal-700/50">
                              {orch.neuromismatch.disagreement_count} alerts
                            </span>
                          </div>
                          {orch.neuromismatch.alerts.length === 0 ? (
                            <p className="text-sm text-[#fbf7ee]">
                              No structural-functional disagreements detected across compared groups.
                            </p>
                          ) : (
                            <div className="space-y-2.5 max-h-52 overflow-y-auto pr-1">
                              {orch.neuromismatch.alerts.map((a, idx) => (
                                <div key={idx} className="rounded-md border border-teal-700/60 bg-[#02161b] p-3 text-sm">
                                  <div className="font-bold text-orange-400">{a.group} ({a.type})</div>
                                  <p className="text-[#fbf7ee] font-medium mt-1 leading-relaxed">{a.explanation}</p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="rounded-lg border border-teal-700/50 bg-[#062932]/75 backdrop-blur-md p-5 space-y-3 shadow-2xl">
                          <div className="flex items-center justify-between pb-2 border-b border-teal-800/40">
                            <div className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                              <Activity className="h-5 w-5 text-orange-400" /> NeuroTimeline Trends
                            </div>
                          </div>
                          {orch.neurotimeline.timeline_insights.length === 0 ? (
                            <p className="text-sm text-[#fbf7ee]">
                              Add 2+ timepoints per group to detect longitudinal shifts.
                            </p>
                          ) : (
                            <div className="space-y-2.5 max-h-52 overflow-y-auto pr-1">
                              {orch.neurotimeline.timeline_insights.map((ins, idx) => (
                                <div key={idx} className="rounded-md border border-teal-700/60 bg-[#02161b] p-3 text-sm">
                                  <div className="flex items-center justify-between">
                                    <span className="font-bold text-white">{ins.group}</span>
                                    {ins.early_electrical_shift && (
                                      <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-rose-950 text-rose-200 border border-rose-500">
                                        EARLY MEA SHIFT
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[#fbf7ee] font-medium mt-1 leading-relaxed">{ins.summary}</p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="rounded-lg border border-teal-700/50 bg-[#062932]/75 backdrop-blur-md p-5 space-y-3 shadow-2xl">
                          <div className="flex items-center justify-between pb-2 border-b border-teal-800/40">
                            <span className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                              <Compass className="h-5 w-5 text-orange-400" /> NextBestExperiment
                            </span>
                            <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-[#02161b] text-orange-400 border border-teal-700/50">
                              {orch.next_best_experiment.recommendation_count} actions
                            </span>
                          </div>
                          {orch.next_best_experiment.recommendations.length === 0 ? (
                            <p className="text-sm text-[#fbf7ee]">
                              All recommended modalities, controls, and replicates are present.
                            </p>
                          ) : (
                            <div className="space-y-2.5 max-h-52 overflow-y-auto pr-1">
                              {orch.next_best_experiment.recommendations.map((rec, idx) => (
                                <div key={idx} className="rounded-md border border-teal-700/60 bg-[#02161b] p-3 text-sm">
                                  <div className="flex items-center gap-2">
                                    <span className={`text-xs font-mono font-bold px-2 py-0.5 rounded ${
                                      rec.priority === "HIGH" ? "bg-rose-950 border border-rose-500 text-rose-200" : "bg-teal-950 border border-teal-400 text-teal-200"
                                    }`}>
                                      {rec.priority}
                                    </span>
                                    <span className="font-bold text-white">{rec.action}</span>
                                  </div>
                                  <p className="text-[#fbf7ee] font-medium mt-1 leading-relaxed">{rec.reason}</p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* End of Experiment: Test Management & Deletion */}
                    <div className="rounded-lg border border-red-900/50 bg-[#1f0a0d]/60 backdrop-blur-md p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 text-red-400 font-semibold text-sm">
                            <Trash2 className="h-4 w-4 text-red-400" />
                            <span>Delete Experiment Test Study</span>
                          </div>
                          <p className="text-xs text-[#ede3ce] max-w-2xl leading-relaxed">
                            Completed this test or need to remove trial data? You can permanently delete this experiment (<span className="font-semibold text-white">{activeExp.name}</span>), including its {samples.length} registered sample(s) and {runs.length} analysis run(s).
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setExpToDelete(activeExp)}
                          className="inline-flex items-center gap-2 rounded-md bg-red-700 hover:bg-red-600 text-white font-semibold px-4 py-2 text-xs transition-colors cursor-pointer shrink-0 shadow-sm"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete This Test
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 2: SAMPLES & UPLOAD */}
                {tab === "samples" && (
                  <div className="space-y-6 animate-panel">
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                      <div className="rounded-lg border border-teal-800/30 bg-[#062932]/75 backdrop-blur-md p-5 space-y-3">
                        <h3 className="text-sm font-semibold text-white">1. Register Organoid Sample</h3>
                        <div className="grid grid-cols-2 gap-3">
                          <input
                            value={sampleCode}
                            onChange={(e) => setSampleCode(e.target.value)}
                            placeholder="Sample ID (e.g. ORG-01)"
                            className="rounded-md bg-[#031d24] border border-teal-700/50 px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
                          />
                          <input
                            value={treatment}
                            onChange={(e) => setTreatment(e.target.value)}
                            placeholder="Treatment (Control / Drug)"
                            className="rounded-md bg-[#031d24] border border-teal-700/50 px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
                          />
                          <input
                            value={conc}
                            onChange={(e) => setConc(e.target.value)}
                            placeholder="Concentration (uM)"
                            className="rounded-md bg-[#031d24] border border-teal-700/50 px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
                          />
                          <input
                            value={timepoint}
                            onChange={(e) => setTimepoint(e.target.value)}
                            placeholder="Timepoint (e.g. d14)"
                            className="rounded-md bg-[#031d24] border border-teal-700/50 px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
                          />
                          <input
                            value={bioRep}
                            onChange={(e) => setBioRep(e.target.value)}
                            placeholder="Biological Replicate #"
                            className="rounded-md bg-[#031d24] border border-teal-700/50 px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
                          />
                          <input
                            value={batchId}
                            onChange={(e) => setBatchId(e.target.value)}
                            placeholder="Batch ID (e.g. batch_1)"
                            className="rounded-md bg-[#031d24] border border-teal-700/50 px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
                          />
                        </div>
                        <button
                          onClick={() => createSampleMutation.mutate()}
                          disabled={!sampleCode || createSampleMutation.isPending}
                          className="w-full rounded-md bg-orange-600 hover:bg-orange-500 text-white font-semibold py-2 text-xs font-medium text-white transition-colors cursor-pointer disabled:opacity-50"
                        >
                          Add Sample
                        </button>
                      </div>

                      <div className="rounded-lg border border-teal-800/30 bg-[#062932]/75 backdrop-blur-md p-5 space-y-4">
                        <h3 className="text-sm font-semibold text-white">
                          2. Upload Microscopy & MEA Files
                        </h3>
                        <select
                          value={uploadSampleId ?? samples[0]?.id ?? ""}
                          onChange={(e) => setUploadSampleId(Number(e.target.value))}
                          className="w-full rounded-md bg-[#031d24] border border-teal-700/50 px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
                        >
                          {samples.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.sample_code} ({s.treatment} {s.concentration}uM, {s.timepoint})
                            </option>
                          ))}
                        </select>

                        <div className="grid grid-cols-2 gap-3">
                          <select
                            value={imgMode}
                            onChange={(e) =>
                              setImgMode(e.target.value as "cellpose" | "organoid_brightfield")
                            }
                            className="rounded-md bg-[#031d24] border border-teal-700/50 px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
                          >
                            <option value="cellpose">Cellpose (Cells/Nuclei)</option>
                            <option value="organoid_brightfield">Brightfield Whole Organoid</option>
                          </select>
                          <input
                            value={pixelSizeUm}
                            onChange={(e) => setPixelSizeUm(e.target.value)}
                            placeholder="Pixel size um/px (optional)"
                            className="rounded-md bg-[#031d24] border border-teal-700/50 px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
                          />
                        </div>

                        {uploadTimer && uploadTimer.stage !== "done" && (
                          <div className="rounded-md border border-orange-500/40 bg-[#031d24]/90 p-3.5 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                                <Loader2 className="h-4 w-4 animate-spin text-orange-400 shrink-0" />
                                <span>
                                  {uploadTimer.stage === "uploading"
                                    ? `${uploadTimer.modality} (${uploadTimer.completedFiles}/${uploadTimer.totalFiles}): ${uploadTimer.currentFileName}`
                                    : "Generating Cross-Modal Observations & QC..."}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 text-[11px] font-mono">
                                <span className="inline-flex items-center gap-1 rounded bg-[#0c3d49] border border-teal-700/60 px-2 py-0.5 text-[#fbf7ee]">
                                  <Clock className="h-3 w-3 text-orange-400" />
                                  Elapsed: {formatDuration(uploadTimer.elapsedSec)}
                                </span>
                                <span className="inline-flex items-center gap-1 rounded bg-orange-950/60 border border-orange-600/50 px-2 py-0.5 text-orange-300">
                                  Est. Remaining:{" "}
                                  {uploadTimer.elapsedSec >= uploadTimer.estTotalSec
                                    ? "~1-2s"
                                    : formatDuration(
                                        Math.max(1, uploadTimer.estTotalSec - uploadTimer.elapsedSec)
                                      )}
                                </span>
                              </div>
                            </div>
                            <div className="h-2 w-full rounded bg-[#062932] overflow-hidden border border-teal-800/40">
                              <div
                                className="h-full bg-gradient-to-r from-orange-500 to-teal-400 transition-all duration-300"
                                style={{
                                  width: `${Math.min(
                                    96,
                                    Math.max(
                                      8,
                                      uploadTimer.stage === "observations"
                                        ? 92
                                        : (uploadTimer.elapsedSec / Math.max(1, uploadTimer.estTotalSec)) * 100
                                    )
                                  )}%`,
                                }}
                              />
                            </div>
                            <div className="flex items-center justify-between text-[11px] text-[#d8cbbb]">
                              <span>{uploadTimer.modeLabel}</span>
                              <span>
                                Est. Total: ~{formatDuration(uploadTimer.estTotalSec)} (upload + observations)
                              </span>
                            </div>
                          </div>
                        )}

                        {uploadTimer && uploadTimer.stage === "done" && (
                          <div className="rounded-md border border-emerald-600/50 bg-emerald-950/30 p-3.5 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                                <span>
                                  Upload &amp; Observations Ready in{" "}
                                  {(uploadTimer.finishedDurationSec ?? uploadTimer.elapsedSec).toFixed(1)}s
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => setUploadTimer(null)}
                                className="text-[#d8cbbb] hover:text-white p-0.5 cursor-pointer"
                                title="Dismiss timer summary"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            <p className="text-[11px] text-[#ede3ce]">
                              Processed {uploadTimer.totalFiles} {uploadTimer.modality} file(s) and updated QC, NeuroMismatch, and Timeline observations.
                            </p>
                            <div className="flex flex-wrap gap-2 pt-0.5">
                              <button
                                type="button"
                                onClick={() => setTab("overview")}
                                className="rounded-md bg-orange-600 hover:bg-orange-500 px-3 py-1 text-[11px] font-semibold text-white transition-colors cursor-pointer"
                              >
                                View Observations (Overview)
                              </button>
                              <button
                                type="button"
                                onClick={() => setTab("inspector")}
                                className="rounded-md border border-teal-700/50 bg-[#0c3d49] hover:bg-[#174450] px-3 py-1 text-[11px] font-medium text-white transition-colors cursor-pointer"
                              >
                                Inspect Results
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="grid grid-cols-2 gap-3">
                          <label className="flex flex-col items-center justify-center rounded-md border border-dashed border-orange-500/40 bg-orange-500/5 p-4 text-center cursor-pointer hover:bg-teal-500/10 transition-colors">
                            {uploadImgMutation.isPending ? (
                              <Loader2 className="h-5 w-5 text-orange-400 mb-1 animate-spin" />
                            ) : (
                              <Microscope className="h-5 w-5 text-orange-400 mb-1" />
                            )}
                            <span className="text-xs font-medium text-orange-400">
                              {uploadImgMutation.isPending
                                ? "Running Segmentation..."
                                : "Upload Microscopy (.tif/.png, multi-file)"}
                            </span>
                            <input
                              type="file"
                              multiple
                              accept=".tif,.tiff,.png,.jpg,.jpeg"
                              className="hidden"
                              onChange={(e) => {
                                const list = e.target.files ? Array.from(e.target.files) : [];
                                const sid = uploadSampleId ?? samples[0]?.id;
                                if (list.length > 0 && sid)
                                  uploadImgMutation.mutate({ sampleId: sid, files: list });
                              }}
                            />
                          </label>

                          <label className="flex flex-col items-center justify-center rounded-md border border-dashed border-orange-500/40 bg-orange-500/5 p-4 text-center cursor-pointer hover:bg-rose-500/10 transition-colors">
                            {uploadMeaMutation.isPending ? (
                              <Loader2 className="h-5 w-5 text-orange-400 mb-1 animate-spin" />
                            ) : (
                              <Activity className="h-5 w-5 text-orange-400 mb-1" />
                            )}
                            <span className="text-xs font-medium text-[#fbf7ee]">
                              {uploadMeaMutation.isPending
                                ? "Analyzing MEA..."
                                : "Upload MEA (.csv/.h5, multi-file)"}
                            </span>
                            <input
                              type="file"
                              multiple
                              accept=".csv,.h5,.hdf5"
                              className="hidden"
                              onChange={(e) => {
                                const list = e.target.files ? Array.from(e.target.files) : [];
                                const sid = uploadSampleId ?? samples[0]?.id;
                                if (list.length > 0 && sid)
                                  uploadMeaMutation.mutate({ sampleId: sid, files: list });
                              }}
                            />
                          </label>
                        </div>
                      </div>
                    </div>

                    {/* Sample Readiness Matrix */}
                    <div className="rounded-lg border border-teal-800/30 bg-[#062932]/75 backdrop-blur-md overflow-hidden">
                      <div className="px-4 py-3 border-b border-teal-800/30 text-sm font-semibold text-white">
                        Registered Samples & Multimodal Readiness ({samples.length})
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left">
                          <thead className="bg-[#031d24]/80 text-[#d8cbbb]">
                            <tr>
                              <th className="px-4 py-2.5">Sample ID</th>
                              <th className="px-4 py-2.5">Treatment</th>
                              <th className="px-4 py-2.5">Timepoint</th>
                              <th className="px-4 py-2.5">Bio Rep</th>
                              <th className="px-4 py-2.5">Microscopy</th>
                              <th className="px-4 py-2.5">MEA</th>
                              <th className="px-4 py-2.5">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-800/70">
                            {samples.map((s) => {
                              const sRuns = runs.filter((r) => r.sample_id === s.id);
                              const microDone = sRuns.some((r) => r.modality === "microscopy");
                              const meaDone = sRuns.some((r) => r.modality === "mea");
                              return (
                                <tr key={s.id} className="hover:bg-[#0c3d49]/30 transition-colors">
                                  <td className="px-4 py-2 font-mono text-white">{s.sample_code}</td>
                                  <td className="px-4 py-2">
                                    {s.treatment} ({s.concentration} {s.concentration_unit})
                                  </td>
                                  <td className="px-4 py-2 font-mono">{s.timepoint}</td>
                                  <td className="px-4 py-2 font-mono">#{s.biological_replicate}</td>
                                  <td className="px-4 py-2">
                                    <span
                                      className={`px-2 py-0.5 rounded text-[10px] font-mono ${
                                        microDone
                                          ? "bg-rose-500/15 text-[#fbf7ee]"
                                          : "bg-[#0c3d49] text-[#d8cbbb]"
                                      }`}
                                    >
                                      {microDone ? "READY" : "PENDING"}
                                    </span>
                                  </td>
                                  <td className="px-4 py-2">
                                    <span
                                      className={`px-2 py-0.5 rounded text-[10px] font-mono ${
                                        meaDone
                                          ? "bg-rose-500/15 text-[#fbf7ee]"
                                          : "bg-[#0c3d49] text-[#d8cbbb]"
                                      }`}
                                    >
                                      {meaDone ? "READY" : "PENDING"}
                                    </span>
                                  </td>
                                  <td className="px-4 py-2">
                                    <button
                                      onClick={() => setUploadSampleId(s.id)}
                                      className="rounded border border-teal-700/50 bg-[#0c3d49] hover:bg-[#174450] px-2 py-1 text-[11px] text-orange-400 cursor-pointer"
                                    >
                                      Select
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 3: MICROSCOPY & MEA INSPECTOR */}
                {tab === "inspector" && (
                  <div className="space-y-4 animate-panel">
                    <div className="rounded-lg border border-teal-800/40 bg-[#062932]/85 backdrop-blur-md p-3.5 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                          <ArrowUpDown className="h-3.5 w-3.5 text-orange-400" />
                          Sort Uploaded Results:
                        </span>
                        <select
                          aria-label="Sort uploaded analysis runs"
                          value={inspectorSort}
                          onChange={(e) => setInspectorSort(e.target.value as InspectorSort)}
                          className="rounded-md bg-[#031d24] border border-teal-700/60 px-3 py-1.5 text-xs text-white focus:outline-none focus:border-orange-500 cursor-pointer"
                        >
                          <option value="newest">Latest Uploaded First</option>
                          <option value="oldest">First Uploaded First</option>
                          <option value="max_elements">Maximum Elements / Cells in Image</option>
                          <option value="min_elements">Minimum Elements / Cells in Image</option>
                          <option value="not_approved_first">Not Approved / Flagged First</option>
                          <option value="approved_first">Approved Results First</option>
                          <option value="highest_firing">Highest MEA Firing Rate (Hz)</option>
                          <option value="microscopy_first">Microscopy Images First</option>
                          <option value="mea_first">MEA Recordings First</option>
                        </select>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {(["all", "microscopy", "mea"] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setInspectorModality(m)}
                            className={`rounded-md px-2.5 py-1 text-xs font-medium border transition-colors cursor-pointer ${
                              inspectorModality === m
                                ? "bg-orange-600 border-orange-500 text-white"
                                : "bg-[#031d24] border-teal-800/50 text-[#ede3ce] hover:border-teal-600"
                            }`}
                          >
                            {m === "all" ? "All" : m === "microscopy" ? "Microscopy" : "MEA"}
                          </button>
                        ))}
                        <span className="text-[11px] font-mono text-[#d8cbbb] ml-1">
                          Showing {sortedRuns.length}/{runs.length}
                        </span>
                      </div>
                    </div>

                    {sortedRuns.length === 0 && (
                      <div className="rounded-lg border border-teal-800/30 bg-[#062932]/75 p-6 text-center text-xs text-[#d8cbbb]">
                        No analysis runs match the selected filter.
                      </div>
                    )}

                    {sortedRuns.map((run: AnalysisRun) => (
                      <div
                        key={run.id}
                        className="rounded-lg border border-teal-800/30 bg-[#062932]/75 backdrop-blur-md p-4 space-y-3 transition-colors hover:border-teal-700/50"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="text-xs font-bold uppercase px-2 py-0.5 rounded bg-[#0c3d49] text-orange-400 mr-2">
                              {run.modality}
                            </span>
                            <span className="text-sm font-medium text-white">{run.file_name}</span>
                            <span className="text-[11px] font-mono text-[#fbf7ee]/60 ml-3">
                              SHA256: {run.sha256.slice(0, 12)} | {run.model_version}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-[11px] px-2 py-0.5 rounded font-semibold ${
                                run.review_status === "approved"
                                  ? "bg-emerald-950/60 text-emerald-200 border border-emerald-700/60"
                                  : "bg-red-950/60 text-red-200 border border-red-700/60"
                              }`}
                            >
                              {run.review_status.toUpperCase()}
                            </span>
                            <button
                              onClick={() =>
                                reviewMutation.mutate({
                                  runId: run.id,
                                  status: run.review_status === "flagged" ? "approved" : "flagged",
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-md bg-[#0c3d49] hover:bg-[#174450] border border-teal-700/50 px-2.5 py-1 text-xs text-white transition-colors cursor-pointer"
                            >
                              <Flag className="h-3 w-3" />
                              {run.review_status === "flagged" ? "Approve" : "Flag Quality"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setRunToDelete(run)}
                              className="inline-flex items-center gap-1 rounded-md bg-red-950/40 hover:bg-red-900/60 border border-red-800/60 px-2.5 py-1 text-xs text-red-200 transition-colors cursor-pointer"
                              title="Delete this individual analysis test run"
                            >
                              <Trash2 className="h-3 w-3 text-red-400" />
                              Delete Run
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2 text-xs text-[#ede3ce]">
                          {Object.entries(run.metrics_json).map(([k, v]) => (
                            <div
                              key={k}
                              className="rounded bg-[#031d24] px-2.5 py-1 border border-teal-800/30"
                            >
                              <span className="text-[#d8cbbb]">{k}:</span>{" "}
                              <span className="font-mono text-white">{v ?? "N/A"}</span>
                            </div>
                          ))}
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          {Object.entries(run.artifacts_json).map(([label, url]) => (
                            <div
                              key={label}
                              className="rounded-md border border-teal-800/30 bg-black/40 p-2"
                            >
                              <div className="text-[10px] uppercase text-[#d8cbbb] mb-1">
                                {label}
                              </div>
                              <img
                                src={apiUrl(url)}
                                alt={label}
                                className="w-full rounded object-contain max-h-56"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* TAB 4: MODEL VALIDATION CENTRE (STRICTLY SCOPED TO ACTIVE EXPERIMENT) */}
                {tab === "validation" && (
                  <div className="space-y-4 animate-panel">
                    <div className="rounded-lg border border-teal-800/30 bg-[#062932]/75 backdrop-blur-md p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-semibold text-white">
                              Model Validation Report: {activeExp.name}
                            </h3>
                            <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded bg-[#0c3d49] text-orange-400 border border-teal-700/50">
                              Study {activeExp.study_code} Only
                            </span>
                          </div>
                          <p className="text-xs text-[#d8cbbb] mt-1">
                            Evaluates segmentation quality, focus sharpness, and MEA channel integrity strictly for data uploaded to &quot;{activeExp.name}&quot;.
                          </p>
                        </div>
                        {validationQuery.data && validationQuery.data.total_runs > 0 && (
                          <div className="flex flex-wrap gap-2 text-xs font-mono">
                            <span className="px-2.5 py-1 rounded bg-emerald-950/60 text-emerald-200 border border-emerald-700/60">
                              Passed: {validationQuery.data.passed_runs}/{validationQuery.data.total_runs}
                            </span>
                            {validationQuery.data.summary.mean_solidity !== null && (
                              <span className="px-2.5 py-1 rounded bg-teal-500/10 text-orange-400 border border-teal-500/30">
                                Mean Solidity: {validationQuery.data.summary.mean_solidity}
                              </span>
                            )}
                            {validationQuery.data.summary.mean_blur_laplacian_var !== null && (
                              <span className="px-2.5 py-1 rounded bg-[#031d24] text-[#fbf7ee] border border-teal-700/50">
                                Mean Sharpness: {validationQuery.data.summary.mean_blur_laplacian_var}
                              </span>
                            )}
                            {validationQuery.data.summary.mean_mea_channel_pass_pct !== null && (
                              <span className="px-2.5 py-1 rounded bg-[#031d24] text-teal-300 border border-teal-700/50">
                                MEA Channel Pass: {validationQuery.data.summary.mean_mea_channel_pass_pct}%
                              </span>
                            )}
                            {validationQuery.data.summary.mean_dice !== null && (
                              <span className="px-2.5 py-1 rounded bg-orange-950/60 text-orange-300 border border-orange-600/50">
                                Mean Dice: {validationQuery.data.summary.mean_dice}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      {validationQuery.isLoading && (
                        <div className="flex items-center gap-2 text-xs text-[#d8cbbb]">
                          <Loader2 className="h-4 w-4 animate-spin text-orange-400" /> Computing validation report for &quot;{activeExp.name}&quot;...
                        </div>
                      )}

                      {validationQuery.isError && (
                        <div className="flex items-center justify-between gap-3 rounded-md border border-red-800/60 bg-red-950/40 p-3 text-xs text-red-200">
                          <div className="flex items-center gap-2">
                            <AlertTriangle className="h-4 w-4 text-red-400 shrink-0" />
                            <span>
                              Could not load validation report:{" "}
                              {validationQuery.error instanceof Error
                                ? validationQuery.error.message
                                : "Server error"}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => validationQuery.refetch()}
                            className="rounded-md bg-red-700 hover:bg-red-600 px-3 py-1 text-xs font-medium text-white cursor-pointer shrink-0"
                          >
                            Retry
                          </button>
                        </div>
                      )}

                      {validationQuery.data && validationQuery.data.total_runs === 0 && (
                        <div className="rounded-md border border-teal-800/40 bg-[#031d24]/70 p-6 text-center space-y-3">
                          <ShieldAlert className="h-8 w-8 text-orange-400 mx-auto" />
                          <div className="text-sm font-semibold text-white">
                            No Data Uploaded in &quot;{activeExp.name}&quot; Yet
                          </div>
                          <p className="text-xs text-[#d8cbbb] max-w-md mx-auto">
                            Model validation reports are generated exclusively from the microscopy images and MEA recordings uploaded to this study.
                          </p>
                          <button
                            type="button"
                            onClick={() => setTab("samples")}
                            className="inline-flex items-center gap-1.5 rounded-md bg-orange-600 hover:bg-orange-500 px-4 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
                          >
                            <Upload className="h-3.5 w-3.5" />
                            Go to Samples &amp; Upload
                          </button>
                        </div>
                      )}

                      {validationQuery.data && validationQuery.data.microscopy_runs.length > 0 && (
                        <div className="space-y-2">
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-orange-400">
                            Microscopy Segmentation Validation ({validationQuery.data.microscopy_runs.length})
                          </h4>
                          <div className="overflow-x-auto">
                            <table className="w-full text-xs text-left">
                              <thead className="bg-[#031d24]/80 text-[#d8cbbb]">
                                <tr>
                                  <th className="px-3 py-2">Sample</th>
                                  <th className="px-3 py-2">Condition</th>
                                  <th className="px-3 py-2">File</th>
                                  <th className="px-3 py-2">Model</th>
                                  <th className="px-3 py-2">Objects</th>
                                  <th className="px-3 py-2">Solidity</th>
                                  <th className="px-3 py-2">Circularity</th>
                                  <th className="px-3 py-2">Focus Blur</th>
                                  <th className="px-3 py-2">FOV %</th>
                                  <th className="px-3 py-2">Status</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-zinc-800/70 font-mono">
                                {validationQuery.data.microscopy_runs.map((mr) => (
                                  <tr key={mr.run_id}>
                                    <td className="px-3 py-2 text-white">{mr.sample_code}</td>
                                    <td className="px-3 py-2">{mr.treatment} ({mr.timepoint})</td>
                                    <td className="px-3 py-2 truncate max-w-[160px]" title={mr.file_name}>{mr.file_name}</td>
                                    <td className="px-3 py-2 text-[11px]">{mr.model_version}</td>
                                    <td className="px-3 py-2 text-orange-400">{mr.object_count ?? "N/A"}</td>
                                    <td className="px-3 py-2">{mr.mean_solidity ?? "N/A"}</td>
                                    <td className="px-3 py-2">{mr.mean_circularity ?? "N/A"}</td>
                                    <td className="px-3 py-2">{mr.blur_laplacian_var ?? "N/A"}</td>
                                    <td className="px-3 py-2">{mr.fov_coverage_pct !== null ? `${mr.fov_coverage_pct}%` : "N/A"}</td>
                                    <td className="px-3 py-2">
                                      <span
                                        className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                                          mr.validation_status === "PASS"
                                            ? "bg-emerald-950/60 text-emerald-200 border border-emerald-700/60"
                                            : "bg-red-950/60 text-red-200 border border-red-700/60"
                                        }`}
                                      >
                                        {mr.validation_status}
                                      </span>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      {validationQuery.data && validationQuery.data.mea_runs.length > 0 && (
                        <div className="space-y-2 pt-2">
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-teal-300">
                            MEA Electrophysiology Validation ({validationQuery.data.mea_runs.length})
                          </h4>
                          <div className="overflow-x-auto">
                            <table className="w-full text-xs text-left">
                              <thead className="bg-[#031d24]/80 text-[#d8cbbb]">
                                <tr>
                                  <th className="px-3 py-2">Sample</th>
                                  <th className="px-3 py-2">Condition</th>
                                  <th className="px-3 py-2">File</th>
                                  <th className="px-3 py-2">Valid Channels</th>
                                  <th className="px-3 py-2">Pass %</th>
                                  <th className="px-3 py-2">Spikes</th>
                                  <th className="px-3 py-2">Rate (Hz)</th>
                                  <th className="px-3 py-2">Synchrony</th>
                                  <th className="px-3 py-2">Status</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-zinc-800/70 font-mono">
                                {validationQuery.data.mea_runs.map((er) => (
                                  <tr key={er.run_id}>
                                    <td className="px-3 py-2 text-white">{er.sample_code}</td>
                                    <td className="px-3 py-2">{er.treatment} ({er.timepoint})</td>
                                    <td className="px-3 py-2 truncate max-w-[160px]" title={er.file_name}>{er.file_name}</td>
                                    <td className="px-3 py-2">{er.valid_channels}/{er.total_channels}</td>
                                    <td className="px-3 py-2 text-teal-300">{er.channel_pass_pct !== null ? `${er.channel_pass_pct}%` : "N/A"}</td>
                                    <td className="px-3 py-2 text-orange-400">{er.total_spikes ?? "N/A"}</td>
                                    <td className="px-3 py-2">{er.mean_firing_rate_hz ?? "N/A"}</td>
                                    <td className="px-3 py-2">{er.synchrony_index ?? "N/A"}</td>
                                    <td className="px-3 py-2">
                                      <span
                                        className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                                          er.validation_status === "PASS"
                                            ? "bg-emerald-950/60 text-emerald-200 border border-emerald-700/60"
                                            : "bg-red-950/60 text-red-200 border border-red-700/60"
                                        }`}
                                      >
                                        {er.validation_status}
                                      </span>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 5: RESEARCH ASSISTANT */}
                {tab === "assistant" && (
                  <div className="rounded-lg border border-teal-800/30 bg-[#062932]/75 backdrop-blur-md p-5 space-y-4 animate-panel">
                    <div className="flex items-center gap-2 text-sm font-semibold text-white">
                      <Bot className="h-4 w-4 text-orange-400" />
                      Evidence-Grounded Research Assistant (Tool-Calling)
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {[
                        "Compare the treated groups with Control across structural and MEA metrics.",
                        "What data-quality issues or limitations should I review?",
                        "Summarize the longitudinal timecourse changes.",
                      ].map((preset) => (
                        <button
                          key={preset}
                          onClick={() => askMutation.mutate(preset)}
                          disabled={askMutation.isPending}
                          className="rounded-md bg-[#0c3d49] hover:bg-[#174450] border border-teal-700/50 px-3 py-1.5 text-xs text-[#ede3ce] transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>

                    <div className="space-y-3 max-h-96 overflow-y-auto">
                      {aiHistory.map((item, idx) => (
                        <div
                          key={idx}
                          className="rounded-md border border-teal-800/30 bg-[#031d24]/70 p-4 space-y-2.5 animate-panel"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="text-xs font-semibold text-orange-400">Q: {item.q}</div>
                            {settings.voiceSupport && (
                              <button
                                onClick={() => speakText(item.a)}
                                className="inline-flex items-center gap-1 rounded border border-teal-700/50 bg-[#0c3d49] px-2 py-0.5 text-[10px] text-orange-400 cursor-pointer"
                              >
                                <Volume2 className="h-3 w-3" /> Read Aloud
                              </button>
                            )}
                          </div>
                          <FormattedAssistantText text={item.a} />
                          <div className="text-[10px] font-mono text-[#fbf7ee]/60 pt-1 border-t border-teal-800/30">
                            Model: {item.model} | Tools called:{" "}
                            {item.tools.join(", ") || "none"}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex gap-2">
                      <input
                        value={question}
                        onChange={(e) => setQuestion(e.target.value)}
                        onKeyDown={(e) =>
                          e.key === "Enter" && question && askMutation.mutate(question)
                        }
                        placeholder="Ask about measured observations, statistics, or QC limitations..."
                        className="flex-1 rounded-md bg-[#031d24] border border-teal-700/50 px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
                      />
                      <button
                        onClick={() => question && askMutation.mutate(question)}
                        disabled={!question || askMutation.isPending}
                        className="inline-flex items-center gap-1.5 rounded-md bg-orange-600 hover:bg-orange-500 text-white font-semibold px-4 py-2 text-xs font-medium text-white disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        {askMutation.isPending ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        {askMutation.isPending
                          ? `Observing (${formatDuration(aiElapsedSec)} / ~10s)...`
                          : "Ask"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center animate-panel">
              <FlaskConical className="h-12 w-12 text-orange-400 mb-3" />
              <h2 className="text-lg font-semibold text-white">No Experiment Selected</h2>
              <p className="text-xs text-[#d8cbbb] max-w-md mt-1 mb-4">
                Click <b>Seed Demo</b> in the sidebar to load the curated multimodal benchmark from
                PostgreSQL, or create a new study.
              </p>
            </div>
          )}
        </main>

        {/* Footer */}
        <footer className="border-t border-teal-800/40 bg-[#062932] px-6 py-3 flex flex-wrap items-center justify-between gap-4 text-[11px] text-[#fbf7ee]/60">
          <span>OrganoidScope Research Software | For Experimental Analysis Only</span>
          <div className="flex items-center gap-4">
            <button
              onClick={() => setViewMode("privacy")}
              className="hover:text-[#ede3ce] transition-colors cursor-pointer"
            >
              Privacy Policy
            </button>
            <button
              onClick={() => setViewMode("terms")}
              className="hover:text-[#ede3ce] transition-colors cursor-pointer"
            >
              Terms and Conditions
            </button>
          </div>
        </footer>
      </div>

      {/* Delete Experiment Confirmation Modal */}
      {expToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-lg border border-red-800/80 bg-[#06242c] p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="rounded-md bg-red-950/80 border border-red-800/60 p-2 text-red-400">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-white">Delete Experiment Test?</h3>
                <p className="text-xs text-[#d8cbbb]">This action cannot be undone</p>
              </div>
            </div>
            <p className="text-xs text-[#ede3ce] leading-relaxed">
              Are you sure you want to permanently delete <span className="font-semibold text-white">&quot;{expToDelete.name}&quot;</span> ({expToDelete.study_code})?
              All associated samples, microscopy runs, MEA recordings, and benchmark data will be permanently removed.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setExpToDelete(null)}
                disabled={deleteExpMutation.isPending}
                className="rounded-md border border-teal-700/50 bg-[#0c3d49] hover:bg-[#174450] px-3.5 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => deleteExpMutation.mutate(expToDelete.id)}
                disabled={deleteExpMutation.isPending}
                className="inline-flex items-center gap-1.5 rounded-md bg-red-600 hover:bg-red-500 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer disabled:opacity-50"
              >
                {deleteExpMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                {deleteExpMutation.isPending ? "Deleting..." : "Permanently Delete"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Test Run Confirmation Modal */}
      {runToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-lg border border-red-800/80 bg-[#06242c] p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="rounded-md bg-red-950/80 border border-red-800/60 p-2 text-red-400">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-white">Delete Analysis Test Run?</h3>
                <p className="text-xs text-[#d8cbbb]">Run #{runToDelete.id} ({runToDelete.modality.toUpperCase()})</p>
              </div>
            </div>
            <p className="text-xs text-[#ede3ce] leading-relaxed">
              Are you sure you want to delete test run <span className="font-semibold text-white">&quot;{runToDelete.file_name}&quot;</span>?
              Its calculated metrics, segmentation masks, and generated visualizations will be removed from this study.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setRunToDelete(null)}
                disabled={deleteRunMutation.isPending}
                className="rounded-md border border-teal-700/50 bg-[#0c3d49] hover:bg-[#174450] px-3.5 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => deleteRunMutation.mutate(runToDelete.id)}
                disabled={deleteRunMutation.isPending}
                className="inline-flex items-center gap-1.5 rounded-md bg-red-600 hover:bg-red-500 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer disabled:opacity-50"
              >
                {deleteRunMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                {deleteRunMutation.isPending ? "Deleting..." : "Delete Test Run"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating Action Notice Toast */}
      {actionNotice && (
        <div
          className={`fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-md border px-4 py-3 text-xs font-medium text-white shadow-xl ${
            actionNotice.startsWith("Failed")
              ? "border-red-700/70 bg-[#2a090d]"
              : "border-teal-600/60 bg-[#042028]"
          }`}
        >
          {actionNotice.startsWith("Failed") ? (
            <AlertTriangle className="h-4 w-4 text-red-400 shrink-0" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          )}
          <span>{actionNotice}</span>
        </div>
      )}

      {/* Modals & Drawers */}
      <AccessibilityPanel />
      <GuideChatbot
        isOpen={guideOpen}
        onClose={() => setGuideOpen(false)}
        activeExpId={activeExpId}
        onNavigateTab={(t) => {
          setViewMode("workspace");
          setTab(t);
        }}
      />
    </div>
  );
}
