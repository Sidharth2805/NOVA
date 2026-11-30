import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

export type ColorFilter = "none" | "monochrome" | "high-contrast" | "low-saturate" | "invert";

export interface AccessibilitySettings {
  colorFilter: ColorFilter;
  textScale: number; // 0: 100%, 1: 112%, 2: 125%, 3: 138%
  lineHeight: boolean;
  textSpacing: boolean;
  highlightLinks: boolean;
  dyslexiaFriendly: boolean;
  readingGuideline: boolean;
  focusMode: boolean;
  hideImages: boolean;
  voiceSupport: boolean;
}

const DEFAULT_SETTINGS: AccessibilitySettings = {
  colorFilter: "none",
  textScale: 0,
  lineHeight: false,
  textSpacing: false,
  highlightLinks: false,
  dyslexiaFriendly: false,
  readingGuideline: false,
  focusMode: false,
  hideImages: false,
  voiceSupport: false,
};

const STORAGE_KEY = "organoidscope-a11y-v1";

interface AccessibilityContextType {
  settings: AccessibilitySettings;
  isModalOpen: boolean;
  openModal: () => void;
  closeModal: () => void;
  activeFeaturesCount: number;
  setColorFilter: (f: ColorFilter) => void;
  increaseTextScale: () => void;
  decreaseTextScale: () => void;
  toggleSetting: (
    key: keyof Omit<AccessibilitySettings, "colorFilter" | "textScale">
  ) => void;
  resetAllSettings: () => void;
  speakText: (text: string) => void;
}

const AccessibilityContext = createContext<AccessibilityContextType | undefined>(undefined);

export const AccessibilityProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [settings, setSettings] = useState<AccessibilitySettings>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch {
      // ignore storage errors
    }
    return DEFAULT_SETTINGS;
  });
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [guideY, setGuideY] = useState(240);

  const persist = useCallback((next: AccessibilitySettings) => {
    setSettings(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }, []);

  const setColorFilter = (colorFilter: ColorFilter) => persist({ ...settings, colorFilter });
  const increaseTextScale = () =>
    persist({ ...settings, textScale: Math.min(3, settings.textScale + 1) });
  const decreaseTextScale = () =>
    persist({ ...settings, textScale: Math.max(0, settings.textScale - 1) });
  const toggleSetting = (
    key: keyof Omit<AccessibilitySettings, "colorFilter" | "textScale">
  ) => persist({ ...settings, [key]: !settings[key] });
  const resetAllSettings = () => persist(DEFAULT_SETTINGS);

  const speakText = useCallback(
    (text: string) => {
      if (!settings.voiceSupport || typeof window === "undefined" || !("speechSynthesis" in window))
        return;
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.0;
      window.speechSynthesis.speak(utter);
    },
    [settings.voiceSupport]
  );

  // Apply DOM classes and CSS variables
  useEffect(() => {
    const root = document.documentElement;
    const scales = ["100%", "112%", "125%", "138%"];
    root.style.fontSize = scales[settings.textScale] ?? "100%";

    const filters: Record<ColorFilter, string> = {
      none: "none",
      monochrome: "grayscale(100%)",
      "high-contrast": "contrast(135%)",
      "low-saturate": "saturate(55%)",
      invert: "invert(92%) hue-rotate(180deg)",
    };
    root.style.filter = filters[settings.colorFilter];

    root.classList.toggle("a11y-line-height", settings.lineHeight);
    root.classList.toggle("a11y-text-spacing", settings.textSpacing);
    root.classList.toggle("a11y-highlight-links", settings.highlightLinks);
    root.classList.toggle("a11y-dyslexia", settings.dyslexiaFriendly);
    root.classList.toggle("a11y-hide-images", settings.hideImages);
    root.classList.toggle("a11y-focus-mode", settings.focusMode);
  }, [settings]);

  // Reading guideline mouse tracker
  useEffect(() => {
    if (!settings.readingGuideline) return;
    const onMove = (e: MouseEvent) => setGuideY(e.clientY);
    window.addEventListener("mousemove", onMove);
    return () => window.removeEventListener("mousemove", onMove);
  }, [settings.readingGuideline]);

  const activeFeaturesCount =
    (settings.colorFilter !== "none" ? 1 : 0) +
    (settings.textScale > 0 ? 1 : 0) +
    [
      settings.lineHeight,
      settings.textSpacing,
      settings.highlightLinks,
      settings.dyslexiaFriendly,
      settings.readingGuideline,
      settings.focusMode,
      settings.hideImages,
      settings.voiceSupport,
    ].filter(Boolean).length;

  return (
    <AccessibilityContext.Provider
      value={{
        settings,
        isModalOpen,
        openModal: () => setIsModalOpen(true),
        closeModal: () => setIsModalOpen(false),
        activeFeaturesCount,
        setColorFilter,
        increaseTextScale,
        decreaseTextScale,
        toggleSetting,
        resetAllSettings,
        speakText,
      }}
    >
      {children}
      {settings.readingGuideline && (
        <div
          aria-hidden="true"
          style={{ top: `${guideY - 18}px` }}
          className="fixed left-0 right-0 h-9 border-y-2 border-cyan-400/70 bg-cyan-400/5 pointer-events-none z-[9999]"
        />
      )}
    </AccessibilityContext.Provider>
  );
};

export function useAccessibility(): AccessibilityContextType {
  const ctx = useContext(AccessibilityContext);
  if (!ctx) throw new Error("useAccessibility must be used inside AccessibilityProvider");
  return ctx;
}
