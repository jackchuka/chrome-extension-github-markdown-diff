export interface Settings {
  /** How a Markdown file opens before the reader touches its toggle. */
  defaultView: "rendered" | "source";
  /** Mark added lines and keep deleted lines visible. */
  showChanges: boolean;
  showLineNumbers: boolean;
  renderMermaid: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  defaultView: "rendered",
  showChanges: true,
  showLineNumbers: true,
  renderMermaid: true,
};

export async function loadSettings(): Promise<Settings> {
  const stored = await browser.storage.sync.get({ ...DEFAULT_SETTINGS });
  return { ...DEFAULT_SETTINGS, ...stored } as Settings;
}

export function saveSettings(patch: Partial<Settings>): Promise<void> {
  return browser.storage.sync.set(patch);
}

export function watchSettings(listener: (settings: Settings) => void): void {
  browser.storage.onChanged.addListener((_changes, area) => {
    if (area === "sync") void loadSettings().then(listener);
  });
}
