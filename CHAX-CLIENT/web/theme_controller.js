(function () {
  "use strict";

  const STORAGE_KEY = "chax_theme";
  const CHOICES = new Set(["system", "dark", "light", "high-contrast"]);
  const media = window.matchMedia?.("(prefers-color-scheme: light)");

  function storedChoice() {
    try {
      const value = window.localStorage?.getItem(STORAGE_KEY) || "dark";
      return CHOICES.has(value) ? value : "dark";
    } catch {
      return "dark";
    }
  }

  function resolvedTheme(choice) {
    if (choice === "system") return media?.matches ? "light" : "dark";
    return choice;
  }

  function apply(choice, persist) {
    const normalized = CHOICES.has(choice) ? choice : "system";
    const resolved = resolvedTheme(normalized);
    document.documentElement.dataset.themeChoice = normalized;
    document.documentElement.dataset.theme = resolved;
    document.documentElement.style.colorScheme = resolved === "light" ? "light" : "dark";
    if (persist) {
      try {
        window.localStorage?.setItem(STORAGE_KEY, normalized);
      } catch {
        // A blocked storage API should not prevent the visual preference applying.
      }
    }
    window.dispatchEvent(new CustomEvent("chax:theme-changed", {
      detail: { choice: normalized, resolved },
    }));
    return resolved;
  }

  const initialChoice = storedChoice();
  apply(initialChoice, false);

  media?.addEventListener?.("change", () => {
    if (storedChoice() === "system") apply("system", false);
  });

  window.ChaxTheme = Object.freeze({
    choices: Object.freeze(Array.from(CHOICES)),
    getChoice: storedChoice,
    getResolved: () => document.documentElement.dataset.theme || resolvedTheme(storedChoice()),
    setChoice: (choice) => apply(choice, true),
  });
})();
