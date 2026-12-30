// ── EDITOR BEHAVIOR (CodeMirror 6) ───────────────────────────────────────────
import {
  EditorView,
  keymap,
  highlightActiveLine,
  lineNumbers,
  drawSelection,
  highlightSpecialChars,
  dropCursor,
  rectangularSelection,
  crosshairCursor,
} from "@codemirror/view";
import { highlightSelectionMatches, search, openSearchPanel } from "@codemirror/search";
import {
  EditorState,
  Compartment,
  Transaction,
} from "@codemirror/state";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import {
  indentOnInput,
  syntaxHighlighting,
  defaultHighlightStyle,
  bracketMatching,
  foldGutter,
  foldKeymap,
  LanguageDescription,
} from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { oneDark } from "@codemirror/theme-one-dark";

import { editorContainer, setView, lineInfo, charInfo, editorHintEmpty, editorHintHighlight } from "../core/dom.js";
import { handleEditorUpdate, handleImmediateDetection } from "./detection.js";
import { highlightsField } from "./highlights.js";
import { imagePlugin } from "./image-handler.js";

// ── Language Management ──────────────────────────────────────────────────────
const languageConf = new Compartment();

async function getLanguageExtension(langName) {
  if (!langName || langName === "text") return [];

  const normalizedLangName = String(langName).trim().toLowerCase();

  switch (normalizedLangName) {
    case "dart":
      return (await import("@local/lang-dart")).dartSupport();
    case "kotlin":
      return (await import("@local/lang-kotlin")).kotlinSupport();
    case "shell":
      return (await import("@local/lang-shell")).shellSupport();
    case "swift":
      return (await import("@local/lang-swift")).swiftSupport();
    case "ruby":
      return (await import("@local/lang-ruby")).rubySupport();
    case "jsx":
      return (await import("@local/lang-jsx")).jsx();
    case "typescript":
      return (await import("@local/lang-typescript")).typescript();
    case "tsx":
      return (await import("@local/lang-tsx")).tsx();
    default:
      break;
  }

  const desc = LanguageDescription.matchLanguageName(languages, langName);
  if (desc) {
    const lang = await desc.load();
    return lang;
  }
  return [];
}

// ── Editor Initialization ────────────────────────────────────────────────────
let _getLanguage = () => "text";

export function initEditor(getLanguage) {
  _getLanguage = getLanguage;
}

/** State for the primary editor. Collaboration swaps in one of these per bundle file. */
export function createDocState(initialCode, langExtension = [], isReadOnly = false, extra = []) {
  return EditorState.create({
    doc: initialCode,
    extensions: [
      extra,
      lineNumbers(),
      highlightActiveLine(),
      highlightSpecialChars(),
      history(),
      foldGutter(),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      indentOnInput(),
      syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
      bracketMatching(),
      rectangularSelection(),
      crosshairCursor(),
      search({top: true}),
      highlightSelectionMatches(),
      languageConf.of(langExtension),
      EditorView.lineWrapping,
      readOnlyConf.of(EditorState.readOnly.of(isReadOnly)),
      highlightsField,
      imagePlugin,
      oneDark,
      keymap.of([
        ...defaultKeymap,
        ...historyKeymap,
        ...foldKeymap,
        indentWithTab,
      ]),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          const code = update.state.doc.toString();
          updateStats(update.state.doc);
          
          // Trigger detection
          if (update.transactions.some(tr => tr.isUserEvent("input.paste"))) {
            handleImmediateDetection(code);
          } else {
            handleEditorUpdate(code);
          }

          // Toggle hints
          if (code.length > 0) {
            editorHintEmpty.classList.add("hidden");
            editorHintHighlight.classList.remove("hidden");
          } else {
            editorHintEmpty.classList.remove("hidden");
            editorHintHighlight.classList.add("hidden");
          }

          // Show edit warning if editing a shared snippet (ONLY IF NOT READ-ONLY)
          const isReadOnly = update.state.readOnly;
          if (!isReadOnly && window.location.pathname !== "/editor") {
            const isUserChange = update.transactions.some(tr => 
              tr.isUserEvent("input") || 
              tr.isUserEvent("delete") || 
              tr.isUserEvent("undo") || 
              tr.isUserEvent("redo") || 
              tr.isUserEvent("paste") || 
              tr.isUserEvent("drop")
            );
            if (isUserChange) {
              import("../core/ui.js").then(({ showEditWarning, setHasEditingStarted }) => {
                if (setHasEditingStarted(true)) {
                  showEditWarning();
                }
              });
            }
          }
        }
      }),
    ],
  });
}

export async function createEditor(initialCode = "", initialLang = "text", isReadOnly = false) {
  console.log("Creating editor for lang:", initialLang);
  const langExtension = await getLanguageExtension(initialLang);
  console.log("Language extension loaded");

  const state = createDocState(initialCode, langExtension, isReadOnly);

  const view = new EditorView({
    state,
    parent: editorContainer,
  });

  setView(view);
  updateStats(state.doc);
  return view;
}

export function updateStats(doc) {
  const count = doc.lines;
  const chars = doc.length;
  lineInfo.textContent = `${count} line${count !== 1 ? "s" : ""}`;
  charInfo.textContent = `${chars} chars`;
}

const readOnlyConf = new Compartment();

/** Smallest single replacement that turns `doc` into `text`. */
function textChange(doc, text) {
  const before = doc.toString();
  const after = text.replace(/\r\n?/g, "\n");
  if (before === after) return [];
  const max = Math.min(before.length, after.length);
  let start = 0;
  while (start < max && before[start] === after[start]) start++;
  let end = 0;
  while (end < max - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return { from: start, to: before.length - end, insert: after.slice(start, after.length - end) };
}

/**
 * One editor pane showing several files. Each file keeps its own state, so undo
 * never crosses files and survives switching away and back.
 * Returns show(key, text, readOnly).
 */
export function createFileStates(view, build, shownKey = null) {
  const states = new Map();
  return (key, text, readOnly = false) => {
    if (shownKey !== null) states.set(shownKey, view.state);
    const kept = states.get(key);
    shownKey = key;
    if (!kept) return view.setState(build(text, readOnly));
    view.setState(kept);
    view.dispatch({
      changes: textChange(kept.doc, text),
      effects: readOnlyConf.reconfigure(EditorState.readOnly.of(readOnly)),
      annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)],
    });
  };
}

export { getLanguageExtension, languageConf };

export async function setLanguage(langName) {
  const { view } = await import("../core/dom.js");
  if (!view) return;

  const extension = await getLanguageExtension(langName);
  view.dispatch({
    effects: languageConf.reconfigure(extension),
  });
}

export async function setReadOnly(isReadOnly) {
  const { view } = await import("../core/dom.js");
  if (!view) return;
  
  view.dispatch({
    effects: readOnlyConf.reconfigure(EditorState.readOnly.of(isReadOnly))
  });
}

// ── Legacy Compatibility ──────────────────
export function mirrorToHighlight(code, language) {
  setLanguage(language);
}
export function updateLineNumbers() {}
export function syncHighlightScroll() {}

export async function triggerSearch() {
  const { view } = await import("../core/dom.js");
  if (!view) return;
  openSearchPanel(view);
  view.focus();
}

/** Changes that came from the collaboration layer, not from this pane's user. */
export function applyRemoteChanges(view, changes) {
  view.dispatch({
    changes,
    annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)],
  });
}

export const isUserChange = (update) =>
  update.docChanged && !update.transactions.some((tr) => tr.annotation(Transaction.remote));

/**
 * Create a secondary (split-pane) CodeMirror 6 editor in the given DOM container.
 * Returns { view, setContent(key, text, readOnly), applyRemote(changes), setLanguage(lang), destroy() }
 */
export async function createSecondaryEditor(container, content = "", langName = "text", onChange = null) {
  const splitLangConf = new Compartment();
  const langExtension = await getLanguageExtension(langName);

  const createState = (doc, readOnly) => EditorState.create({
    doc,
    extensions: [
      lineNumbers(),
      highlightActiveLine(),
      highlightSpecialChars(),
      history(),
      foldGutter(),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      readOnlyConf.of(EditorState.readOnly.of(readOnly)),
      indentOnInput(),
      syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
      bracketMatching(),
      rectangularSelection(),
      crosshairCursor(),
      search({ top: true }),
      highlightSelectionMatches(),
      splitLangConf.of(langExtension),
      EditorView.lineWrapping,
      oneDark,
      keymap.of([
        ...defaultKeymap,
        ...historyKeymap,
        ...foldKeymap,
        indentWithTab,
      ]),
      EditorView.updateListener.of((update) => {
        if (isUserChange(update)) onChange?.(update);
      }),
    ],
  });

  const view = new EditorView({ state: createState(content, false), parent: container });

  return {
    view,
    setContent: createFileStates(view, createState),
    applyRemote(changes) {
      applyRemoteChanges(view, changes);
    },
    async setLanguage(lang) {
      const ext = await getLanguageExtension(lang);
      view.dispatch({ effects: splitLangConf.reconfigure(ext) });
    },
    destroy() { view.destroy(); },
  };
}
