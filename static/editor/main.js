// ── CodeAlive — main.js (CM6 Orchestrator) ────────────────────────────────────

import { 
  initEditor, 
  createEditor, 
  setLanguage,
  createDocState,
  getLanguageExtension,
  applyRemoteChanges,
  isUserChange,
  createFileStates,
  updateStats
} from "./editor.js";
import { EditorView } from "@codemirror/view";
import { Transaction } from "@codemirror/state";
import { LiveDoc } from "../features/bundle/collab.js";
import { 
  detection, 
  initDetection, 
  handleEditorUpdate, 
  handleImmediateDetection 
} from "./detection.js";
import { 
  highlightsField, 
  renderHighlights, 
  initHighlights, 
  handleTextSelection 
} from "./highlights.js";
import { 
  updateLangBadge,
  showError,
  showToast,
} from "../core/ui.js";
import { 
  loadEncodedSnippet 
} from "./codec.js";
import { initImageHandler, imagePlugin } from "./image-handler.js";
import { initUnlock } from "./unlock.js";
import { initEditorFileImport, inferLanguageFromFileName } from "./editor-file-import.js";
import { initBinaryUpload, openBinaryUploadModal } from "../features/file/file-upload.js";
import { BundleController } from "../features/bundle/bundle.js";

import "../core/ui.js";
import "../modal/modal.js";
import "./actions.js";
import "../core/theme.js";
import { editorContainer, getView, fileImportBtn } from "../core/dom.js";

// ── Wire detection → ui + editor ─────────────────────────────────────────────

initDetection((state) => {
  updateLangBadge(state);
  // Re-run language swap when detection resolves
  setLanguage(state.language);
});

initEditor(() => detection.language);

// ── 21. UNSAVED CHANGES WARNING ───────────────────────────────────────────────

window.addEventListener("beforeunload", (e) => {
  if (!window.__leaving && window.location.pathname === "/editor") {
    const view = getView();
    if (view && view.state.doc.length > 0 && !document.getElementById("view-badge").classList.contains("show")) {
      e.preventDefault();
      e.returnValue = "";
    }
  }
});

// ── 24. INIT ─────────────────────────────────────────────────────────────────

(async function init() {
  // 1. Setup Editor
  const encoded          = window.__ENCODED__    || "";
  const language         = window.__LANGUAGE__   || "text";
  const storedHighlights = window.__HIGHLIGHTS__ || "";
  const isViewMode       = window.location.pathname !== "/editor" && window.location.pathname !== "/bundle" && !window.__BUNDLE_CAN_EDIT__;

  // 2. Initialize CM6
  console.log("Starting CM6 initialization...");
  const view = await createEditor(
    "", // Start empty, will be filled by codec if needed
    language,
    isViewMode
  );
  console.log("Editor created:", view);

  // 3. Add Feature-specific extensions
  // We add these after creation or during creation in editor.js
  // For simplicity, editor.js already includes highlightsField and imagePlugin?
  // Actually, I should make sure they are in the extensions array.
  
  // Refactor: I'll update editor.js to accept external extensions if needed,
  // but for now I'll just re-dispatch them if I missed them.
  // Better yet, I'll update editor.js right now to include them.

  // 4. Initialize Handlers
  initHighlights();
  initImageHandler();
  initUnlock();
  initBinaryUpload();
  if (window.__AUTO_OPEN_UPLOAD__) {
    openBinaryUploadModal();
  }

  // 5. Wire Update Listener for Detection
  view.dispatch({
    effects: [
      // We could add the field here if we forgot in editor.js
    ]
  });

  initEditorFileImport({
    button: fileImportBtn,
    onImport: async ({ text, language }) => {
      if (view.state.readOnly) {
        showError("This shared snippet is read-only.");
        return;
      }

      view.dispatch({
        changes: {
          from: 0,
          to: view.state.doc.length,
          insert: text,
        },
      });

      await setLanguage(language);
      view.focus();
      showToast("File imported into the editor.");
    },
    onError: (message) => {
      showError(message);
    },
  });

  // 6. Handle Content Loading
  const importedText = sessionStorage.getItem("imported_text");
  const importedFilename = sessionStorage.getItem("imported_filename");
  if (importedText !== null) {
    sessionStorage.removeItem("imported_text");
    sessionStorage.removeItem("imported_filename");
    view.dispatch({
      changes: {
        from: 0,
        to: view.state.doc.length,
        insert: importedText,
      },
      annotations: Transaction.addToHistory.of(false),
    });
    const detectedLang = inferLanguageFromFileName(importedFilename);
    await setLanguage(detectedLang);
    view.focus();
    showToast("File imported into the editor.");
  } else if (encoded.length > 0 && !window.__IS_PROTECTED__) {
    await loadEncodedSnippet(encoded, language, storedHighlights);
  } else if (!window.__IS_PROTECTED__) {
    // New snippet mode
    view.focus();
  }

  // 7. Initialize Bundle Controller
  const treeEl = document.getElementById("bundle-tree-sidebar");
  const tabEl = document.getElementById("bundle-tab-strip");

  if (treeEl && tabEl) {
    const path = window.location.pathname;
    const urlParams = new URLSearchParams(window.location.search);
    const isCreateBundleParam = urlParams.get("create_bundle") === "1";
    const errorParam = urlParams.get("error");

    // The primary pane while it shows a shared bundle file
    let shownDoc = null;
    let switchCount = 0;
    let langExtension = [];
    let shownKey = "local-1"; // the draft file the editor starts with
    const forwardEdits = EditorView.updateListener.of((update) => {
      if (isUserChange(update)) shownDoc?.localChange(update.changes, primaryMirror);
    });
    const showFile = createFileStates(
      view,
      (text, readOnly) => createDocState(text, langExtension, readOnly, forwardEdits),
      shownKey,
    );
    const show = (key, text, readOnly) => {
      shownKey = key;
      showFile(key, text, readOnly);
      updateStats(view.state.doc);
    };
    const primaryMirror = {
      reset: (text, readOnly) => show(shownKey, text, readOnly),
      apply: (changes) => applyRemoteChanges(view, changes),
    };
    const detachPrimary = () => {
      switchCount++;
      shownDoc?.detach(primaryMirror);
      shownDoc = null;
    };

    window.__bundleCtrl = new BundleController({
      createLiveDoc: (options) => new LiveDoc(options),
      detachPrimary,
      bundleType: "text",
      treeContainer: treeEl,
      tabContainer: tabEl,
      getCurrentEditorContent: () => view.state.doc.toString(),
      onActiveFileChange: async (activeFile) => {
        if (!activeFile) return;
        const lang = activeFile.language || inferLanguageFromFileName(activeFile.name);
        const liveDoc = window.__bundleCtrl.liveDoc(activeFile);
        if (liveDoc) {
          if (liveDoc === shownDoc) return setLanguage(lang);
          detachPrimary();
          const ticket = switchCount;
          const extension = await getLanguageExtension(lang);
          if (ticket !== switchCount) return;
          langExtension = extension;
          shownDoc = liveDoc;
          shownKey = activeFile.id;
          liveDoc.attach(primaryMirror);
          return;
        }
        detachPrimary();
        show(activeFile.id, activeFile.content || "", view.state.readOnly);
        await setLanguage(lang);
      },
      showToast,
    });

    if (errorParam === "bundle_not_found") {
      window.history.replaceState({}, "", "/editor");
      setTimeout(() => {
        window.__bundleCtrl.showCenteredWarningCard(
          "Bundle Not Found",
          "The requested bundle could not be found or may have been deleted. Returned to editor.",
          4000
        );
      }, 200);
    }

    if (path.startsWith("/b/")) {
      const code = path.split("/")[2];
      await window.__bundleCtrl.loadSharedBundle(code);
    } else {
      // Infer initial filename from whatever is currently in the editor
      const activeLang = detection.language || language || "text";
      const extMap = {
        javascript: "js", typescript: "ts", python: "py", html: "html",
        css: "css", json: "json", sql: "sql", c: "c", cpp: "cpp",
        java: "java", php: "php", ruby: "rb", rust: "rs", go: "go", bash: "sh"
      };
      const ext = extMap[activeLang] || "txt";
      // Use the imported filename if available, otherwise derive from detected language
      const initialFileName = importedFilename || `untitled.${ext}`;

      window.__bundleCtrl.initLocal({
        id: "local-1",
        name: initialFileName,
        content: view.state.doc.toString(),
        language: activeLang,
      });

      if (path === "/bundle" || isCreateBundleParam) {
        window.__bundleCtrl.activateBundleLayout();
      }

      if (isCreateBundleParam) {
        setTimeout(() => {
          window.__bundleCtrl.showCreateBundleModal();
        }, 300);
      }
    }
  }

  // 8. Add Global Listeners
  editorContainer.addEventListener("mouseup", handleTextSelection);
  editorContainer.addEventListener("keyup", (e) => {
    if (e.shiftKey) handleTextSelection();
  });
})();

