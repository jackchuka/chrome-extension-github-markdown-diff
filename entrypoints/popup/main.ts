import { loadSettings, saveSettings, type Settings } from "@/lib/settings";

const settings = await loadSettings();

for (const radio of document.querySelectorAll<HTMLInputElement>('input[name="defaultView"]')) {
  radio.checked = radio.value === settings.defaultView;
  radio.addEventListener("change", () => {
    if (radio.checked) void saveSettings({ defaultView: radio.value as Settings["defaultView"] });
  });
}

for (const key of ["showChanges", "showLineNumbers", "renderMermaid"] as const) {
  const box = document.querySelector<HTMLInputElement>(`input[name="${key}"]`)!;
  box.checked = settings[key];
  box.addEventListener("change", () => void saveSettings({ [key]: box.checked }));
}
