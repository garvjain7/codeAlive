/* static/features/bundle/bundle.js — CodeAlive Master Bundle Controller */

import { BundleTreeUI, inferLanguageFromFileName, validateFileName } from "./bundle-tree.js";
import { showShareBar, copyShareLink } from "../../core/ui.js";

export class BundleController {
  constructor({ bundleType, treeContainer, tabContainer, onActiveFileChange, getCurrentEditorContent, showToast, createLiveDoc, detachPrimary }) {
    this.bundleType = bundleType || "text";
    this.treeContainer = treeContainer;
    this.tabContainer = tabContainer;
    this.onActiveFileChange = onActiveFileChange;
    this.getCurrentEditorContent = getCurrentEditorContent;
    this.showToast = showToast || console.log;
    this.createLiveDoc = createLiveDoc;
    this.detachPrimary = detachPrimary || (() => {});
    this.docs = new Map();

    this.state = {
      bundleCode: null,
      bundleTitle: "",
      bundleType: this.bundleType,
      permission: "admin_only",
      files: [],
      openTabIds: [],
      activeFileId: null,
      isCollapsed: false,
      isSplitMode: false,
      splitDirection: "horizontal", // "horizontal" = side by side, "vertical" = top/bottom
      splitFileId: null, // file shown in the secondary pane
      canEdit: true,
    };

    // Secondary split editor handle
    this._splitEditor = null;
    this._splitContainer = null;
    this._resizing = false;

    this.ui = new BundleTreeUI({
      treeContainer,
      tabContainer,
      state: this.state,
      callbacks: {
        onSelectFile: (id) => this.selectFile(id),
        onOpenFileInTab: (id) => this.openFileInTab(id),
        onCloseTab: (id) => this.closeTab(id),
        onConfirmNewFile: (name) => this.addFileWithName(name),
        onAddBinaryFiles: () => this.handleAddFileClick(),
        onRenameFile: (id, newName) => this.renameFile(id, newName),
        onDeleteFile: (id) => this.deleteFile(id),
        onTitleChange: (newTitle) => this.updateBundleTitle(newTitle),
        onToggleCollapse: () => this.toggleCollapse(),
        onToggleSplitEditor: () => this.toggleSplitEditor("horizontal"),
        onReorderFile: (srcId, targetId, placement) => this.reorderFile(srcId, targetId, placement),
        onDropFiles: (files) => this.handleDropFiles(files),
        onDropToZone: (fileId, zone) => this.handleDropToZone(fileId, zone),
        onShareBundle: () => this.shareBundle(),
        onDiscardAndLeave: () => this.discardAndLeave(),
        showToast: this.showToast,
      },
    });

    this.bindKeyboardShortcuts();
    this.initNavigationGuard();
  }

  // ── Navigation Guard (CodeAlive UI, not browser dialog) ─────────────────────
  initNavigationGuard() {
    // Intercept internal link clicks
    document.addEventListener("click", (e) => {
      if (!this.isUnsavedDraft()) return;
      const link = e.target.closest("a[href]");
      if (!link) return;
      const href = link.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("javascript")) return;
      // Allow links within bundle area
      if (href.startsWith("/bundle") || href.startsWith("/b/")) return;
      e.preventDefault();
      this.showLeaveWarningModal(href);
    });

    // Intercept back/forward navigation
    window.history.pushState(null, "", window.location.href);
    window.addEventListener("popstate", () => {
      if (!this.isUnsavedDraft()) return;
      window.history.pushState(null, "", window.location.href);
      this.showLeaveWarningModal(null);
    });

    // For actual refresh/close — use browser native (unavoidable for page close)
    window.addEventListener("beforeunload", (e) => {
      if (this.isUnsavedDraft() || [...this.docs.values()].some((doc) => doc.hasPending())) {
        e.preventDefault();
        e.returnValue = "";
      }
    });
  }

  // A single file in the plain editor is a snippet, not a bundle draft
  isUnsavedDraft() {
    const files = this.state.files || [];
    if (this.state.bundleCode || !files.length) return false;
    return files.length > 1 || Boolean(document.getElementById("editor-wrap")?.classList.contains("in-bundle-mode"));
  }

  // ── Leaving the current work for a new page ──────────────────────────────────
  // A page load is the reset: no bundle code, files, split pane or live
  // connection can carry over into what comes next.
  async startFresh(url) {
    const saved = await Promise.all([...this.docs.values()].map((doc) => doc.flushNow().catch(() => false)));
    if (saved.includes(false)) { this.showToast("Failed to save bundle changes."); return; }
    this.leave(url);
  }

  leave(url) {
    window.__leaving = true; // the user chose this; no "unsaved changes" dialog
    window.location.assign(url);
  }

  async newSnippet() {
    if (this.isUnsavedDraft()) return this.showLeaveWarningModal("/editor");
    await this.startFresh("/editor");
  }

  showLeaveWarningModal(destination) {
    const existing = document.getElementById("bundleLeaveModal");
    if (existing) existing.remove();

    const overlay = document.createElement("div");
    overlay.id = "bundleLeaveModal";
    overlay.className = "bundle-center-warning-overlay";
    overlay.innerHTML = `
      <div class="bundle-center-warning-card">
        <div class="bundle-center-warning-icon">
          <i class="fa-solid fa-triangle-exclamation"></i>
        </div>
        <div class="bundle-center-warning-title">You have unsaved changes</div>
        <div class="bundle-center-warning-desc">
          Your bundle draft will be permanently lost if you leave without sharing it first.
        </div>
        <div class="bundle-leave-modal-actions">
          <button class="bundle-warning-btn btn-share" id="leaveModalShareBtn">Share &rarr;</button>
          <button class="bundle-warning-btn btn-leave" id="leaveModalDiscardBtn">Discard &amp; Leave</button>
          <button class="bundle-warning-btn btn-stay" id="leaveModalStayBtn">Stay</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    overlay.querySelector("#leaveModalStayBtn").addEventListener("click", () => overlay.remove());

    overlay.querySelector("#leaveModalShareBtn").addEventListener("click", () => {
      overlay.remove();
      this.shareBundle();
    });

    overlay.querySelector("#leaveModalDiscardBtn").addEventListener("click", () => {
      overlay.remove();
      this.discardAndLeave();
      if (destination) {
        this.leave(destination);
      }
    });
  }

  // ── Keyboard Shortcuts ───────────────────────────────────────────────────────
  bindKeyboardShortcuts() {
    window.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        this.shareBundle();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") {
        e.preventDefault();
        this.handleAddFileClick();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "w") {
        e.preventDefault();
        if (this.state.activeFileId) this.closeTab(this.state.activeFileId);
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "\\") {
        e.preventDefault();
        this.toggleSplitEditor("horizontal");
      }
    });
  }

  // ── Centered Warning Card (e.g. bundle not found) ────────────────────────────
  showCenteredWarningCard(title, description, durationMs = 4000) {
    const existing = document.getElementById("centerWarningOverlay");
    if (existing) existing.remove();

    const overlay = document.createElement("div");
    overlay.className = "bundle-center-warning-overlay";
    overlay.id = "centerWarningOverlay";
    overlay.innerHTML = `
      <div class="bundle-center-warning-card">
        <div class="bundle-center-warning-icon">
          <i class="fa-solid fa-triangle-exclamation"></i>
        </div>
        <div class="bundle-center-warning-title">${escapeHtml(title)}</div>
        <div class="bundle-center-warning-desc">${escapeHtml(description)}</div>
      </div>
    `;
    document.body.appendChild(overlay);

    setTimeout(() => {
      overlay.classList.add("fade-out");
      setTimeout(() => overlay.remove(), 400);
    }, durationMs);
  }

  // ── Live collaboration (shared text bundles) ─────────────────────────────────
  isLive() {
    return Boolean(this.createLiveDoc && this.state.bundleCode && this.bundleType === "text");
  }

  liveDoc(file) {
    if (!file || !this.isLive()) return null;
    if (!this.docs.has(file.id)) {
      this.docs.set(file.id, this.createLiveDoc({
        code: this.state.bundleCode,
        fileId: file.id,
        content: file.content,
        canEdit: this.state.canEdit,
        onContent: (text) => {
          const current = this.state.files.find((f) => f.id === file.id);
          if (current) current.content = text;
        },
        showToast: this.showToast,
      }));
    }
    return this.docs.get(file.id);
  }

  closeDocs() {
    this.detachPrimary();
    this.docs.forEach((doc) => doc.close());
    this.docs.clear();
  }

  // ── Init ─────────────────────────────────────────────────────────────────────
  initLocal(initialFile = null) {
    if (!initialFile) {
      console.warn("[BundleController] initLocal called without initialFile");
      return;
    }

    this.saveActiveFileContent();

    const pendingCreate = sessionStorage.getItem("pending_bundle_create");
    if (pendingCreate) {
      try {
        const { title } = JSON.parse(pendingCreate);
        sessionStorage.removeItem("pending_bundle_create");
        this.state.bundleTitle = title || "";
        this.state.files = [initialFile];
        this.state.openTabIds = [initialFile.id];
        this.state.activeFileId = initialFile.id;
        this.ui.updateState(this.state);
        this.activateBundleLayout();
        return;
      } catch (e) {
        console.error("[BundleController] Failed to restore pending create:", e);
      }
    }

    const savedDraft = sessionStorage.getItem("pending_bundle_draft");
    if (savedDraft) {
      try {
        const draft = JSON.parse(savedDraft);
        sessionStorage.removeItem("pending_bundle_draft");
        this.state = { ...this.state, ...draft };
        this.ui.updateState(this.state);
        this.activateBundleLayout();
        if (this.state.activeFileId) {
          const activeFile = this.getActiveFile();
          if (this.onActiveFileChange) this.onActiveFileChange(activeFile);
        }
        const urlParams = new URLSearchParams(window.location.search);
        if (urlParams.get("action") === "share") setTimeout(() => this.shareBundle(), 300);
        return;
      } catch (e) {
        console.error("[BundleController] Failed to restore draft:", e);
      }
    }

    this.state.files = [initialFile];
    this.state.openTabIds = [initialFile.id];
    this.state.activeFileId = initialFile.id;
    this.ui.updateState(this.state);
  }

  async loadSharedBundle(code) {
    try {
      const res = await fetch(`/api/bundle/${code}`);
      const data = await res.json();
      if (data.requires_password) {
        const password = window.prompt("Enter the bundle password");
        if (password === null) return false;
        const verification = await fetch(`/b/${code}/verify`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }),
        });
        if (!verification.ok) { this.showToast("Incorrect password or access locked."); return false; }
        return this.loadSharedBundle(code);
      }
      if (!res.ok || !data.ok) {
        window.location.href = "/editor?error=bundle_not_found";
        return false;
      }

      const b = data.bundle;
      this.state.bundleCode = b.code;
      this.state.bundleTitle = b.title || "";
      this.state.bundleType = b.bundle_type || this.bundleType;
      this.bundleType = this.state.bundleType;
      this.state.permission = b.permission;
      this.state.canEdit = b.can_edit;
      this.state.files = (b.files || []).map((f) => ({ ...f, id: String(f.id) }));
      this.state.openTabIds = this.state.files.map((f) => f.id);
      if (this.state.files.length > 0) this.state.activeFileId = this.state.files[0].id;

      this.ui.updateState(this.state);
      this.activateBundleLayout();

      if (this.state.activeFileId) {
        const activeFile = this.getActiveFile();
        if (this.onActiveFileChange) this.onActiveFileChange(activeFile);
      }
      return true;
    } catch (e) {
      console.error("[BundleController] Error loading bundle:", e);
      window.location.href = "/editor?error=bundle_not_found";
      return false;
    }
  }

  activateBundleLayout() {
    if (this.treeContainer) this.treeContainer.classList.remove("hidden");
    if (this.tabContainer) this.tabContainer.classList.remove("hidden");

    const welcomeOverlay = document.getElementById("welcome-overlay");
    if (welcomeOverlay) {
      welcomeOverlay.classList.add("hidden");
      welcomeOverlay.style.display = "none";
    }

    const editorWrap = document.getElementById("editor-wrap");
    if (editorWrap) {
      editorWrap.classList.add("in-bundle-mode");
      editorWrap.classList.toggle("tree-collapsed", this.state.isCollapsed);
    }
  }

  discardAndLeave() {
    sessionStorage.removeItem("pending_bundle_create");
    sessionStorage.removeItem("pending_bundle_draft");

    this.destroySplitEditor();
    this.closeDocs();

    if (this.treeContainer) this.treeContainer.classList.add("hidden");
    if (this.tabContainer) this.tabContainer.classList.add("hidden");

    const editorWrap = document.getElementById("editor-wrap");
    if (editorWrap) editorWrap.classList.remove("in-bundle-mode", "tree-collapsed", "split-mode", "split-vertical");

    this.state.bundleCode = null;
    this.state.bundleTitle = "";
    this.state.files = [];
    this.state.openTabIds = [];
    this.state.activeFileId = null;
    this.state.isSplitMode = false;
    this.state.splitFileId = null;
    this.ui.updateState(this.state);

    window.history.pushState({}, "", "/editor");
    this.showToast("Draft discarded. Returned to single-file mode.");
  }

  // ── Split Editor ─────────────────────────────────────────────────────────────
  async toggleSplitEditor(direction = "horizontal") {
    if (this.state.isSplitMode) {
      this.destroySplitEditor();
    } else {
      await this.activateSplitEditor(direction);
    }
  }

  async activateSplitEditor(direction = "horizontal") {
    const editorContainer = document.getElementById("editor-container");
    if (!editorContainer) return;

    this.state.isSplitMode = true;
    this.state.splitDirection = direction;

    const editorWrap = document.getElementById("editor-wrap");
    if (editorWrap) {
      editorWrap.classList.add("split-mode");
      if (direction === "vertical") editorWrap.classList.add("split-vertical");
      else editorWrap.classList.remove("split-vertical");
    }

    // Build secondary pane
    const resizer = document.createElement("div");
    resizer.id = "splitResizer";
    resizer.className = "split-resizer";

    const secondaryPane = document.createElement("div");
    secondaryPane.id = "splitSecondaryPane";
    secondaryPane.className = "split-pane";

    // File selector header
    const secondaryFile = this.state.files.find((f) => f.id !== this.state.activeFileId) || this.state.files[0];
    this.state.splitFileId = secondaryFile ? secondaryFile.id : null;

    const header = document.createElement("div");
    header.className = "split-pane-header";
    header.innerHTML = `
      <span style="color:#8b949e; font-size:11px;">SPLIT</span>
      <select class="split-pane-select" id="splitFileSelect">
        ${this.state.files.map((f) => `<option value="${f.id}" ${f.id === this.state.splitFileId ? "selected" : ""}>${escapeHtml(f.name)}</option>`).join("")}
      </select>
      <button class="bundle-icon-btn" id="closeSplitBtn" title="Close split"><i class="fa-solid fa-xmark"></i></button>
    `;

    const editorDiv = document.createElement("div");
    editorDiv.id = "splitEditorMount";
    editorDiv.className = "split-editor-mount";

    secondaryPane.appendChild(header);
    secondaryPane.appendChild(editorDiv);

    editorContainer.appendChild(resizer);
    editorContainer.appendChild(secondaryPane);

    this._splitContainer = secondaryPane;

    // Mount second CM6 instance
    const fileForSplit = this.state.files.find((f) => f.id === this.state.splitFileId);
    const { createSecondaryEditor } = await import("../../editor/editor.js");
    this._splitEditor = await createSecondaryEditor(
      editorDiv,
      "",
      "text",
      (update) => this.onSplitEdit(update)
    );
    await this.showInSplit(fileForSplit);

    // File selector change
    header.querySelector("#splitFileSelect")?.addEventListener("change", async (e) => {
      await this.showInSplit(this.state.files.find((f) => f.id === e.target.value));
    });

    // Close split button
    header.querySelector("#closeSplitBtn")?.addEventListener("click", () => this.destroySplitEditor());

    // Resizer drag
    this.initResizer(resizer, editorContainer, direction);

    this.ui.updateState(this.state);
    this.showToast(`Split view enabled (${direction})`);
  }

  initResizer(resizer, container, direction) {
    let startPos = 0;
    let startSize = 0;
    const primary = container.firstElementChild;

    resizer.addEventListener("mousedown", (e) => {
      e.preventDefault();
      this._resizing = true;
      startPos = direction === "horizontal" ? e.clientX : e.clientY;
      startSize = direction === "horizontal" ? primary.offsetWidth : primary.offsetHeight;
      resizer.classList.add("resizing");

      const onMove = (ev) => {
        if (!this._resizing) return;
        const delta = (direction === "horizontal" ? ev.clientX : ev.clientY) - startPos;
        const containerSize = direction === "horizontal" ? container.offsetWidth : container.offsetHeight;
        const newSize = Math.max(200, Math.min(containerSize - 200, startSize + delta));
        const pct = (newSize / containerSize) * 100;
        primary.style.flex = `0 0 ${pct}%`;
      };

      const onUp = () => {
        this._resizing = false;
        resizer.classList.remove("resizing");
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };

      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });
  }

  async showInSplit(file) {
    if (!file || !this._splitEditor) return;
    this.saveActiveFileContent();
    this.detachSplit();
    this.state.splitFileId = file.id;
    const editor = this._splitEditor;
    const doc = this.liveDoc(file);
    if (doc) {
      this._splitMirror = {
        reset: (text, readOnly) => {
          editor.setContent(file.id, text, readOnly);
          editor.setLanguage(file.language || inferLanguageFromFileName(file.name));
        },
        apply: (changes) => editor.applyRemote(changes),
      };
      this._splitDoc = doc;
      doc.attach(this._splitMirror);
    } else {
      // A draft has no shared document, so the same file is editable in one pane only
      editor.setContent(file.id, file.content || "", file.id === this.state.activeFileId);
      await editor.setLanguage(file.language || inferLanguageFromFileName(file.name));
    }
  }

  onSplitEdit(update) {
    if (this._splitDoc) return this._splitDoc.localChange(update.changes, this._splitMirror);
    const file = this.state.files.find((f) => f.id === this.state.splitFileId);
    if (file) file.content = update.state.doc.toString();
  }

  detachSplit() {
    this._splitDoc?.detach(this._splitMirror);
    this._splitDoc = null;
  }

  destroySplitEditor() {
    this.detachSplit();
    if (this._splitEditor) {
      this._splitEditor.destroy();
      this._splitEditor = null;
    }
    if (this._splitContainer) {
      this._splitContainer.remove();
      this._splitContainer = null;
    }

    const resizer = document.getElementById("splitResizer");
    if (resizer) resizer.remove();

    const primary = document.querySelector("#editor-container > *:first-child");
    if (primary) primary.style.flex = "";

    this.state.isSplitMode = false;
    this.state.splitFileId = null;

    const editorWrap = document.getElementById("editor-wrap");
    if (editorWrap) editorWrap.classList.remove("split-mode", "split-vertical");

    this.ui.updateState(this.state);
  }

  // Handles dropping a tree file onto one of the split drop zones
  async handleDropToZone(fileId, zone) {
    const file = this.state.files.find((f) => f.id === fileId);
    if (!file) return;

    if (zone === "center") {
      // Open in primary pane
      this.openFileInTab(fileId);
      return;
    }

    const direction = zone === "left" || zone === "right" ? "horizontal" : "vertical";

    if (!this.state.isSplitMode) {
      await this.activateSplitEditor(direction);
    }

    // Load the dropped file into the secondary pane
    if (this._splitEditor) {
      await this.showInSplit(file);

      // Update the file selector
      const select = document.getElementById("splitFileSelect");
      if (select) select.value = fileId;

      this.showToast(`Opened ${file.name} in split pane`);
    }
  }

  // ── Core State ───────────────────────────────────────────────────────────────
  getActiveFile() {
    return this.state.files.find((f) => f.id === this.state.activeFileId);
  }

  saveActiveFileContent() {
    // A live document keeps file.content current itself
    if (this.isLive()) return;
    if (this.state.activeFileId && this.getCurrentEditorContent) {
      const activeFile = this.getActiveFile();
      if (activeFile) activeFile.content = this.getCurrentEditorContent();
    }
  }

  openFileInTab(fileId) {
    if (!this.state.openTabIds.includes(fileId)) this.state.openTabIds.push(fileId);
    this.selectFile(fileId);
  }

  selectFile(fileId) {
    if (fileId === this.state.activeFileId) return;
    this.saveActiveFileContent();
    if (!this.state.openTabIds.includes(fileId)) this.state.openTabIds.push(fileId);
    this.state.activeFileId = fileId;
    this.ui.updateState(this.state);
    const activeFile = this.getActiveFile();
    if (this.onActiveFileChange) this.onActiveFileChange(activeFile);
  }

  closeTab(fileId) {
    this.saveActiveFileContent();
    this.state.openTabIds = this.state.openTabIds.filter((id) => id !== fileId);
    if (this.state.openTabIds.length === 0 && this.state.files.length > 0) {
      this.state.openTabIds = [this.state.files[0].id];
    }
    if (this.state.activeFileId === fileId) {
      this.state.activeFileId = this.state.openTabIds[this.state.openTabIds.length - 1] || null;
    }
    this.ui.updateState(this.state);
    const activeFile = this.getActiveFile();
    if (this.onActiveFileChange && activeFile) this.onActiveFileChange(activeFile);
  }

  toggleCollapse() {
    this.state.isCollapsed = !this.state.isCollapsed;
    this.ui.updateState(this.state);
    const editorWrap = document.getElementById("editor-wrap");
    if (editorWrap) editorWrap.classList.toggle("tree-collapsed", this.state.isCollapsed);
  }

  reorderFile(srcId, targetId, placement) {
    const srcIndex = this.state.files.findIndex((f) => f.id === srcId);
    const targetIndex = this.state.files.findIndex((f) => f.id === targetId);
    if (srcIndex < 0 || targetIndex < 0 || srcIndex === targetIndex) return;
    const [dragged] = this.state.files.splice(srcIndex, 1);
    let newIndex = this.state.files.findIndex((f) => f.id === targetId);
    if (placement === "after") newIndex += 1;
    this.state.files.splice(newIndex, 0, dragged);
    this.ui.updateState(this.state);
    this.showToast(`Reordered ${dragged.name}`);
  }

  // ── File Add/Rename/Delete ───────────────────────────────────────────────────
  async handleAddFileClick() {
    if (this.state.files.length >= 5) { this.showToast("A bundle can have at most 5 files."); return; }
    if (this.bundleType === "binary") {
      const input = document.createElement("input");
      input.type = "file";
      input.multiple = true;
      input.addEventListener("change", () => this.handleDropFiles(Array.from(input.files)));
      input.click();
      return;
    }
    if (!this.state.bundleCode && this.state.files.length === 1 && (!this.treeContainer || this.treeContainer.classList.contains("hidden"))) {
      this.showCreateBundleModal();
    } else {
      this.ui.isCreatingNewFile = true;
      this.ui.renderTree();
    }
  }

  async addFileWithName(name) {
    if (this.state.files.length >= 5) { this.showToast("A bundle can have at most 5 files."); return; }

    const valResult = validateFileName(name, this.bundleType);
    if (!valResult.valid) { this.showToast(valResult.error); return; }

    if (this.state.files.some((f) => f.name.toLowerCase() === valResult.filename.toLowerCase())) {
      this.showToast(`A file named "${valResult.filename}" already exists in this bundle.`);
      return;
    }

    this.saveActiveFileContent();

    if (!this.state.bundleCode) {
      const newFile = {
        id: "local-" + Date.now(),
        name: valResult.filename,
        content: "",
        language: inferLanguageFromFileName(valResult.filename),
      };
      this.state.files.push(newFile);
      if (!this.state.openTabIds.includes(newFile.id)) this.state.openTabIds.push(newFile.id);
      this.state.activeFileId = newFile.id;
      this.ui.updateState(this.state);
      if (this.onActiveFileChange) this.onActiveFileChange(newFile);
      this.showToast(`Added ${newFile.name}`);
    } else {
      try {
        const res = await fetch(`/b/${this.state.bundleCode}/files/text`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: valResult.filename, content: "", language: inferLanguageFromFileName(valResult.filename) }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) { this.showToast(data.message || "Failed to add file"); return; }
        const newFile = { ...data.file, id: String(data.file.id), content: "" };
        this.state.files.push(newFile);
        if (!this.state.openTabIds.includes(newFile.id)) this.state.openTabIds.push(newFile.id);
        this.state.activeFileId = newFile.id;
        this.ui.updateState(this.state);
        if (this.onActiveFileChange) this.onActiveFileChange(newFile);
        this.showToast(`Added ${newFile.name}`);
      } catch (e) {
        console.error("[BundleController] Error adding file:", e);
        this.showToast("Failed to add file.");
      }
    }
  }

  showCreateBundleModal() {
    // A new bundle must not inherit the shared one on screen
    if (this.state.bundleCode) {
      return this.startFresh(`${this.bundleType === "binary" ? "/import" : "/editor"}?create_bundle=1`);
    }

    const existing = document.getElementById("createBundleModal");
    if (existing) existing.remove();

    const div = document.createElement("div");
    div.innerHTML = `
      <div class="bundle-modal-overlay" id="createBundleModal">
        <div class="bundle-modal-card">
          <div class="bundle-modal-title">Name Your Bundle</div>
          <div class="bundle-modal-desc">Give this multi-file bundle a name before adding files.</div>
          <input type="text" class="bundle-modal-input" id="modalBundleTitle" value="${escapeHtml(this.state.bundleTitle)}" placeholder="e.g. auth_flow_snippets" />
          <div class="bundle-modal-actions">
            <button class="btn btn-ghost" id="cancelBundleModal">Cancel</button>
            <button class="btn btn-accent" id="confirmBundleModal">Continue &rarr;</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(div.firstElementChild);

    const modal = document.getElementById("createBundleModal");
    const input = document.getElementById("modalBundleTitle");
    const closeModal = () => modal.remove();

    document.getElementById("cancelBundleModal").addEventListener("click", closeModal);

    const confirm = async () => {
      const val = input.value.trim();
      if (!val) {
        input.classList.add("input-error");
        input.placeholder = "Please enter a bundle name";
        input.focus();
        return;
      }
      closeModal();
      await this.initLocalBundleDraft(val);
    };

    document.getElementById("confirmBundleModal").addEventListener("click", confirm);
    input.addEventListener("keydown", async (e) => {
      if (e.key === "Enter") await confirm();
      if (e.key === "Escape") closeModal();
    });
    input.addEventListener("input", () => input.classList.remove("input-error"));

    input.focus();
    input.select();
  }

  async initLocalBundleDraft(title) {
    this.saveActiveFileContent();

    try {
      const authRes = await fetch("/auth/me");
      if (authRes.status === 401 || !authRes.ok) {
        sessionStorage.setItem("pending_bundle_create", JSON.stringify({ title }));
        this.showToast("Please login to create a bundle. Redirecting...");
        setTimeout(() => { window.location.href = `/login?next=${encodeURIComponent("/bundle?action=create")}`; }, 600);
        return;
      }
    } catch (e) { console.error("[BundleController] Auth check error:", e); }

    this.state.bundleTitle = title;
    this.ui.updateState(this.state);
    this.activateBundleLayout();
    window.history.pushState({}, "", "/bundle");
  }

  async handleDropFiles(droppedFiles) {
    if (this.state.files.length >= 5) { this.showToast("A bundle can have at most 5 files."); return; }
    this.saveActiveFileContent();

    let addedCount = 0;
    for (const file of droppedFiles) {
      if (this.state.files.length >= 5) break;
      if (this.bundleType === "binary") {
        if (this.state.files.some((entry) => entry.name.toLowerCase() === file.name.toLowerCase())) continue;
        let entry = { id: `local-${crypto.randomUUID()}`, name: file.name, fileObject: file, file_type: file.type };
        if (this.state.bundleCode) {
          const form = new FormData();
          form.append("file", file);
          const response = await fetch(`/b/${this.state.bundleCode}/files/binary`, { method: "POST", body: form });
          const data = await response.json();
          if (!response.ok) { this.showToast(data.detail || "Upload failed"); continue; }
          entry = { ...data.file, id: String(data.file.id), url: `/b/${this.state.bundleCode}/files/${data.file.id}/content` };
        }
        this.state.files.push(entry);
        this.state.openTabIds.push(entry.id);
        this.state.activeFileId = entry.id;
        addedCount++;
        continue;
      }
      const valResult = validateFileName(file.name, this.bundleType);
      if (!valResult.valid) { this.showToast(`Skipped ${file.name}: ${valResult.error}`); continue; }
      if (this.state.files.some((f) => f.name.toLowerCase() === valResult.filename.toLowerCase())) {
        this.showToast(`Skipped ${file.name}: Duplicate filename`);
        continue;
      }
      try {
        const text = await file.text();
        if (this.isLive()) {
          const response = await fetch(`/b/${this.state.bundleCode}/files/text`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: valResult.filename, content: text, language: inferLanguageFromFileName(valResult.filename) }),
          });
          const data = await response.json();
          if (!response.ok) { this.showToast(data.detail || "Upload failed"); continue; }
          const uploaded = { ...data.file, id: String(data.file.id) };
          this.state.files.push(uploaded);
          this.state.openTabIds.push(uploaded.id);
          this.state.activeFileId = uploaded.id;
          addedCount++;
          continue;
        }
        const newFile = {
          id: "local-" + Date.now() + "-" + Math.random().toString(36).substr(2, 4),
          name: valResult.filename,
          content: text || "",
          language: inferLanguageFromFileName(valResult.filename),
        };
        this.state.files.push(newFile);
        if (!this.state.openTabIds.includes(newFile.id)) this.state.openTabIds.push(newFile.id);
        this.state.activeFileId = newFile.id;
        addedCount++;
      } catch (e) { console.error("[BundleController] Drop file error:", e); }
    }

    if (addedCount > 0) {
      if (this.treeContainer && this.treeContainer.classList.contains("hidden")) this.activateBundleLayout();
      this.ui.updateState(this.state);
      const activeFile = this.getActiveFile();
      if (this.onActiveFileChange && activeFile) this.onActiveFileChange(activeFile);
      this.showToast(`Imported ${addedCount} file(s) into bundle`);
    }
  }

  async shareBundle() {
    this.saveActiveFileContent();

    if (this.state.bundleCode) {
      if (this.bundleType === "binary" && !await this.uploadPendingBinaryFiles()) return;
      if (this.bundleType === "text" && this.state.canEdit) {
        const saved = await Promise.all([...this.docs.values()].map((doc) => doc.flushNow()));
        if (saved.includes(false)) { this.showToast("Failed to save bundle changes."); return; }
      }
      showShareBar(`${window.location.origin}/b/${this.state.bundleCode}`);
      await copyShareLink();
      return;
    }

    try {
      const authRes = await fetch("/auth/me");
      if (authRes.status === 401 || !authRes.ok) {
        sessionStorage.setItem("pending_bundle_draft", JSON.stringify(this.state));
        this.showToast("Please login to share your bundle. Redirecting...");
        setTimeout(() => { window.location.href = `/login?next=${encodeURIComponent("/bundle?action=share")}`; }, 800);
        return;
      }
    } catch (e) { console.error("[BundleController] Auth check error:", e); }

    if (this.bundleType === "binary") {
      if (await this.uploadPendingBinaryFiles()) window.location.assign(`/b/${this.state.bundleCode}`);
      return;
    }

    try {
      const res = await fetch("/bundle/text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: this.state.bundleTitle,
          files: this.state.files.map((f) => ({
            name: f.name,
            content: f.content || "",
            language: f.language || inferLanguageFromFileName(f.name),
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) { this.showToast(data.message || "Failed to share bundle"); return; }

      const activeIndex = this.state.files.findIndex((f) => f.id === this.state.activeFileId);
      this.destroySplitEditor();
      window.history.pushState({}, "", `/b/${data.code}`);
      await this.loadSharedBundle(data.code);
      const active = this.state.files[activeIndex];
      if (active) this.selectFile(active.id);
      showShareBar(`${window.location.origin}/b/${data.code}`);
      await copyShareLink();
    } catch (e) {
      console.error("[BundleController] Error sharing bundle:", e);
      this.showToast("An error occurred while sharing the bundle.");
    }
  }

  async uploadPendingBinaryFiles() {
    if (!this.state.files.length) { this.showToast("Select a file first."); return false; }
    try {
      for (const file of this.state.files.filter((entry) => entry.fileObject)) {
        const form = new FormData();
        form.append("file", file.fileObject);
        if (!this.state.bundleCode) form.append("title", this.state.bundleTitle || "");
        const endpoint = this.state.bundleCode ? `/b/${this.state.bundleCode}/files/binary` : "/bundle/binary";
        const response = await fetch(endpoint, { method: "POST", body: form });
        const data = await response.json();
        if (!response.ok) { this.showToast(data.detail || "Binary upload failed."); return false; }
        if (!this.state.bundleCode) this.state.bundleCode = data.code;
        delete file.fileObject;
      }
      return true;
    } catch (e) { this.showToast("Binary upload failed."); return false; }
  }

  async updateBundleTitle(newTitle) {
    this.state.bundleTitle = newTitle;
    this.ui.updateState(this.state);
    if (this.state.bundleCode) {
      try {
        const res = await fetch(`/b/${this.state.bundleCode}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: newTitle }),
        });
        if (!res.ok) this.showToast((await res.json()).message || "Failed to update title");
        else this.showToast("Bundle title updated");
      } catch (e) { console.error("[BundleController] Title update error:", e); }
    }
  }

  async renameFile(fileId, newName) {
    const file = this.state.files.find((f) => f.id === fileId);
    if (!file) return;
    const valResult = validateFileName(newName, this.bundleType);
    if (!valResult.valid) { this.showToast(valResult.error); return; }
    if (this.state.files.some((f) => f.id !== fileId && f.name.toLowerCase() === valResult.filename.toLowerCase())) {
      this.showToast(`A file named "${valResult.filename}" already exists.`);
      return;
    }
    file.name = valResult.filename;
    file.language = inferLanguageFromFileName(valResult.filename);
    this.ui.updateState(this.state);
    if (this.state.activeFileId === fileId && this.onActiveFileChange) this.onActiveFileChange(file);
    if (this.state.bundleCode) {
      try {
        const res = await fetch(`/b/${this.state.bundleCode}/files/${fileId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: valResult.filename, language: file.language }),
        });
        if (!res.ok) this.showToast((await res.json()).message || "Failed to rename file");
        else this.showToast(`Renamed to ${valResult.filename}`);
      } catch (e) { console.error("[BundleController] Rename error:", e); }
    }
  }

  async deleteFile(fileId) {
    if (this.state.files.length <= 1) { this.showToast("Cannot delete the last file in a bundle."); return; }
    if (this.state.bundleCode) {
      try {
        const res = await fetch(`/b/${this.state.bundleCode}/files/${fileId}`, { method: "DELETE" });
        if (!res.ok) { this.showToast((await res.json()).message || "Failed to delete file"); return; }
      } catch (e) { console.error("[BundleController] Delete error:", e); this.showToast("Failed to delete file."); return; }
    }
    this.docs.get(fileId)?.close();
    this.docs.delete(fileId);
    this.state.files = this.state.files.filter((f) => f.id !== fileId);
    this.state.openTabIds = this.state.openTabIds.filter((id) => id !== fileId);
    if (this.state.openTabIds.length === 0 && this.state.files.length > 0) {
      this.state.openTabIds = [this.state.files[0].id];
    }
    if (this.state.activeFileId === fileId) {
      this.state.activeFileId = this.state.openTabIds[this.state.openTabIds.length - 1] || null;
    }
    this.ui.updateState(this.state);
    const activeFile = this.getActiveFile();
    if (this.onActiveFileChange) this.onActiveFileChange(activeFile);
  }
}

function escapeHtml(str) {
  if (!str) return "";
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
