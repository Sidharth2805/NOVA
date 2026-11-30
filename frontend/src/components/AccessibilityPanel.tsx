import { Accessibility, RotateCcw, Volume2, X } from "lucide-react";
import { useAccessibility, type ColorFilter } from "../hooks/useAccessibility";

export function AccessibilityPanel() {
  const {
    settings,
    isModalOpen,
    closeModal,
    activeFeaturesCount,
    setColorFilter,
    increaseTextScale,
    decreaseTextScale,
    toggleSetting,
    resetAllSettings,
  } = useAccessibility();

  if (!isModalOpen) return null;

  const colorOptions: { id: ColorFilter; label: string }[] = [
    { id: "none", label: "Default" },
    { id: "monochrome", label: "Monochrome" },
    { id: "high-contrast", label: "High Contrast" },
    { id: "low-saturate", label: "Low Saturation" },
    { id: "invert", label: "Inverted" },
  ];

  const toggles: {
    key:
      | "lineHeight"
      | "textSpacing"
      | "highlightLinks"
      | "dyslexiaFriendly"
      | "readingGuideline"
      | "focusMode"
      | "hideImages"
      | "voiceSupport";
    label: string;
    desc: string;
  }[] = [
    { key: "lineHeight", label: "Increased Line Height", desc: "Adds vertical breathing room to text" },
    { key: "textSpacing", label: "Letter & Word Spacing", desc: "Widens character spacing for readability" },
    { key: "dyslexiaFriendly", label: "Dyslexia-Friendly Font", desc: "Switches to high-legibility sans stack" },
    { key: "highlightLinks", label: "Highlight Interactive Links", desc: "Outlines clickable links and buttons" },
    { key: "readingGuideline", label: "Reading Guideline Ruler", desc: "Horizontal focus band following pointer" },
    { key: "focusMode", label: "Focus Ring Enhancement", desc: "Stronger keyboard focus outlines" },
    { key: "hideImages", label: "Hide Non-Essential Images", desc: "Reduces visual clutter during reading" },
    { key: "voiceSupport", label: "Read Aloud Support", desc: "Enables speech synthesis for AI summaries" },
  ];

  const scaleLabels = ["100%", "112%", "125%", "138%"];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/75 backdrop-blur-xs" onClick={closeModal} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="a11y-title"
        className="relative w-full max-w-2xl rounded-lg border border-teal-700/50 bg-[#062932] text-white shadow-2xl overflow-hidden animate-panel z-10"
      >
        <div className="px-5 py-4 border-b border-teal-800/40 flex items-center justify-between bg-[#08323c]">
          <div className="flex items-center gap-2.5">
            <Accessibility className="h-5 w-5 text-orange-400" />
            <h2 id="a11y-title" className="text-sm font-semibold text-white">
              Accessibility & Assistive Controls
            </h2>
            {activeFeaturesCount > 0 && (
              <span className="px-2 py-0.5 rounded bg-orange-500/20 text-[#fbf7ee] border border-orange-500/30 text-[11px] font-mono">
                {activeFeaturesCount} active
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {activeFeaturesCount > 0 && (
              <button
                onClick={resetAllSettings}
                className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-2.5 py-1 text-xs text-rose-300 transition-colors cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset All
              </button>
            )}
            <button
              onClick={closeModal}
              aria-label="Close accessibility panel"
              className="p-1.5 rounded-md text-[#d8cbbb] hover:text-white hover:bg-[#0c3d49] transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* Text Scale */}
          <div className="flex items-center justify-between rounded-md border border-teal-800/40 bg-[#08323c]/60 p-3.5">
            <div>
              <div className="text-xs font-semibold text-white">Text Size Scaling</div>
              <div className="text-[11px] text-[#d8cbbb]">
                Current scale: {scaleLabels[settings.textScale]}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={decreaseTextScale}
                disabled={settings.textScale === 0}
                className="rounded-md border border-teal-700/50 bg-[#0c3d49] hover:bg-[#174450] px-3 py-1 text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
              >
                A-
              </button>
              <button
                onClick={increaseTextScale}
                disabled={settings.textScale === 3}
                className="rounded-md border border-teal-700/50 bg-[#0c3d49] hover:bg-[#174450] px-3 py-1 text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
              >
                A+
              </button>
            </div>
          </div>

          {/* Color Adjustment */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-white">Color & Contrast Filter</div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {colorOptions.map((opt) => (
                <button
                  key={opt.id}
                  onClick={() => setColorFilter(opt.id)}
                  className={`rounded-md border px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                    settings.colorFilter === opt.id
                      ? "border-teal-400 bg-teal-500/15 text-[#fbf7ee] font-semibold"
                      : "border-teal-800/40 bg-[#08323c]/60 text-[#ede3ce] hover:border-teal-700/50"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Content & Orientation Toggles */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-white">Content & Orientation</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {toggles.map((item) => {
                const active = settings[item.key];
                return (
                  <button
                    key={item.key}
                    onClick={() => toggleSetting(item.key)}
                    className={`text-left rounded-md border p-3 transition-colors cursor-pointer ${
                      active
                        ? "border-teal-500/50 bg-teal-500/10"
                        : "border-teal-800/40 bg-[#08323c]/50 hover:border-teal-700/50"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-white flex items-center gap-1.5">
                        {item.key === "voiceSupport" && <Volume2 className="h-3.5 w-3.5 text-orange-400" />}
                        {item.label}
                      </span>
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                          active
                            ? "bg-orange-500/20 text-[#fbf7ee] font-semibold"
                            : "bg-[#0c3d49] text-[#d8cbbb]"
                        }`}
                      >
                        {active ? "ON" : "OFF"}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#d8cbbb] mt-1">{item.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
