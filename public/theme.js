(function (root) {
  const PRESETS = [
    { id: "calm-blue", name: "Calm Blue", color: "#2d76a8" },
    { id: "sakura-pink", name: "Sakura Pink", color: "#c9467e" },
    { id: "mint-tea", name: "Mint Tea", color: "#1f7a68" },
    { id: "soft-lavender", name: "Lavender", color: "#6852b0" },
    { id: "butter-yellow", name: "Butter Yellow", color: "#96690a" },
    { id: "peach-sorbet", name: "Peach", color: "#bd4f32" },
    { id: "sky-periwinkle", name: "Periwinkle", color: "#3962b5" },
    { id: "berry-coral", name: "Coral Berry", color: "#ba3e56" },
    { id: "sage-moss", name: "Sage Green", color: "#3f7342" },
  ];

  const DEFAULT_THEME = { preset: "calm-blue", color: "#2d76a8", mode: "day" };

  function normHex(hex) {
    const s = String(hex || "").trim();
    return /^#[0-9a-f]{6}$/i.test(s) ? s.toLowerCase() : DEFAULT_THEME.color;
  }

  function hexToRgb(hex) {
    const h = normHex(hex).slice(1);
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }

  function rgbToHex(r, g, b) {
    return (
      "#" +
      [r, g, b]
        .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"))
        .join("")
    );
  }

  function rgbToHsl(r, g, b) {
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b),
      min = Math.min(r, g, b);
    let h = 0,
      s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r:
          h = (g - b) / d + (g < b ? 6 : 0);
          break;
        case g:
          h = (b - r) / d + 2;
          break;
        case b:
          h = (r - g) / d + 4;
          break;
      }
      h *= 60;
    }
    return [h, s * 100, l * 100];
  }

  function hslToHex(h, s, l) {
    h = ((h % 360) + 360) % 360;
    s = Math.max(0, Math.min(100, s)) / 100;
    l = Math.max(0, Math.min(100, l)) / 100;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    let r = 0,
      g = 0,
      b = 0;
    if (h < 60) [r, g, b] = [c, x, 0];
    else if (h < 120) [r, g, b] = [x, c, 0];
    else if (h < 180) [r, g, b] = [0, c, x];
    else if (h < 240) [r, g, b] = [0, x, c];
    else if (h < 300) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
  }

  function luminance(hex) {
    const lin = hexToRgb(hex).map((v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  }

  function contrast(hex1, hex2) {
    const l1 = luminance(hex1),
      l2 = luminance(hex2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function ensureContrast(fgHex, bgHex, minRatio = 4.5, darken = true) {
    let [h, s, l] = rgbToHsl(...hexToRgb(fgHex));
    let cur = normHex(fgHex);
    for (let i = 0; i < 40 && contrast(cur, bgHex) < minRatio; i++) {
      l = darken ? Math.max(5, l - 3) : Math.min(96, l + 3);
      cur = hslToHex(h, s, l);
    }
    return cur;
  }

  function build(rawColor, rawMode) {
    const mode = rawMode === "night" ? "night" : "day";
    const baseHex = normHex(rawColor);
    const [h, s] = rgbToHsl(...hexToRgb(baseHex));

    if (mode === "night") {
      // Deep navy night theme (never purple)
      const bg = "#0f1d2e";
      const dot = "#192e47";
      const surface = "#15263b";
      const text = "#eaf3fc";
      const accent = ensureContrast(hslToHex(h, Math.max(42, Math.min(78, s)), 64), surface, 4.5, false);
      const btnText = contrast("#0c1827", accent) >= contrast("#ffffff", accent) ? "#0c1827" : "#ffffff";
      const accentSoft = "#1f3754";
      const border = ensureContrast(hslToHex(h, Math.max(35, Math.min(65, s)), 58), bg, 3.0, false);
      const link = ensureContrast(hslToHex(h, Math.max(55, Math.min(85, s)), 74), surface, 4.5, false);
      return {
        mode,
        color: baseHex,
        vars: {
          "--bg": bg,
          "--surface": surface,
          "--text": text,
          "--accent": accent,
          "--accent-soft": accentSoft,
          "--border": border,
          "--accent-dark": hslToHex(h, Math.max(35, Math.min(70, s)), 42),
          "--btn-text": btnText,
          "--dot": dot,
          "--sky": bg,
          "--paper": surface,
          "--ink": text,
          "--pink": accent,
          "--pinkl": accentSoft,
          "--lav": "#1d3552",
          "--mint": "#1a3c48",
          "--yel": "#213850",
          "--line": border,
          "--link": link,
          "--head-a": "#162c44",
          "--head-b": "#1c3959",
          "--tab-text": link,
          "--tag-text": "#b8d5f0",
        },
        textContrast: +contrast(text, surface).toFixed(2),
        accentContrast: +contrast(btnText, accent).toFixed(2),
        linkContrast: +contrast(link, surface).toFixed(2),
      };
    }

    const surface = "#fcfdff";
    const bg = hslToHex(h, Math.min(62, Math.max(22, s)), 94);
    const dot = hslToHex(h, Math.min(58, Math.max(20, s)), 86);
    const text = "#193045";
    const accent = ensureContrast(baseHex, "#ffffff", 4.5, true);
    const btnText = "#ffffff";
    const accentDark = ensureContrast(accent, "#ffffff", 6.5, true);
    const accentSoft = hslToHex(h, Math.min(65, Math.max(25, s)), 90);
    const border = hslToHex(h, Math.min(55, Math.max(24, s)), 68);
    const link = ensureContrast(hslToHex(h, Math.min(75, Math.max(40, s)), 38), surface, 4.5, true);
    const headA = hslToHex(h, Math.min(68, Math.max(28, s)), 91);
    const headB = hslToHex((h + 24) % 360, Math.min(55, Math.max(22, s)), 93);
    const tabText = ensureContrast(hslToHex(h, Math.min(72, Math.max(38, s)), 38), surface, 4.5, true);

    return {
      mode,
      color: baseHex,
      vars: {
        "--bg": bg,
        "--surface": surface,
        "--text": text,
        "--accent": accent,
        "--accent-soft": accentSoft,
        "--border": border,
        "--accent-dark": accentDark,
        "--btn-text": btnText,
        "--dot": dot,
        "--sky": bg,
        "--paper": surface,
        "--ink": text,
        "--pink": accent,
        "--pinkl": accentSoft,
        "--lav": hslToHex((h + 14) % 360, Math.min(48, Math.max(18, s)), 91),
        "--mint": "#d6f0e8",
        "--yel": "#fdf3d1",
        "--line": border,
        "--link": link,
        "--head-a": headA,
        "--head-b": headB,
        "--tab-text": tabText,
        "--tag-text": ensureContrast(hslToHex(h, 35, 34), headA, 4.5, true),
      },
      textContrast: +contrast(text, surface).toFixed(2),
      accentContrast: +contrast(btnText, accent).toFixed(2),
      linkContrast: +contrast(link, surface).toFixed(2),
    };
  }

  function apply(cfg, target) {
    if (typeof document === "undefined") return null;
    const el = target || document.documentElement;
    const merged = Object.assign({}, DEFAULT_THEME, cfg || {});
    const built = build(merged.color, merged.mode);
    for (const [k, v] of Object.entries(built.vars)) el.style.setProperty(k, v);
    el.dataset.theme = built.mode;
    return built;
  }

  function cacheTheme(cfg) {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem("hwm_theme", JSON.stringify({
          preset: cfg?.preset || DEFAULT_THEME.preset,
          color: normHex(cfg?.color),
          mode: cfg?.mode === "night" ? "night" : "day",
        }));
      }
    } catch {}
  }

  function boot() {
    if (typeof document === "undefined") return;
    let cfg = null;
    if (typeof window !== "undefined" && window.__HWM_THEME__) {
      cfg = window.__HWM_THEME__;
      cacheTheme(cfg);
    } else {
      try {
        const raw = localStorage.getItem("hwm_theme");
        if (raw) cfg = JSON.parse(raw);
      } catch {}
    }
    apply(cfg || DEFAULT_THEME, document.documentElement);
  }

  const api = { PRESETS, DEFAULT_THEME, normHex, contrast, build, apply, cacheTheme, boot };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else {
    root.HWMTheme = api;
    boot();
  }
})(typeof window !== "undefined" ? window : globalThis);
