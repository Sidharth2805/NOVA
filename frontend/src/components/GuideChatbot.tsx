import { useState } from "react";
import { BookOpen, FileDown, HelpCircle, Send, X } from "lucide-react";
import { apiUrl } from "../services/api";

interface GuideChatbotProps {
  isOpen: boolean;
  onClose: () => void;
  activeExpId: number | null;
  onNavigateTab: (tab: "overview" | "samples" | "inspector" | "assistant") => void;
}

interface GuideMessage {
  role: "user" | "guide";
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}

function answerGuideQuestion(q: string): { text: string; actionTab?: "overview" | "samples" | "inspector" | "assistant" } {
  const lower = q.toLowerCase();

  if (lower.includes("format") || lower.includes("tiff") || lower.includes("csv") || lower.includes("h5") || lower.includes("upload")) {
    return {
      text:
        "Supported Upload Formats:\n" +
        "1. Microscopy Images: .tif, .tiff, .ome.tif (recommended for 16-bit and embedded um/px calibration), plus .png or .jpg (enter pixel size um/px manually if uncalibrated).\n" +
        "   - Use 'Cellpose (Cells/Nuclei)' for stained cellular images.\n" +
        "   - Use 'Brightfield Whole Organoid' for transmitted-light whole-organoid boundary tracking.\n" +
        "2. MEA Electrophysiology: .csv (columns: time_s, ch0_uV, ch1_uV, ... at >= 5000 Hz) or MultiChannel Systems .h5 files.",
      actionTab: "samples",
    };
  }

  if (lower.includes("report") || lower.includes("normal") || lower.includes("extended") || lower.includes("exceeded") || lower.includes("pdf")) {
    return {
      text:
        "Where to get Reports & Differences:\n" +
        "Use the top-right export buttons in the header:\n" +
        "1. Normal Report (PDF): Contains study metadata, Quality-Control warnings table, Group Comparison & Welch's t-test statistics, Microscopy/MEA visual panels, and SHA-256 checksums.\n" +
        "2. Extended AI Report (PDF): Includes everything in the Normal Report PLUS an evidence-grounded Gemini executive summary (Measured Observation, Statistical Result, Possible Interpretation, Limitation).",
      actionTab: "overview",
    };
  }

  if (lower.includes("step") || lower.includes("start") || lower.includes("how") || lower.includes("workflow")) {
    return {
      text:
        "Step-by-Step Workflow:\n" +
        "Step 1: Click 'New Study' in the left sidebar (or 'Seed Demo' to load the benchmark).\n" +
        "Step 2: Open 'Samples & Upload' to register Control and Drug-Treated biological replicates.\n" +
        "Step 3: Upload matching Microscopy (.tif/.png) and MEA (.csv/.h5) files for each sample.\n" +
        "Step 4: Open 'Microscopy & MEA Inspector' to inspect masks/rasters and Flag or Approve runs.\n" +
        "Step 5: Review 'Overview & Comparison' for QC warnings, Structural vs. Functional charts, and export your Normal or Extended PDF report.",
      actionTab: "samples",
    };
  }

  if (lower.includes("qc") || lower.includes("quality") || lower.includes("warning") || lower.includes("limited")) {
    return {
      text:
        "Quality-Control (QC) Status Guide:\n" +
        "- QC Suitable: Control group present, >= 3 biological replicates per group, calibrated images, and clean MEA channels.\n" +
        "- QC Warnings: Data can be compared, but issues exist (e.g., missing pixel calibration, < 3 biological replicates, or excluded noisy MEA channels).\n" +
        "- QC Limited: Critical issues detected (e.g., missing Control group or a run manually flagged in the Inspector).",
      actionTab: "inspector",
    };
  }

  return {
    text:
      "I can help you navigate OrganoidScope. Ask about:\n" +
      "- Step-by-step workflow (how to start and run an experiment)\n" +
      "- Supported file formats (.tif, .ome.tif, .csv, .h5)\n" +
      "- Normal PDF Report vs. Extended AI Report\n" +
      "- Quality-Control (QC) warnings and sample flagging",
  };
}

export function GuideChatbot({
  isOpen,
  onClose,
  activeExpId,
  onNavigateTab,
}: GuideChatbotProps) {
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<GuideMessage[]>([
    {
      role: "guide",
      text:
        "Welcome to the OrganoidScope Platform Guide. Ask me how to upload files, which formats are supported, or the difference between the Normal and Extended PDF reports.",
    },
  ]);

  if (!isOpen) return null;

  const sendQuestion = (q: string) => {
    const res = answerGuideQuestion(q);
    const nextMsgs: GuideMessage[] = [
      ...messages,
      { role: "user", text: q },
      {
        role: "guide",
        text: res.text,
        actionLabel: res.actionTab ? `Go to ${res.actionTab} tab` : undefined,
        onAction: res.actionTab
          ? () => {
              onNavigateTab(res.actionTab!);
              onClose();
            }
          : undefined,
      },
    ];
    setMessages(nextMsgs);
    setInput("");
  };

  return (
    <div className="fixed right-4 bottom-14 z-40 w-96 max-w-[calc(100vw-2rem)] rounded-lg border border-teal-700/50 bg-[#062932] shadow-2xl flex flex-col max-h-[75vh] animate-panel">
      <div className="px-4 py-3 border-b border-teal-800/40 bg-[#08323c] flex items-center justify-between rounded-t-lg">
        <div className="flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-orange-400" />
          <span className="text-xs font-semibold text-white">Platform Workflow & Format Guide</span>
        </div>
        <button
          onClick={onClose}
          aria-label="Close guide"
          className="p-1 rounded text-[#d8cbbb] hover:text-white hover:bg-[#0c3d49] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="p-3 border-b border-teal-800/40 flex flex-wrap gap-1.5 bg-[#08323c]">
        {[
          "Step-by-step workflow",
          "Supported file formats",
          "Normal vs Extended report",
          "QC warnings guide",
        ].map((topic) => (
          <button
            key={topic}
            onClick={() => sendQuestion(topic)}
            className="rounded border border-teal-700/50 bg-[#08323c] hover:bg-[#0c3d49] px-2 py-1 text-[11px] text-teal-200 transition-colors cursor-pointer"
          >
            {topic}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
        {messages.map((m, i) => (
          <div
            key={i}
            className={`rounded-md p-2.5 whitespace-pre-wrap leading-relaxed ${
              m.role === "user"
                ? "bg-teal-500/20 border border-teal-500/30 text-white ml-6"
                : "bg-[#08323c] border border-teal-800/40 text-white mr-4"
            }`}
          >
            {m.text}
            {m.actionLabel && m.onAction && (
              <div className="mt-2 pt-2 border-t border-teal-800/40">
                <button
                  onClick={m.onAction}
                  className="rounded bg-orange-600 hover:bg-orange-500 text-white font-semibold px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                >
                  {m.actionLabel}
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      {activeExpId !== null && (
        <div className="px-3 py-2 border-t border-teal-800/40 bg-[#08323c] flex gap-2">
          <a
            href={apiUrl(`/api/experiments/${activeExpId}/report?include_ai=false`)}
            target="_blank"
            rel="noreferrer"
            className="flex-1 inline-flex items-center justify-center gap-1 rounded border border-teal-700/50 bg-[#0c3d49] hover:bg-[#174450] py-1 text-[11px] text-white"
          >
            <FileDown className="h-3 w-3" /> Normal PDF
          </a>
          <a
            href={apiUrl(`/api/experiments/${activeExpId}/report?include_ai=true`)}
            target="_blank"
            rel="noreferrer"
            className="flex-1 inline-flex items-center justify-center gap-1 rounded bg-orange-600 hover:bg-orange-500 text-white font-semibold font-semibold py-1 text-[11px]"
          >
            <FileDown className="h-3 w-3" /> Extended PDF
          </a>
        </div>
      )}

      <div className="p-2.5 border-t border-teal-800/40 flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && input.trim() && sendQuestion(input.trim())}
          placeholder="Ask about uploads, formats, or reports..."
          className="flex-1 rounded-md bg-[#08323c] border border-teal-700/50 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-orange-500"
        />
        <button
          onClick={() => input.trim() && sendQuestion(input.trim())}
          className="rounded-md bg-orange-600 hover:bg-orange-500 text-white font-semibold px-3 py-1.5 text-xs font-semibold cursor-pointer"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

export function GuideTriggerButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-md border border-teal-700/50 bg-[#0c3d49]/90 hover:bg-[#174450] px-3 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer"
    >
      <HelpCircle className="h-3.5 w-3.5 text-orange-400" /> Platform Guide
    </button>
  );
}
