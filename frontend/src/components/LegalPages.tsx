import { ArrowLeft } from "lucide-react";

interface LegalPageProps {
  page: "privacy" | "terms";
  onBack: () => void;
}

export function LegalPage({ page, onBack }: LegalPageProps) {
  return (
    <div className="p-8 max-w-3xl mx-auto animate-panel space-y-6">
      <button
        onClick={onBack}
        className="inline-flex items-center gap-1.5 rounded-md border border-teal-700/50 bg-[#08323c] hover:bg-[#174450] px-3 py-1.5 text-xs font-medium text-white transition cursor-pointer"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to Workspace
      </button>

      {page === "privacy" ? (
        <div className="rounded-lg border border-teal-800/40 bg-[#062932] p-6 space-y-4">
          <h1 className="text-xl font-semibold text-white">Privacy Policy</h1>
          <p className="text-xs text-[#d8cbbb]">Effective Date: November 30, 2026</p>
          <div className="space-y-3 text-xs text-[#ede3ce] leading-relaxed">
            <p>
              OrganoidScope processes microscopy images, multi-electrode array (MEA) recordings, and
              associated experimental metadata uploaded by researchers for computational analysis.
            </p>
            <h2 className="text-sm font-semibold text-white pt-2">1. Data Collected & Stored</h2>
            <p>
              Uploaded raw files are retained locally in unmodified form alongside SHA-256 checksums.
              Experiment metadata, sample identifiers, computed morphology and electrophysiology
              metrics, and quality-control warnings are stored in the configured PostgreSQL database.
            </p>
            <h2 className="text-sm font-semibold text-white pt-2">2. Third-Party Services</h2>
            <p>
              When you submit a query in the AI Research Assistant, only structured summary metrics
              and quality-control reports returned by deterministic backend tools are sent to the
              configured Gemini API endpoint. Raw microscopy images and raw voltage traces are not
              transmitted to the language model.
            </p>
            <h2 className="text-sm font-semibold text-white pt-2">3. Data Retention & Control</h2>
            <p>
              Researchers retain full ownership of uploaded datasets and generated PDF reports. Do
              not upload personally identifiable patient information (PII) or protected health
              information (PHI).
            </p>
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-teal-800/40 bg-[#062932] p-6 space-y-4">
          <h1 className="text-xl font-semibold text-white">Terms and Conditions</h1>
          <p className="text-xs text-[#d8cbbb]">Effective Date: November 30, 2026</p>
          <div className="space-y-3 text-xs text-[#ede3ce] leading-relaxed">
            <h2 className="text-sm font-semibold text-white pt-1">1. Research Use Only</h2>
            <p>
              OrganoidScope is a research-support software platform. It is not a medical device and
              is not intended for clinical diagnosis, patient treatment decisions, or regulatory
              safety certification.
            </p>
            <h2 className="text-sm font-semibold text-white pt-2">2. Scientific Validation Responsibility</h2>
            <p>
              Automated segmentation (Cellpose, OpenCV) and spike detection (SciPy) outputs depend
              on input calibration, signal-to-noise ratio, and experimental design. Users are
              responsible for reviewing segmentation masks, quality-control warnings, and biological
              replicates prior to drawing scientific conclusions.
            </p>
            <h2 className="text-sm font-semibold text-white pt-2">3. Limitation of Liability</h2>
            <p>
              The software is provided "as is" without warranties of any kind. Outputs must be
              independently verified by qualified domain experts.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
