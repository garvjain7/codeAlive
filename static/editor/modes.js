// ── PAGE MODES (CodeMirror 6) ──────────────────────────────────────────────────
import {
  viewBadge,
  downloadBtn,
  editorHintEmpty,
  editorHintHighlight,
  shareBtn,
} from "../core/dom.js";

import { setReadOnly } from "./editor.js";

export async function enterViewMode() {
  if (viewBadge) viewBadge.classList.add("show");
  if (downloadBtn) downloadBtn.classList.add("show");
  if (shareBtn) shareBtn.style.display = "none";
  if (editorHintEmpty) editorHintEmpty.classList.add("hidden");
  if (editorHintHighlight) editorHintHighlight.classList.add("hidden");
  
  // Strictly prohibit editing
  setReadOnly(true);
}
