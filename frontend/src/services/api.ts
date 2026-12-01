export interface Experiment {
  id: number;
  name: string;
  study_code: string;
  description: string;
  cell_line: string;
  is_synthetic: boolean;
  created_at: string;
}

export interface OrganoidSample {
  id: number;
  experiment_id: number;
  sample_code: string;
  treatment: string;
  concentration: number;
  concentration_unit: string;
  exposure_duration_h: number;
  timepoint: string;
  biological_replicate: number;
  batch_id?: string;
}

export interface OrchestratedReport {
  experiment_id: number;
  orchestrator: string;
  neuromismatch: {
    disagreement_count: number;
    status: string;
    alerts: {
      group: string;
      type: string;
      severity: string;
      structural_pct_change: number;
      functional_pct_change: number;
      responsible_metrics: string[];
      explanation: string;
    }[];
  };
  neurotimeline: {
    timeline_insights: {
      group: string;
      structural_trend: string;
      functional_trend: string;
      early_electrical_shift: boolean;
      summary: string;
    }[];
  };
  next_best_experiment: {
    recommendation_count: number;
    recommendations: {
      priority: string;
      category: string;
      action: string;
      reason: string;
    }[];
  };
}

export interface ValidationBenchmark {
  dataset: string;
  model_version: string;
  mean_dice: number;
  mean_iou: number;
  samples: {
    sample_id: string;
    clone: string;
    timepoint: string;
    dice_score: number;
    iou_score: number;
    precision: number;
    recall: number;
    area_error_pct: number;
  }[];
  limitations: string[];
}

export interface ExperimentValidation {
  experiment_id: number;
  experiment_name: string;
  study_code: string;
  total_runs: number;
  passed_runs: number;
  summary: {
    mean_solidity: number | null;
    mean_blur_laplacian_var: number | null;
    mean_dice: number | null;
    mean_iou: number | null;
    mean_mea_channel_pass_pct: number | null;
  };
  microscopy_runs: {
    run_id: number;
    sample_code: string;
    treatment: string;
    timepoint: string;
    file_name: string;
    model_version: string;
    object_count: number | null;
    mean_solidity: number | null;
    mean_circularity: number | null;
    blur_laplacian_var: number | null;
    fov_coverage_pct: number | null;
    dice_score: number | null;
    iou_score: number | null;
    review_status: string;
    warnings: string[];
    validation_status: "PASS" | "REVIEW";
  }[];
  mea_runs: {
    run_id: number;
    sample_code: string;
    treatment: string;
    timepoint: string;
    file_name: string;
    model_version: string;
    total_spikes: number | null;
    mean_firing_rate_hz: number | null;
    synchrony_index: number | null;
    valid_channels: number;
    total_channels: number;
    channel_pass_pct: number | null;
    noisy_channels: number;
    dead_channels: number;
    review_status: string;
    warnings: string[];
    validation_status: "PASS" | "REVIEW";
  }[];
}

export interface AnalysisRun {
  id: number;
  sample_id: number;
  modality: "microscopy" | "mea";
  file_name: string;
  sha256: string;
  model_version: string;
  metrics_json: Record<string, number | null>;
  artifacts_json: Record<string, string>;
  warnings_json: string[];
  metadata_json: Record<string, unknown>;
  review_status: "approved" | "flagged" | "pending";
  processing_time_s: number;
}

export interface QCIssue {
  severity: "error" | "warning";
  code: string;
  message: string;
  sample_code?: string;
}

export interface QCReport {
  experiment_id: number;
  suitability_status: "suitable" | "suitable_with_warnings" | "limited";
  summary: string;
  issue_count: number;
  issues: QCIssue[];
  group_replicate_counts: Record<string, number>;
}

export interface MetricSummary {
  n: number;
  mean: number | null;
  std: number | null;
  sem: number | null;
  values: number[];
}

export interface GroupComparison {
  treatment: string;
  concentration: number;
  concentration_unit: string;
  n_biological_replicates: number;
  structural: {
    object_count: MetricSummary;
    mean_area_px: MetricSummary;
  };
  functional: {
    mean_firing_rate_hz: MetricSummary;
    synchrony_index: MetricSummary;
  };
  vs_control: {
    statistical_method?: string;
    object_count_p_value?: number | null;
    mean_area_px_p_value?: number | null;
    mean_firing_rate_hz_p_value?: number | null;
    object_count_pct_change?: number | null;
    mean_firing_rate_pct_change?: number | null;
  };
}

export interface TimecourseResponse {
  series: {
    group: string;
    points: {
      timepoint: string;
      object_count: MetricSummary;
      mean_area_px: MetricSummary;
      mean_firing_rate_hz: MetricSummary;
    }[];
  }[];
}

export const API_BASE = (
  (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL || ""
).replace(/\/$/, "");

export function apiUrl(path: string): string {
  if (!path) return path;
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  return `${API_BASE}${path.startsWith("/") ? path : `/${path}`}`;
}

async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(apiUrl(url), init);
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(txt || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  listExperiments: () => jsonFetch<Experiment[]>("/api/experiments"),
  createExperiment: (body: Partial<Experiment>) =>
    jsonFetch<Experiment>("/api/experiments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  getExperimentDetail: (id: number) =>
    jsonFetch<{ experiment: Experiment; samples: OrganoidSample[]; runs: AnalysisRun[] }>(
      `/api/experiments/${id}`
    ),
  createSample: (expId: number, body: Partial<OrganoidSample>) =>
    jsonFetch<OrganoidSample>(`/api/experiments/${expId}/samples`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  uploadMicroscopy: (sampleId: number, file: File, mode: string, pixelSizeUm?: string) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("mode", mode);
    if (pixelSizeUm) fd.append("pixel_size_um", pixelSizeUm);
    return jsonFetch<AnalysisRun>(`/api/samples/${sampleId}/analyze/microscopy`, {
      method: "POST",
      body: fd,
    });
  },
  uploadMea: (sampleId: number, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return jsonFetch<AnalysisRun>(`/api/samples/${sampleId}/analyze/mea`, {
      method: "POST",
      body: fd,
    });
  },
  reviewRun: (runId: number, review_status: "approved" | "flagged" | "pending") =>
    jsonFetch<AnalysisRun>(`/api/runs/${runId}/review`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ review_status }),
    }),
  getQuality: (expId: number) => jsonFetch<QCReport>(`/api/experiments/${expId}/quality`),
  getOrchestrated: (expId: number) =>
    jsonFetch<OrchestratedReport>(`/api/experiments/${expId}/orchestrate`),
  getValidationBenchmark: () => jsonFetch<ValidationBenchmark>("/api/validation/benchmark"),
  getExperimentValidation: (expId: number) =>
    jsonFetch<ExperimentValidation>(`/api/experiments/${expId}/validation`),
  getCompare: (expId: number) => jsonFetch<{ groups: GroupComparison[] }>(`/api/experiments/${expId}/compare`),
  getTimecourse: (expId: number) => jsonFetch<TimecourseResponse>(`/api/experiments/${expId}/timecourse`),
  askAssistant: (expId: number, question: string) =>
    jsonFetch<{ experiment_id: number; model: string; tool_calls_used: string[]; answer: string }>(
      `/api/experiments/${expId}/ask`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
      }
    ),
  seedDemo: () => jsonFetch<{ experiment_id: number; status: string }>("/api/demo/seed?fast_mode=true", { method: "POST" }),
  deleteExperiment: (id: number) =>
    jsonFetch<{ status: string; deleted: boolean; experiment_id: number; name: string }>(
      `/api/experiments/${id}`,
      { method: "DELETE" }
    ),
  deleteRun: (runId: number) =>
    jsonFetch<{ status: string; deleted: boolean; run_id: number }>(
      `/api/runs/${runId}`,
      { method: "DELETE" }
    ),
};
