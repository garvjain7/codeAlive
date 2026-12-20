/* static/features/bundle/bundle-tree.js — CodeAlive Bundle Tree Component */

// ── Valid code/text extensions WHITELIST ─────────────────────────────────────
// ONLY these extensions are accepted. Anything not in this list is rejected.
const VALID_CODE_EXTENSIONS = new Set([
  // JavaScript ecosystem
  "js", "jsx", "ts", "tsx", "mjs", "cjs",
  // Web
  "html", "htm", "css", "scss", "sass", "less", "styl",
  // Python
  "py", "pyx", "pyw",
  // Systems
  "c", "cpp", "cc", "cxx", "h", "hpp", "hxx",
  // JVM
  "java", "kt", "kts", "scala", "groovy",
  // .NET
  "cs", "fs", "fsx", "vb",
  // Go, Rust, Zig, Nim
  "go", "rs", "zig", "nim",
  // Ruby, PHP
  "rb", "php",
  // Mobile
  "swift", "dart", "m", "mm",
  // Shell/Scripts
  "sh", "bash", "zsh", "fish", "bat", "cmd", "ps1",
  // Data/Config
  "json", "yaml", "yml", "toml", "xml", "csv", "tsv",
  // Database
  "sql", "pgsql",
  // Docs
  "md", "txt", "rst",
  // Config files
  "env", "ini", "cfg", "conf", "config",
  // Infrastructure
  "tf", "hcl",
  // Web frameworks
  "vue", "svelte", "astro",
  // Functional
  "ex", "exs", "erl", "hs", "clj", "cljs", "elm", "ml", "mli",
  // Other
  "r", "pl", "lua",
  // Vector graphics (text-based)
  "svg",
  // Log
  "log",
]);

// Files that have no extension OR start with a dot — allowed by name
const VALID_SPECIAL_NAMES = new Set([
  "dockerfile", "makefile", "vagrantfile", "gemfile", "procfile",
  "rakefile", "guardfile", "podfile", "brewfile", "capfile",
  ".gitignore", ".gitattributes", ".editorconfig", ".prettierrc",
  ".eslintrc", ".babelrc", ".npmrc", ".nvmrc", ".env", ".htaccess",
]);

export function getFileIconClass(filename) {
  if (!filename) return "fa-solid fa-file-lines";
  const lower = filename.toLowerCase();
  const ext = lower.includes(".") ? lower.split(".").pop() : "";

  const codeExts = ["js","jsx","ts","tsx","py","html","css","scss","json","xml","yaml","yml","sql","c","cpp","java","php","rb","rs","go","sh","bash","vue","svelte","astro","kotlin","swift","dart","cs","fs","go","lua","zig"];
  if (codeExts.includes(ext)) return "fa-solid fa-file-code";
  if (["md","txt","rst"].includes(ext)) return "fa-solid fa-file-lines";
  if (ext === "svg") return "fa-solid fa-file-image";
  if (["json","yaml","yml","toml","xml","csv"].includes(ext)) return "fa-solid fa-database";
  if (["sh","bash","zsh","fish","bat","cmd","ps1"].includes(ext)) return "fa-solid fa-terminal";

  return "fa-solid fa-file-lines";
}

export function inferLanguageFromFileName(filename) {
  if (!filename) return "text";
  const ext = filename.split(".").pop().toLowerCase();
  const map = {
    js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
    ts: "typescript", tsx: "typescript",
    py: "python", pyx: "python", pyw: "python",
    html: "html", htm: "html",
    css: "css", scss: "css", sass: "css", less: "css",
    json: "json", yaml: "yaml", yml: "yaml", toml: "toml", xml: "xml",
    sql: "sql",
    c: "c", cpp: "cpp", cc: "cpp", cxx: "cpp", h: "c", hpp: "cpp",
    java: "java", kt: "kotlin", kts: "kotlin", scala: "scala",
    cs: "csharp", fs: "csharp",
    go: "go", rs: "rust", rb: "ruby", php: "php",
    swift: "swift", dart: "dart",
    sh: "bash", bash: "bash", zsh: "bash", fish: "bash",
    bat: "bat", ps1: "powershell",
    md: "markdown", txt: "text", rst: "text",
    lua: "lua", r: "r", pl: "perl",
    vue: "html", svelte: "html", astro: "html",
    zig: "text", nim: "text",
    svg: "xml",
  };
  return map[ext] || "text";
}

export function validateFileName(filename, bundleType = "text") {
  if (!filename || !filename.trim()) {
    return { valid: false, error: "Filename cannot be empty." };
  }

  const trimmed = filename.trim();
  const lower = trimmed.toLowerCase();
  if (bundleType === "binary") {
    const ext = lower.split(".").pop();
    const supported = new Set(["jpg", "jpeg", "png", "svg", "gif", "webp", "pdf", "docx", "xlsx", "xls", "mp4", "webm", "ogg", "mp3"]);
    return lower.includes(".") && supported.has(ext)
      ? { valid: true, ext, filename: trimmed }
      : { valid: false, error: "Unsupported binary file type." };
  }

  // Allow special named files (Dockerfile, Makefile, .gitignore, etc.)
  if (VALID_SPECIAL_NAMES.has(lower)) {
    return { valid: true, ext: "", filename: trimmed };
  }

  // Dotfiles like .env, .editorconfig — treat as config
  if (trimmed.startsWith(".") && trimmed.length > 1 && !trimmed.includes(" ")) {
    return { valid: true, ext: trimmed.slice(1).toLowerCase(), filename: trimmed };
  }

  // Must contain a dot for extension
  if (!trimmed.includes(".")) {
    return {
      valid: false,
      error: `"${trimmed}" has no extension. Files must have a valid code extension (e.g. main.js, app.py, schema.sql).`,
    };
  }

  const parts = trimmed.split(".");
  const ext = parts[parts.length - 1].toLowerCase();

  if (!ext) {
    return { valid: false, error: "Filename cannot end with a dot. Add a valid extension." };
  }

  if (!VALID_CODE_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      error: `".${ext}" is not a supported code or text extension. Check your filename.`,
    };
  }

  return { valid: true, ext, filename: trimmed };
}

export class BundleTreeUI {
  constructor({ treeContainer, tabContainer, state, callbacks }) {
    this.treeContainer = treeContainer;
    this.tabContainer = tabContainer;
    this.state = state;
    this.callbacks = callbacks || {};
    this.isEditingTitle = false;
    this.editingFileId = null;
    this.isCreatingNewFile = false;
    this._dragZoneVisible = false;

    this.setupDragAndDrop();
  }

  updateState(newState) {
    this.state = { ...this.state, ...newState };
    this.render();
  }

  render() {
    this.renderTree();
    this.renderTabs();
  }

  renderTree() {
    if (!this.treeContainer) return;
    const { bundleTitle, files, activeFileId, isCollapsed } = this.state;
    const canAddMore = (files || []).length < 5;

    this.treeContainer.innerHTML = `
      <div class="bundle-header-row">
        <div class="bundle-header-title-wrap" id="bundleTitleWrap" title="Click pencil to rename">
          <i class="fa-solid ${isCollapsed ? "fa-chevron-right" : "fa-chevron-down"} bundle-chevron" id="bundleChevron"></i>
          ${
            this.isEditingTitle
              ? `<input type="text" class="bundle-title-edit-input" id="bundleTitleInput" value="${escapeHtml(bundleTitle || "")}" placeholder="Bundle name..." />`
              : `<span class="bundle-title-text ${!bundleTitle ? "placeholder" : ""}" id="bundleTitleText">${escapeHtml(bundleTitle) || '<span style="opacity:0.4">Bundle name...</span>'}</span>
                 <button class="bundle-icon-btn" id="editTitleBtn" title="Edit bundle title"><i class="fa-solid fa-pen"></i></button>`
          }
        </div>
        <div class="bundle-header-actions">
          ${canAddMore ? `<button class="bundle-icon-btn" id="treeAddFileBtn" title="Add file"><i class="fa-solid fa-plus"></i></button>` : ""}
          <button class="bundle-icon-btn" id="treeCollapseBtn" title="Toggle sidebar"><i class="fa-solid fa-folder-closed"></i></button>
        </div>
      </div>

      <div class="bundle-file-list" style="${isCollapsed ? "display: none;" : ""}">
        ${(files || [])
          .map((file) => {
            const isActive = file.id === activeFileId;
            const isEditing = file.id === this.editingFileId;
            const iconClass = getFileIconClass(file.name);
            return `
              <div class="bundle-tree-item ${isActive ? "active" : ""}" data-file-id="${file.id}" draggable="true">
                <div class="bundle-tree-item-left">
                  <i class="${iconClass} bundle-file-icon"></i>
                  ${
                    isEditing
                      ? `<input type="text" class="bundle-file-edit-input" id="activeFileRenameInput" value="${escapeHtml(file.name)}" />`
                      : `<span class="bundle-file-name" title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</span>`
                  }
                </div>
                ${
                  !isEditing
                    ? `<div class="bundle-item-actions">
                        <i class="fa-solid fa-pen bundle-action-icon rename-file-btn" data-file-id="${file.id}" title="Rename"></i>
                        ${files.length > 1 ? `<i class="fa-solid fa-trash-can bundle-action-icon delete-file-btn" data-file-id="${file.id}" title="Delete"></i>` : ""}
                      </div>`
                    : ""
                }
              </div>
            `;
          })
          .join("")}

        ${
          this.isCreatingNewFile
            ? `<div class="bundle-tree-item active" id="newFileRow">
                <div class="bundle-tree-item-left">
                  <i class="fa-solid fa-file-code bundle-file-icon"></i>
                  <input type="text" class="bundle-file-edit-input" id="newFileInput" placeholder="e.g. index.js, app.py" />
                </div>
               </div>`
            : ""
        }

        ${
          canAddMore && !this.isCreatingNewFile
            ? `<div class="bundle-add-file-btn" id="treeBottomAddBtn">
                <i class="fa-solid fa-plus"></i>
                <span>add file</span>
               </div>`
            : ""
        }
      </div>
    `;

    this.bindTreeEvents();
  }

  renderTabs() {
    if (!this.tabContainer) return;
    const { files, openTabIds, activeFileId, isSplitMode } = this.state;

    const openIds = openTabIds && openTabIds.length > 0 ? openTabIds : (files || []).map((f) => f.id);
    const openFiles = openIds.map((id) => files.find((f) => f.id === id)).filter(Boolean);

    const tabsHtml = openFiles
      .map((file) => {
        const isActive = file.id === activeFileId;
        const iconClass = getFileIconClass(file.name);
        return `
          <div class="bundle-tab ${isActive ? "active" : ""}" data-file-id="${file.id}">
            <i class="${iconClass} bundle-tab-icon"></i>
            <span>${escapeHtml(file.name)}</span>
            <i class="fa-solid fa-xmark bundle-tab-close" data-file-id="${file.id}" title="Close tab"></i>
          </div>
        `;
      })
      .join("");

    const actionsHtml = `
      <div class="bundle-tab-actions">
        <button class="bundle-tab-action-btn ${isSplitMode ? "active" : ""}" id="splitEditorBtn" title="Split Editor">
          <i class="fa-solid fa-table-columns"></i>
        </button>
      </div>
    `;

    this.tabContainer.innerHTML = tabsHtml + actionsHtml;
    this.bindTabEvents();
  }

  // ── VS Code-style drop zones on editor ─────────────────────────────────────
  showEditorDropZones(draggingFileId) {
    const container = document.getElementById("editor-container") || document.getElementById("editor-wrap");
    if (!container || this._dragZoneVisible) return;
    this._dragZoneVisible = true;

    const overlay = document.createElement("div");
    overlay.id = "splitDropOverlay";
    overlay.className = "split-drop-overlay";
    overlay.innerHTML = `
      <div class="split-drop-zone split-zone-left"   data-zone="left"   title="Open in left split"></div>
      <div class="split-drop-zone split-zone-right"  data-zone="right"  title="Open in right split"></div>
      <div class="split-drop-zone split-zone-top"    data-zone="top"    title="Open in top split"></div>
      <div class="split-drop-zone split-zone-bottom" data-zone="bottom" title="Open in bottom split"></div>
      <div class="split-drop-zone split-zone-center" data-zone="center" title="Open here"></div>
    `;

    // Position relative to the container
    container.style.position = "relative";
    container.appendChild(overlay);

    overlay.querySelectorAll(".split-drop-zone").forEach((zone) => {
      zone.addEventListener("dragover", (e) => {
        e.preventDefault();
        overlay.querySelectorAll(".split-drop-zone").forEach((z) => z.classList.remove("active"));
        zone.classList.add("active");
      });

      zone.addEventListener("dragleave", () => zone.classList.remove("active"));

      zone.addEventListener("drop", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const zoneType = zone.dataset.zone;
        this.hideEditorDropZones();
        if (this.callbacks.onDropToZone) {
          this.callbacks.onDropToZone(draggingFileId, zoneType);
        }
      });
    });
  }

  hideEditorDropZones() {
    this._dragZoneVisible = false;
    const overlay = document.getElementById("splitDropOverlay");
    if (overlay) overlay.remove();
  }

  bindTreeEvents() {
    const warningShareBtn = this.treeContainer.querySelector("#warningShareBtn");
    const warningLeaveBtn = this.treeContainer.querySelector("#warningLeaveBtn");
    const editBtn = this.treeContainer.querySelector("#editTitleBtn");
    const input = this.treeContainer.querySelector("#bundleTitleInput");
    const chevron = this.treeContainer.querySelector("#bundleChevron");
    const addBtn = this.treeContainer.querySelector("#treeAddFileBtn");
    const bottomAddBtn = this.treeContainer.querySelector("#treeBottomAddBtn");
    const collapseBtn = this.treeContainer.querySelector("#treeCollapseBtn");

    if (warningShareBtn) warningShareBtn.addEventListener("click", () => this.callbacks.onShareBundle?.());
    if (warningLeaveBtn) warningLeaveBtn.addEventListener("click", () => this.callbacks.onDiscardAndLeave?.());

    if (chevron) {
      chevron.addEventListener("click", (e) => {
        e.stopPropagation();
        this.callbacks.onToggleCollapse?.();
      });
    }

    if (editBtn) {
      editBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.isEditingTitle = true;
        this.renderTree();
        this.treeContainer.querySelector("#bundleTitleInput")?.focus();
        this.treeContainer.querySelector("#bundleTitleInput")?.select();
      });
    }

    if (input) {
      const saveTitle = () => {
        const val = input.value.trim();
        this.isEditingTitle = false;
        if (val && val !== this.state.bundleTitle) {
          this.callbacks.onTitleChange?.(val);
        } else {
          this.renderTree();
        }
      };
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") saveTitle();
        if (e.key === "Escape") { this.isEditingTitle = false; this.renderTree(); }
      });
      input.addEventListener("blur", saveTitle);
    }

    const startNewFilePrompt = () => {
      if (this.state.bundleType === "binary") {
        this.callbacks.onAddBinaryFiles?.();
        return;
      }
      this.isCreatingNewFile = true;
      this.renderTree();
      const newInp = this.treeContainer.querySelector("#newFileInput");
      if (!newInp) return;
      newInp.focus();

      const submitNewFile = () => {
        const val = newInp.value.trim();
        if (!val) { this.isCreatingNewFile = false; this.renderTree(); return; }
        const result = validateFileName(val, this.state.bundleType);
        if (!result.valid) {
          this.callbacks.showToast?.(result.error);
          newInp.focus();
          return;
        }
        this.isCreatingNewFile = false;
        this.callbacks.onConfirmNewFile?.(result.filename);
      };

      newInp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") submitNewFile();
        if (e.key === "Escape") { this.isCreatingNewFile = false; this.renderTree(); }
      });
    };

    addBtn?.addEventListener("click", startNewFilePrompt);
    bottomAddBtn?.addEventListener("click", startNewFilePrompt);
    collapseBtn?.addEventListener("click", () => this.callbacks.onToggleCollapse?.());

    // Inline rename
    const renameInput = this.treeContainer.querySelector("#activeFileRenameInput");
    if (renameInput) {
      renameInput.focus();
      const dot = renameInput.value.lastIndexOf(".");
      if (dot > 0) renameInput.setSelectionRange(0, dot);
      else renameInput.select();

      const saveRename = () => {
        const val = renameInput.value.trim();
        const fileId = this.editingFileId;
        this.editingFileId = null;
        if (!val) { this.renderTree(); return; }
        const result = validateFileName(val, this.state.bundleType);
        if (!result.valid) {
          this.callbacks.showToast?.(result.error);
          this.editingFileId = fileId;
          this.renderTree();
          return;
        }
        this.callbacks.onRenameFile?.(fileId, result.filename);
      };

      renameInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") saveRename();
        if (e.key === "Escape") { this.editingFileId = null; this.renderTree(); }
      });
      renameInput.addEventListener("blur", saveRename);
    }

    // Tree item drag-to-reorder AND drag-to-split-zone
    let draggedFileId = null;

    this.treeContainer.querySelectorAll(".bundle-tree-item").forEach((item) => {
      item.addEventListener("click", (e) => {
        if (e.target.closest(".bundle-item-actions") || e.target.classList.contains("bundle-file-edit-input")) return;
        const fileId = item.dataset.fileId;
        if (!fileId) return;
        this.callbacks.onOpenFileInTab?.(fileId);
      });

      item.addEventListener("dragstart", (e) => {
        draggedFileId = item.dataset.fileId;
        e.dataTransfer.setData("text/plain", draggedFileId);
        item.classList.add("dragging");
        // Show VS Code split drop zones on the editor
        setTimeout(() => this.showEditorDropZones(draggedFileId), 0);
      });

      item.addEventListener("dragover", (e) => {
        e.preventDefault();
        if (!draggedFileId || item.dataset.fileId === draggedFileId) return;
        const rect = item.getBoundingClientRect();
        const mid = rect.top + rect.height / 2;
        if (e.clientY < mid) {
          item.classList.add("drop-above");
          item.classList.remove("drop-below");
        } else {
          item.classList.add("drop-below");
          item.classList.remove("drop-above");
        }
      });

      item.addEventListener("dragleave", () => item.classList.remove("drop-above", "drop-below"));

      item.addEventListener("drop", (e) => {
        e.preventDefault();
        e.stopPropagation();
        item.classList.remove("drop-above", "drop-below");
        const targetFileId = item.dataset.fileId;
        if (draggedFileId && targetFileId && draggedFileId !== targetFileId) {
          const isAbove = e.clientY < item.getBoundingClientRect().top + item.getBoundingClientRect().height / 2;
          this.callbacks.onReorderFile?.(draggedFileId, targetFileId, isAbove ? "before" : "after");
        }
        draggedFileId = null;
      });

      item.addEventListener("dragend", () => {
        item.classList.remove("dragging", "drop-above", "drop-below");
        draggedFileId = null;
        this.hideEditorDropZones();
      });
    });

    this.treeContainer.querySelectorAll(".rename-file-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.editingFileId = btn.dataset.fileId;
        this.renderTree();
      });
    });

    this.treeContainer.querySelectorAll(".delete-file-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.callbacks.onDeleteFile?.(btn.dataset.fileId);
      });
    });
  }

  bindTabEvents() {
    if (!this.tabContainer) return;

    this.tabContainer.querySelectorAll(".bundle-tab").forEach((tab) => {
      tab.addEventListener("click", (e) => {
        if (e.target.closest(".bundle-tab-close")) return;
        this.callbacks.onSelectFile?.(tab.dataset.fileId);
      });
    });

    this.tabContainer.querySelectorAll(".bundle-tab-close").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.callbacks.onCloseTab?.(btn.dataset.fileId);
      });
    });

    this.tabContainer.querySelector("#splitEditorBtn")?.addEventListener("click", () => {
      this.callbacks.onToggleSplitEditor?.();
    });
  }

  setupDragAndDrop() {
    // Prevent browser from handling file drops on the window
    window.addEventListener("dragover", (e) => e.preventDefault(), false);
    window.addEventListener("drop", (e) => e.preventDefault(), false);

    const handleFileDrop = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const files = Array.from(e.dataTransfer.files || []);
      if (files.length > 0) this.callbacks.onDropFiles?.(files);
    };

    if (this.treeContainer) {
      this.treeContainer.addEventListener("dragover", (e) => e.preventDefault());
      this.treeContainer.addEventListener("drop", handleFileDrop);
    }

    const editorWrap = document.getElementById("editor-wrap");
    if (editorWrap) {
      editorWrap.addEventListener("dragover", (e) => e.preventDefault());
      editorWrap.addEventListener("drop", (e) => {
        // Only handle actual file drops, not tree reorders
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          handleFileDrop(e);
        }
      });
    }
  }
}

function escapeHtml(str) {
  if (!str) return "";
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
