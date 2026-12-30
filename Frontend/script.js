(() => {
  // Same-origin API base when Frontend is served directly by Render FastAPI
  const API_BASE = "";

  const state = {
    stagedFiles: [],
    piiShieldEnabled: true,
    activeDossier: null,
    customCaseName: "",
    caseNameDirty: false,
    chronoFilter: "all",
    piiFilter: "all",
    piiSearch: "",
    libraryItems: [],
    drawerPages: [],
    drawerIndex: 0,
    isSavingCase: false,
  };

  const $ = (id) => document.getElementById(id);

  function showToast(message, type = "info") {
    const container = $("toastContainer");
    if (!container) return;
    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.classList.add("is-leaving");
      setTimeout(() => toast.remove(), 250);
    }, 3600);
  }

  function setLoading(isLoading, fileLabel = "Analyzing dossier bundle…") {
    const loader = $("loadingChamber");
    if (!loader) return;
    loader.classList.toggle("is-active", isLoading);
    loader.setAttribute("aria-hidden", String(!isLoading));
    const label = $("loaderFileLabel");
    if (label) label.textContent = fileLabel;
  }

  function formatBytes(bytes) {
    if (!bytes && bytes !== 0) return "";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function deriveTitleFromFiles(files) {
    const list = Array.isArray(files) ? files : [];
    if (!list.length) return "";
    const first = list[0]?.name || "";
    const base = first.replace(/\.(pdf|txt)$/i, "").replace(/[_-]+/g, " ").trim();
    if (!base) return "";
    const formatted = base.replace(/\b\w/g, (ch) => ch.toUpperCase());
    return list.length > 1 ? `${formatted} (+${list.length - 1} more)` : formatted;
  }

  function setCaseNameField(value, { markDirty = false } = {}) {
    const clean = String(value ?? "").trim();
    state.customCaseName = clean;
    state.caseNameDirty = Boolean(markDirty && clean);
    const input = $("lawyerCaseNameInput");
    if (input && input.value !== clean) {
      input.value = clean;
    }
  }

  function deriveBundleFilesLabel(dossier = state.activeDossier) {
    if (state.stagedFiles.length) {
      return state.stagedFiles.map((f) => f.name).join(" + ");
    }

    const pages = Array.isArray(dossier?.pages) ? dossier.pages : [];
    const docNames = Array.from(
      new Set(
        pages
          .map((p) => p?.docName || p?.source || p?.fileName)
          .filter(Boolean)
      )
    );
    if (docNames.length) return docNames.join(" + ");

    const meta = String(dossier?.bundleMeta || dossier?.bundle_meta || "");
    const beforeCount = meta.split(/\s+\d+\s+file/i)[0]?.trim();
    return beforeCount || "";
  }

  function syncCaseFilesHint(dossier = state.activeDossier) {
    const hintEl = $("lawyerCaseFilesHint");
    if (!hintEl) return;
    const label = deriveBundleFilesLabel(dossier);
    hintEl.textContent = label ? `(${label})` : "";
    hintEl.title = label;
    hintEl.style.display = label ? "block" : "none";
  }

  function getActiveCaseName() {
    const inputVal = ($("lawyerCaseNameInput")?.value || "").trim();
    if (inputVal) return inputVal;
    if (state.customCaseName) return state.customCaseName;
    return state.activeDossier?.title || "Ready for Counsel Scrutiny";
  }

  function syncTopCaseHeader(caseNum, caseName) {
    if ($("topCaseNumber")) $("topCaseNumber").textContent = caseNum || "BRIEF READY";
    if ($("topCaseTitle")) $("topCaseTitle").textContent = caseName || "Ready for Counsel Scrutiny";
  }

  function ensureScopedControls() {
    // 1) Clear Files button directly below Analyze Bundle (left rail only)
    const analyzeBtn = $("analyzeBtn");
    const ctaStack = analyzeBtn?.closest(".rail-cta-stack");
    if (ctaStack && !$("clearFilesBtn")) {
      ctaStack.style.display = "flex";
      ctaStack.style.flexDirection = "column";
      ctaStack.style.gap = "8px";

      const btn = document.createElement("button");
      btn.id = "clearFilesBtn";
      btn.type = "button";
      btn.className = "btn btn-ghost btn-sm";
      btn.textContent = "Clear Files";
      btn.style.cssText =
        "width:100%;height:38px;justify-content:center;border-radius:10px;border:1px solid rgba(255,255,255,0.14);color:var(--text-secondary);background:rgba(255,255,255,0.02);font-weight:500;";
      btn.addEventListener("mouseenter", () => {
        btn.style.borderColor = "rgba(239,68,68,0.45)";
        btn.style.color = "#fca5a5";
        btn.style.background = "rgba(239,68,68,0.09)";
      });
      btn.addEventListener("mouseleave", () => {
        btn.style.borderColor = "rgba(255,255,255,0.14)";
        btn.style.color = "var(--text-secondary)";
        btn.style.background = "rgba(255,255,255,0.02)";
      });
      btn.addEventListener("click", clearStagedFilesOnly);
      ctaStack.appendChild(btn);
    }

    // 2) Clear button beside PII Masked tab (right chamber only)
    const piiTab = document.querySelector('.tab-btn[data-tab="pii"]');
    const tabList = piiTab?.parentElement;
    if (piiTab && tabList && !$("clearWorkspaceBtn")) {
      const btn = document.createElement("button");
      btn.id = "clearWorkspaceBtn";
      btn.type = "button";
      btn.className = "btn btn-ghost btn-sm";
      btn.textContent = "Clear";
      btn.title = "Clear active workspace and case name";
      btn.style.cssText =
        "margin-left:6px;padding:5px 11px;font-size:12px;border-radius:8px;align-self:center;border:1px solid rgba(255,255,255,0.12);color:var(--text-muted);background:transparent;";
      btn.addEventListener("mouseenter", () => {
        btn.style.borderColor = "rgba(239,68,68,0.45)";
        btn.style.color = "#fca5a5";
        btn.style.background = "rgba(239,68,68,0.09)";
      });
      btn.addEventListener("mouseleave", () => {
        btn.style.borderColor = "rgba(255,255,255,0.12)";
        btn.style.color = "var(--text-muted)";
        btn.style.background = "transparent";
      });
      btn.addEventListener("click", clearWorkspaceContentOnly);
      piiTab.insertAdjacentElement("afterend", btn);
    }

    // 3) Bold Lawyer Case Name input above case title
    const titleEl = $("caseTitleText");
    if (titleEl && !$("lawyerCaseNameBox")) {
      const box = document.createElement("div");
      box.id = "lawyerCaseNameBox";
      box.style.cssText = "display:flex;align-items:center;gap:8px;margin:10px 0 6px;";

      const input = document.createElement("input");
      input.id = "lawyerCaseNameInput";
      input.type = "text";
      input.placeholder = "Enter case name (e.g., State vs. Ramesh - FIR 142)";
      input.autocomplete = "off";
      input.style.cssText =
        "width:360px;max-width:100%;height:36px;padding:0 13px;border-radius:9px;border:1px solid rgba(212,175,55,0.34);background:rgba(15,18,24,0.88);color:var(--text-primary);font-size:13.5px;font-weight:700;letter-spacing:0.01em;outline:none;";

      input.addEventListener("focus", () => {
        input.style.borderColor = "rgba(212,175,55,0.72)";
      });
      input.addEventListener("blur", () => {
        input.style.borderColor = "rgba(212,175,55,0.34)";
      });
      input.addEventListener("input", () => {
        const trimmed = input.value.trim();
        state.customCaseName = trimmed;
        state.caseNameDirty = trimmed.length > 0;
        const displayName =
          trimmed || state.activeDossier?.title || "Ready for Counsel Scrutiny";
        titleEl.textContent = displayName;
        if (state.activeDossier) {
          state.activeDossier.title = displayName;
          state.activeDossier.caseName = displayName;
        }
        syncTopCaseHeader(
          state.activeDossier?.caseNumber || $("caseNumberText")?.textContent || "BRIEF READY",
          displayName
        );
      });

      box.appendChild(input);
      titleEl.insertAdjacentElement("beforebegin", box);
    }

    // 4) Subtle light parenthesized files line directly above Chamber Bundle Review
    const courtEl = $("caseCourtText");
    const metaRow = courtEl?.closest(".case-meta-row");
    if (courtEl && !$("lawyerCaseFilesHint")) {
      const filesHint = document.createElement("div");
      filesHint.id = "lawyerCaseFilesHint";
      filesHint.className = "font-mono";
      filesHint.style.cssText =
        "display:none;width:100%;flex-basis:100%;font-size:11px;font-weight:400;line-height:1.35;color:rgba(255,255,255,0.42);letter-spacing:0.01em;margin-bottom:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";

      if (metaRow) {
        metaRow.style.flexWrap = "wrap";
        metaRow.insertAdjacentElement("beforebegin", filesHint);
      } else {
        courtEl.insertAdjacentElement("beforebegin", filesHint);
      }
      syncCaseFilesHint();
    }
  }

  function stageUploadedFiles(files) {
    const incoming = Array.from(files || []).filter((f) => {
      const name = (f.name || "").toLowerCase();
      return name.endsWith(".pdf") || name.endsWith(".txt");
    });

    if (!incoming.length) {
      showToast("Please select PDF or TXT case files.", "warn");
      return;
    }

    const byKey = new Map(state.stagedFiles.map((f) => [`${f.name}:${f.size}`, f]));
    for (const f of incoming) {
      byKey.set(`${f.name}:${f.size}`, f);
    }
    state.stagedFiles = Array.from(byKey.values());
    renderStagedFiles();
    syncCaseFilesHint();
  }

  function removeStagedFile(index) {
    state.stagedFiles.splice(index, 1);
    renderStagedFiles();
    syncCaseFilesHint();
  }

  function clearStagedFilesOnly() {
    state.stagedFiles = [];
    const fileInput = $("pdfFileInput") || document.querySelector('input[type="file"]');
    if (fileInput) fileInput.value = "";
    renderStagedFiles();
    syncCaseFilesHint();
    showToast("Cleared staged files.", "info");
  }

  function renderStagedFiles() {
    const list = $("stagedFilesList");
    if (!list) return;
    list.innerHTML = "";

    state.stagedFiles.forEach((file, idx) => {
      const row = document.createElement("div");
      row.className = "staged-item";
      row.style.display = "flex";
      row.style.alignItems = "center";
      row.style.justifyContent = "space-between";
      row.style.gap = "8px";

      const meta = document.createElement("div");
      meta.className = "staged-item-meta";
      meta.style.display = "flex";
      meta.style.alignItems = "baseline";
      meta.style.gap = "8px";
      meta.style.minWidth = "0";
      meta.style.flex = "1";
      meta.innerHTML = `
        <span class="staged-name" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(file.name)}</span>
        <span class="staged-size font-mono" style="flex-shrink:0;">${formatBytes(file.size)}</span>
      `;

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "staged-remove";
      removeBtn.style.flexShrink = "0";
      removeBtn.setAttribute("aria-label", `Remove ${file.name}`);
      removeBtn.textContent = "×";
      removeBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        removeStagedFile(idx);
      });

      row.appendChild(meta);
      row.appendChild(removeBtn);
      list.appendChild(row);
    });
  }

  function bindUploadDropzone() {
    const dropzone = $("pdfDropzone") || document.querySelector(".dropzone");
    const fileInput = $("pdfFileInput") || document.querySelector('input[type="file"]');
    if (!dropzone || !fileInput) return;

    if (!dropzone.dataset.boundClick) {
      dropzone.dataset.boundClick = "1";

      dropzone.addEventListener("click", (e) => {
        if (e.target.closest("button, .staged-remove, [data-remove-file]")) return;
        fileInput.value = "";
        fileInput.click();
      });

      dropzone.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          fileInput.value = "";
          fileInput.click();
        }
      });
    }

    if (!fileInput.dataset.boundChange) {
      fileInput.dataset.boundChange = "1";
      fileInput.addEventListener("change", () => {
        if (fileInput.files && fileInput.files.length) {
          stageUploadedFiles(fileInput.files);
        }
      });
    }

    if (!dropzone.dataset.boundDrag) {
      dropzone.dataset.boundDrag = "1";
      ["dragenter", "dragover"].forEach((evt) => {
        dropzone.addEventListener(evt, (e) => {
          e.preventDefault();
          e.stopPropagation();
          dropzone.classList.add("dragover", "is-dragover");
        });
      });
      ["dragleave", "drop"].forEach((evt) => {
        dropzone.addEventListener(evt, (e) => {
          e.preventDefault();
          e.stopPropagation();
          dropzone.classList.remove("dragover", "is-dragover");
          if (evt === "drop" && e.dataTransfer?.files?.length) {
            stageUploadedFiles(e.dataTransfer.files);
          }
        });
      });
    }
  }

  async function checkBackendHealth() {
    const statusEl = $("backendStatusText");
    const originLabel = window.location.origin || "same-origin";
    try {
      const res = await fetch(`${API_BASE}/health`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (statusEl) {
        statusEl.textContent = `API Online · ${originLabel} (${data.engine || "fastapi"})`;
        statusEl.classList.add("is-online");
        statusEl.classList.remove("is-offline");
      }
    } catch {
      if (statusEl) {
        statusEl.textContent = `API Offline · ${originLabel}`;
        statusEl.classList.add("is-offline");
        statusEl.classList.remove("is-online");
      }
    }
  }

  async function analyzeBundle() {
    if (!state.stagedFiles.length) {
      showToast("Stage at least one PDF or TXT file first.", "warn");
      return;
    }

    const formData = new FormData();
    state.stagedFiles.forEach((file) => formData.append("files", file, file.name));
    formData.append("piiShieldEnabled", String(state.piiShieldEnabled));

    setLoading(true, `Analyzing ${state.stagedFiles.length} case file(s)…`);
    try {
      const res = await fetch(`${API_BASE}/api/analyze`, {
        method: "POST",
        body: formData,
      });
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Analyze failed (${res.status}): ${errText.slice(0, 180)}`);
      }
      const dossier = await res.json();
      // Drop stale ID from any previously loaded case
      delete dossier.id;

      const typedName = ($("lawyerCaseNameInput")?.value || "").trim();
      const derivedName = deriveTitleFromFiles(state.stagedFiles);
      const chosenTitle =
        state.caseNameDirty && typedName
          ? typedName
          : dossier.caseName || dossier.title || derivedName || "Analyzed Bundle";

      dossier.title = chosenTitle;
      dossier.caseName = chosenTitle;
      setCaseNameField(chosenTitle, { markDirty: false });

      hydrateDossier(dossier);
      showToast("Bundle analysis complete.", "success");
    } catch (err) {
      showToast(err.message || "Failed to fetch", "error");
    } finally {
      setLoading(false);
    }
  }

  function normalizePages(dossier) {
    if (Array.isArray(dossier?.pages) && dossier.pages.length) return dossier.pages;
    const events = Array.isArray(dossier?.chronology) ? dossier.chronology : [];
    return events.map((ev, idx) => ({
      docName: ev.docName || ev.source || "Bundle",
      page: ev.page || idx + 1,
      script: ev.script || "English",
      section: ev.section || ev.title || "Extracted Entry",
      excerpt: ev.excerpt || ev.summary || ev.detail || "",
      tamilText: ev.tamilText || "",
    }));
  }

  function clearWorkspaceContentOnly() {
    closeEvidenceDrawer();
    state.activeDossier = null;
    state.drawerPages = [];
    state.drawerIndex = 0;
    setCaseNameField("", { markDirty: false });

    const defaultTitle = "Ready for Counsel Scrutiny";
    syncTopCaseHeader("BRIEF READY", defaultTitle);

    if ($("caseNumberText")) $("caseNumberText").textContent = "BRIEF READY";
    if ($("caseCrimeText")) $("caseCrimeText").textContent = "Awaiting Upload";
    if ($("casePosturePill")) $("casePosturePill").textContent = "Ready";
    if ($("caseDossierPill")) $("caseDossierPill").textContent = "Bundle";
    if ($("caseTitleText")) $("caseTitleText").textContent = defaultTitle;
    if ($("caseCourtText")) {
      $("caseCourtText").textContent = "FIRs, witness statements, medical memos & statutory cutoff audit";
    }
    if ($("caseOffenseDateText")) $("caseOffenseDateText").textContent = "";
    if ($("caseBundleMeta")) $("caseBundleMeta").textContent = "0 files · 0 pages";
    syncCaseFilesHint(null);

    if ($("tabCountChronology")) $("tabCountChronology").textContent = "0";
    if ($("tabCountStatutory")) $("tabCountStatutory").textContent = "0";
    if ($("tabCountPii")) $("tabCountPii").textContent = "0";

    if ($("kpiPagesValue")) $("kpiPagesValue").textContent = "0";
    if ($("kpiPagesFoot")) $("kpiPagesFoot").textContent = "No files uploaded";
    if ($("kpiContradictionsValue")) $("kpiContradictionsValue").textContent = "0";
    if ($("kpiContradictionsFoot")) $("kpiContradictionsFoot").textContent = "Cross-document deltas";
    if ($("kpiCutoffValue")) $("kpiCutoffValue").textContent = "No Bundle";
    if ($("kpiCutoffFoot")) $("kpiCutoffFoot").textContent = "Upload case files for July 1, 2024 audit";

    if ($("execSummaryText")) {
      $("execSummaryText").textContent =
        "No bundle analyzed yet. Upload PDF or TXT case files on the left to generate the brief.";
    }
    if ($("execHighlightsList")) $("execHighlightsList").innerHTML = "";
    if ($("entitiesContainer")) {
      $("entitiesContainer").innerHTML = `<div class="empty-note">No entities extracted yet.</div>`;
    }
    if ($("contradictionsList")) {
      $("contradictionsList").innerHTML = `<div class="empty-note">No contradictions to display.</div>`;
    }
    if ($("chronologyTimeline")) {
      $("chronologyTimeline").innerHTML = `<div class="empty-note">No chronology events available.</div>`;
    }
    if ($("statutoryChecksGrid")) {
      $("statutoryChecksGrid").innerHTML = `<div class="empty-note">No statutory checks run yet.</div>`;
    }
    if ($("statutorySummaryPill")) $("statutorySummaryPill").textContent = "No Bundle";
    if ($("statutorySummaryText")) {
      $("statutorySummaryText").textContent = "Upload case files to verify IPC / BNS applicability.";
    }
    if ($("bnss531CalloutText")) {
      $("bnss531CalloutText").textContent =
        "Under BNSS §531, pending inquiries or trials commenced prior to July 1, 2024 follow transitional saving rules.";
    }

    renderPii({ total: 0, items: [], counts: {} });
    if ($("piiCountPhone")) $("piiCountPhone").textContent = "0";
    if ($("piiCountEmail")) $("piiCountEmail").textContent = "0";
    if ($("piiCountAadhaar")) $("piiCountAadhaar").textContent = "0";
    if ($("piiCountPan")) $("piiCountPan").textContent = "0";
    if ($("piiTotalNote")) $("piiTotalNote").textContent = "0 entities shielded";

    showToast("Cleared workspace and case name.", "info");
  }

  function hydrateDossier(dossier) {
    state.activeDossier = {
      ...dossier,
      pages: normalizePages(dossier),
      chronology: Array.isArray(dossier?.chronology) ? dossier.chronology : [],
      contradictions: Array.isArray(dossier?.contradictions) ? dossier.contradictions : [],
    };

    const d = state.activeDossier;
    const caseNum = d.caseNumber || d.case_number || "CASE-2027";
    const title = d.caseName || d.title || state.customCaseName || "Analyzed Bundle";
    d.title = title;
    d.caseName = title;
    setCaseNameField(title, { markDirty: false });

    syncTopCaseHeader(caseNum, title);
    syncCaseFilesHint(d);

    if ($("caseNumberText")) $("caseNumberText").textContent = caseNum;
    if ($("caseCrimeText")) $("caseCrimeText").textContent = d.crimeNumber || "Bundle Review";
    if ($("casePosturePill")) $("casePosturePill").textContent = d.posture || "Analyzed";
    if ($("caseDossierPill")) $("caseDossierPill").textContent = "Dossier";
    if ($("caseTitleText")) $("caseTitleText").textContent = title;
    if ($("caseCourtText")) $("caseCourtText").textContent = d.court || "Chamber Bundle Review";
    if ($("caseOffenseDateText")) {
      $("caseOffenseDateText").textContent = d.offenseDate ? `· Offense: ${d.offenseDate}` : "";
    }
    if ($("caseBundleMeta")) {
      $("caseBundleMeta").textContent = d.bundleMeta || `${d.pages.length} page(s)`;
    }

    const contradictions = d.contradictions;
    const chronology = d.chronology;
    const statutoryChecks = Array.isArray(d.statutory?.checks)
      ? d.statutory.checks
      : Array.isArray(d.statutory?.llmChecks)
        ? d.statutory.llmChecks
        : [];
    const piiItems = Array.isArray(d.pii?.items) ? d.pii.items : [];
    const piiCounts = d.pii?.counts || {};

    if ($("tabCountChronology")) $("tabCountChronology").textContent = String(chronology.length);
    if ($("tabCountStatutory")) $("tabCountStatutory").textContent = String(statutoryChecks.length);
    if ($("tabCountPii")) $("tabCountPii").textContent = String(d.pii?.total ?? piiItems.length);

    if ($("kpiPagesValue")) $("kpiPagesValue").textContent = String(d.pagesAnalyzed ?? d.pages.length);
    if ($("kpiPagesFoot")) $("kpiPagesFoot").textContent = d.bundleMeta || "Indexed";
    if ($("kpiContradictionsValue")) $("kpiContradictionsValue").textContent = String(contradictions.length);
    if ($("kpiContradictionsFoot")) {
      $("kpiContradictionsFoot").textContent = `${contradictions.length} conflict alert(s)`;
    }
    if ($("kpiCutoffValue")) $("kpiCutoffValue").textContent = d.cutoffStatus || "Ready";
    if ($("kpiCutoffFoot")) {
      $("kpiCutoffFoot").textContent = d.offenseDate ? `Offense ${d.offenseDate}` : "vs. July 1, 2024";
    }

    if ($("execSummaryText")) {
      $("execSummaryText").textContent = d.execSummary || "Analysis completed.";
    }
    const highlightsList = $("execHighlightsList");
    if (highlightsList) {
      highlightsList.innerHTML = "";
      (d.highlights || []).forEach((h) => {
        const li = document.createElement("li");
        li.textContent = h;
        highlightsList.appendChild(li);
      });
    }

    const entitiesEl = $("entitiesContainer");
    if (entitiesEl) {
      entitiesEl.innerHTML = "";
      const groups = d.entities && typeof d.entities === "object" ? Object.entries(d.entities) : [];
      if (!groups.length) {
        entitiesEl.innerHTML = `<div class="empty-note">No entities extracted.</div>`;
      } else {
        groups.forEach(([groupName, vals]) => {
          const box = document.createElement("div");
          box.className = "entity-group";
          const items = Array.isArray(vals) ? vals : [String(vals)];
          box.innerHTML = `
            <div class="entity-group-title">${escapeHtml(groupName)}</div>
            <div class="entity-tags">${items.map((v) => `<span class="entity-tag">${escapeHtml(v)}</span>`).join("")}</div>
          `;
          entitiesEl.appendChild(box);
        });
      }
    }

    renderContradictions(contradictions);
    renderChronology();
    renderStatutory(d.statutory || {});
    renderPii(d.pii || { total: 0, items: [], counts: {} });

    if ($("piiCountPhone")) $("piiCountPhone").textContent = String(piiCounts.Phone ?? 0);
    if ($("piiCountEmail")) $("piiCountEmail").textContent = String(piiCounts.Email ?? 0);
    if ($("piiCountAadhaar")) $("piiCountAadhaar").textContent = String(piiCounts.Aadhaar ?? 0);
    if ($("piiCountPan")) $("piiCountPan").textContent = String(piiCounts.PAN ?? 0);
    if ($("piiTotalNote")) {
      $("piiTotalNote").textContent = `${d.pii?.total ?? piiItems.length} entities shielded`;
    }
  }

  function parseCitation(cit) {
    const str = String(cit || "");
    const match = str.match(/(.+?)\s+p\.?\s*(\d+)/i);
    if (match) return { docName: match[1].trim(), page: Number(match[2]) || 1 };
    return { docName: str.trim() || "Bundle", page: 1 };
  }

  function renderContradictions(items) {
    const list = $("contradictionsList");
    if (!list) return;
    list.innerHTML = "";

    if (!items.length) {
      list.innerHTML = `<div class="empty-note">No contradictions flagged in this bundle.</div>`;
      return;
    }

    items.forEach((c) => {
      const card = document.createElement("article");
      card.className = "contradiction-card";
      const citations = Array.isArray(c.citations) ? c.citations : [];
      card.innerHTML = `
        <div class="contradiction-top">
          <strong>${escapeHtml(c.title || "Discrepancy")}</strong>
          <span class="pill pill-crimson">${escapeHtml(c.severity || "medium")}</span>
        </div>
        <p class="contradiction-detail">${escapeHtml(c.detail || "")}</p>
        <div class="citation-row">
          ${citations
            .map((cit) => `<button type="button" class="cite-chip" data-cite="${escapeHtml(cit)}">${escapeHtml(cit)}</button>`)
            .join("")}
        </div>
      `;
      card.querySelectorAll(".cite-chip").forEach((btn) => {
        btn.addEventListener("click", () => {
          const parsed = parseCitation(btn.dataset.cite);
          openEvidenceDrawer(parsed.docName, parsed.page, c.detail || "");
        });
      });
      list.appendChild(card);
    });
  }

  function renderChronology() {
    const timeline = $("chronologyTimeline");
    if (!timeline || !state.activeDossier) return;

    const allEvents = state.activeDossier.chronology || [];
    const contradictions = state.activeDossier.contradictions || [];
    const contradictionText = JSON.stringify(contradictions).toLowerCase();

    const filtered = allEvents.filter((ev) => {
      if (state.chronoFilter === "all") return true;
      const type = String(ev.type || ev.category || "").toLowerCase();
      if (state.chronoFilter === "contradiction") {
        if (type.includes("contradict") || ev.isContradiction) return true;
        const doc = String(ev.docName || "").toLowerCase();
        return doc && contradictionText.includes(doc);
      }
      if (state.chronoFilter === "cutoff") {
        const blob = `${ev.title || ""} ${ev.summary || ""} ${ev.detail || ""} ${type}`.toLowerCase();
        return blob.includes("531") || blob.includes("cutoff") || blob.includes("bns") || blob.includes("ipc");
      }
      return true;
    });

    timeline.innerHTML = "";
    if (!filtered.length) {
      timeline.innerHTML = `<div class="empty-note">No chronology events available.</div>`;
      return;
    }

    filtered.forEach((ev) => {
      const docName = ev.docName || ev.source || "Bundle";
      const pageNum = Number(ev.page || 1);
      const row = document.createElement("div");
      row.className = "timeline-item";
      row.innerHTML = `
        <div class="timeline-time font-mono">${escapeHtml(ev.timestamp || ev.date || "Undated")}</div>
        <div class="timeline-body">
          <div class="timeline-title">${escapeHtml(ev.title || ev.summary || "Event")}</div>
          <div class="timeline-meta">${escapeHtml(docName)} · p.${pageNum}</div>
        </div>
        <button type="button" class="btn btn-sm inspect-btn">Inspect p.${pageNum}</button>
      `;
      row.querySelector(".inspect-btn")?.addEventListener("click", () => {
        openEvidenceDrawer(docName, pageNum, ev.excerpt || ev.summary || ev.detail || "");
      });
      timeline.appendChild(row);
    });
  }

  function renderStatutory(statutory) {
    if ($("statutorySummaryPill")) {
      $("statutorySummaryPill").textContent = statutory.status || "No Bundle";
    }
    if ($("statutorySummaryText")) {
      $("statutorySummaryText").textContent =
        statutory.summary || "Stage real PDF or text files from your folder and click Analyze Bundle.";
    }
    if ($("bnss531CalloutText")) {
      $("bnss531CalloutText").textContent =
        statutory.bnss531Note ||
        "Under BNSS §531, pending inquiries or trials commenced prior to July 1, 2024 follow transitional saving rules.";
    }

    const grid = $("statutoryChecksGrid");
    if (!grid) return;
    const checks = Array.isArray(statutory.checks)
      ? statutory.checks
      : Array.isArray(statutory.llmChecks)
        ? statutory.llmChecks
        : [];

    grid.innerHTML = "";
    if (!checks.length) {
      grid.innerHTML = `<div class="empty-note">No statutory citations detected yet.</div>`;
      return;
    }

    checks.forEach((chk) => {
      const card = document.createElement("div");
      card.className = "surface-card";
      card.innerHTML = `
        <div class="card-header">
          <strong>${escapeHtml(chk.code || chk.title || "Provision")}</strong>
          <span class="pill pill-gold">${escapeHtml(chk.status || "Check")}</span>
        </div>
        <p class="exec-brief-text">${escapeHtml(chk.note || chk.detail || "")}</p>
      `;
      grid.appendChild(card);
    });
  }

  function renderPii(pii) {
    const tbody = $("piiTableBody");
    const totalPill = $("piiTableTotalPill");
    const items = Array.isArray(pii.items) ? pii.items : [];

    if (totalPill) {
      totalPill.textContent = `${pii.total ?? items.length} Entities Masked`;
    }
    if (!tbody) return;

    const q = state.piiSearch.trim().toLowerCase();
    const filtered = items.filter((item) => {
      const cat = String(item.category || "");
      if (state.piiFilter !== "all" && cat.toLowerCase() !== state.piiFilter.toLowerCase()) {
        return false;
      }
      if (!q) return true;
      return `${cat} ${item.value || ""} ${item.role || ""} ${item.source || ""}`.toLowerCase().includes(q);
    });

    tbody.innerHTML = "";
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="5" class="empty-note">No PII entries found.</td></tr>`;
      return;
    }

    filtered.forEach((item) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${escapeHtml(item.category || "PII")}</td>
        <td class="font-mono">${escapeHtml(item.maskedValue || item.value || "REDACTED")}</td>
        <td>${escapeHtml(item.role || "—")}</td>
        <td>${escapeHtml(item.confidence || "High")}</td>
        <td>${escapeHtml(item.source || "—")}</td>
      `;
      tbody.appendChild(tr);
    });
  }

  function openEvidenceDrawer(docName, pageNum = 1, fallbackText = "") {
    const pages = state.activeDossier?.pages || [];
    state.drawerPages = pages.length
      ? pages
      : [{ docName: docName || "Bundle", page: Number(pageNum) || 1, excerpt: fallbackText }];

    const normDoc = String(docName || "").trim().toLowerCase();
    const targetPage = Number(pageNum) || 1;

    let idx = state.drawerPages.findIndex(
      (p) =>
        String(p.docName || "").trim().toLowerCase() === normDoc &&
        Number(p.page || 1) === targetPage
    );
    if (idx === -1 && normDoc) {
      idx = state.drawerPages.findIndex((p) =>
        String(p.docName || "").trim().toLowerCase().includes(normDoc)
      );
    }
    state.drawerIndex = idx >= 0 ? idx : 0;

    renderDrawerPage(fallbackText);

    $("drawerBackdrop")?.classList.add("is-open");
    $("evidenceDrawer")?.classList.add("is-open");
    $("evidenceDrawer")?.setAttribute("aria-hidden", "false");
  }

  function renderDrawerPage(fallbackText = "") {
    const pageObj = state.drawerPages[state.drawerIndex] || {};
    const docName = pageObj.docName || "Document";
    const pageNum = Number(pageObj.page || state.drawerIndex + 1);
    const excerpt =
      pageObj.excerpt || pageObj.text || fallbackText || "No source snippet stored for this citation.";

    if ($("drawerTitle")) $("drawerTitle").textContent = `${docName} · p.${pageNum}`;
    if ($("drawerDocName")) $("drawerDocName").textContent = docName;
    if ($("drawerScriptMeta")) $("drawerScriptMeta").textContent = pageObj.script || "English / OCR";
    if ($("drawerSectionName")) $("drawerSectionName").textContent = pageObj.section || "Extracted Page";
    if ($("drawerPageBadge")) $("drawerPageBadge").textContent = `Page ${pageNum}`;
    if ($("drawerExcerptText")) $("drawerExcerptText").textContent = excerpt;

    const tamilBlock = $("drawerTamilBlock");
    if (tamilBlock) {
      if (pageObj.tamilText) {
        tamilBlock.style.display = "";
        if ($("drawerTamilText")) $("drawerTamilText").textContent = pageObj.tamilText;
      } else {
        tamilBlock.style.display = "none";
      }
    }

    if ($("drawerPageIndicator")) {
      $("drawerPageIndicator").textContent = `${state.drawerIndex + 1} / ${state.drawerPages.length}`;
    }
  }

  function closeEvidenceDrawer() {
    $("drawerBackdrop")?.classList.remove("is-open");
    $("evidenceDrawer")?.classList.remove("is-open");
    $("evidenceDrawer")?.setAttribute("aria-hidden", "true");
  }

  function buildBriefText() {
    const d = state.activeDossier;
    if (!d) return "No dossier analyzed yet.";

    const rawCitations = [];
    (d.contradictions || []).forEach((c) => {
      (c.citations || []).forEach((cit) => rawCitations.push(String(cit).trim()));
    });
    const uniqueCitations = Array.from(new Set(rawCitations.filter(Boolean)));
    const duplicatesCount = Math.max(0, rawCitations.length - uniqueCitations.length);

    if ($("briefDedupBadge")) {
      $("briefDedupBadge").textContent = `${duplicatesCount} duplicate citations detected`;
    }
    if ($("briefMaskModeNote")) {
      $("briefMaskModeNote").textContent = state.piiShieldEnabled
        ? "PII Shield: Active (masked)"
        : "PII Shield: Paused (raw)";
    }

    const lines = [
      `CROSS-EXAMINE BRIEF — ${d.caseNumber || "CASE"}`,
      `Case Name: ${d.caseName || d.title || ""}`,
      `Offense Date: ${d.offenseDate || "Undated"} | Cutoff Status: ${d.cutoffStatus || "Ready"}`,
      `Bundle: ${d.bundleMeta || `${(d.pages || []).length} page(s)`}`,
      "",
      "EXECUTIVE SUMMARY",
      d.execSummary || "",
      "",
      "HIGHLIGHTS",
      ...(d.highlights || []).map((h) => `- ${h}`),
      "",
      "CONTRADICTIONS",
      ...(d.contradictions || []).map(
        (c, i) =>
          `${i + 1}. [${c.severity || "medium"}] ${c.title}: ${c.detail} (${Array.from(new Set(c.citations || [])).join(", ")})`
      ),
      "",
      "NORMALIZED CITATIONS",
      ...(uniqueCitations.length ? uniqueCitations.map((c) => `- ${c}`) : ["- None"]),
    ];
    return lines.join("\n");
  }

  function downloadBriefFile() {
    if (!state.activeDossier) {
      showToast("Analyze a bundle before exporting.", "warn");
      return;
    }
    const text = buildBriefText();
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeCase = String(state.activeDossier?.caseNumber || "brief").replace(/[^\w.-]+/g, "_");
    a.href = url;
    a.download = `${safeCase}_brief.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Brief exported (.txt).", "success");
  }

  function openModal(id) {
    const el = $(id);
    if (!el) return;
    el.classList.add("is-open");
    el.setAttribute("aria-hidden", "false");
  }

  function closeModal(id) {
    const el = $(id);
    if (!el) return;
    el.classList.remove("is-open");
    el.setAttribute("aria-hidden", "true");
  }

  function parseLibraryPayload(item) {
    if (!item || typeof item !== "object") return {};
    const raw = item.dossier ?? item.payload ?? item.data ?? item;
    if (typeof raw === "string") {
      try {
        return JSON.parse(raw);
      } catch {
        return item;
      }
    }
    return raw;
  }

  function getLibraryItemId(item, payload) {
    return item?.id ?? item?.case_id ?? item?.caseId ?? payload?.id ?? null;
  }

  async function refreshLibrary() {
    try {
      const res = await fetch(`${API_BASE}/api/library`, { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      const list = Array.isArray(data)
        ? data
        : Array.isArray(data?.items)
          ? data.items
          : Array.isArray(data?.cases)
            ? data.cases
            : [];
      state.libraryItems = list;
      if ($("libraryCountBadge")) {
        $("libraryCountBadge").textContent = String(list.length);
      }
      if ($("libraryModal")?.classList.contains("is-open")) {
        renderLibraryGrid();
      }
    } catch {
      // Ignore offline refresh errors
    }
  }

  async function deleteLibraryCase(item, payload) {
    const id = getLibraryItemId(item, payload);
    const caseNum = item?.caseNumber || item?.case_number || payload?.caseNumber || "CASE";
    if (!id) {
      showToast("Missing case ID; cannot delete.", "warn");
      return;
    }

    try {
      let res = await fetch(`${API_BASE}/api/library/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (res.status === 404 || res.status === 405) {
        res = await fetch(`${API_BASE}/api/library?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
      }
      if (!res.ok) {
        throw new Error(`Delete failed (${res.status})`);
      }
      state.libraryItems = state.libraryItems.filter(
        (entry) => getLibraryItemId(entry, parseLibraryPayload(entry)) !== id
      );
      if ($("libraryCountBadge")) {
        $("libraryCountBadge").textContent = String(state.libraryItems.length);
      }
      renderLibraryGrid();
      showToast(`Deleted ${caseNum} from library.`, "success");
    } catch (err) {
      showToast(err.message || "Could not delete case.", "error");
    }
  }

  function renderLibraryGrid() {
    const grid = $("libraryGrid");
    if (!grid) return;
    const q = ($("librarySearchInput")?.value || "").trim().toLowerCase();

    const items = state.libraryItems.filter((item) => {
      const payload = parseLibraryPayload(item);
      const caseNum = item.caseNumber || item.case_number || payload.caseNumber || "";
      const caseName = item.caseName || payload.caseName || item.title || payload.title || "";
      const court = item.court || payload.court || "";
      if (!q) return true;
      return `${caseNum} ${caseName} ${court}`.toLowerCase().includes(q);
    });

    grid.innerHTML = "";
    if (!items.length) {
      grid.innerHTML = `<div class="empty-note">No saved dossiers match.</div>`;
      return;
    }

    items.forEach((item) => {
      const payload = parseLibraryPayload(item);
      const caseNum = item.caseNumber || item.case_number || payload.caseNumber || "CASE";
      const caseName = item.caseName || payload.caseName || item.title || payload.title || "Saved Case";
      const meta = payload.bundleMeta || item.bundleMeta || item.bundle_meta || "";

      const card = document.createElement("div");
      card.className = "library-card";
      card.style.cssText = "display:flex;flex-direction:column;gap:5px;";
      card.innerHTML = `
        <div class="font-mono" style="font-size:12px;color:var(--gold,#d4af37);">${escapeHtml(caseNum)}</div>
        <strong style="font-size:15px;font-weight:700;line-height:1.3;color:var(--text-primary);">${escapeHtml(caseName)}</strong>
        <div class="card-kicker" style="font-size:11px;color:var(--text-muted);line-height:1.35;">${escapeHtml(meta)}</div>
        <div class="library-card-actions" style="display:flex;align-items:center;gap:8px;margin-top:8px;">
          <button type="button" class="btn btn-sm btn-gold-soft load-case-btn">Load Dossier</button>
          <button type="button" class="btn btn-sm delete-case-btn" style="border:1px solid rgba(239,68,68,0.35);color:#fca5a5;background:rgba(239,68,68,0.1);">Delete</button>
        </div>
      `;
      card.querySelector(".load-case-btn")?.addEventListener("click", () => {
        const restored = { ...payload, title: caseName, caseName };
        setCaseNameField(caseName, { markDirty: true });
        hydrateDossier(restored);
        closeModal("libraryModal");
        showToast("Dossier loaded.", "success");
      });
      card.querySelector(".delete-case-btn")?.addEventListener("click", (e) => {
        e.stopPropagation();
        deleteLibraryCase(item, payload);
      });
      grid.appendChild(card);
    });
  }

  async function saveCurrentCase() {
    if (state.isSavingCase) return;

    const chosenName = getActiveCaseName();
    setCaseNameField(chosenName, { markDirty: true });

    const base = state.activeDossier || {
      caseNumber: $("caseNumberText")?.textContent || "CASE-2027",
      title: chosenName,
      caseName: chosenName,
      bundleMeta: $("caseBundleMeta")?.textContent || "0 files · 0 pages",
      pages: [],
      chronology: [],
      contradictions: [],
    };

    const dossierToSave = {
      ...base,
      title: chosenName,
      caseName: chosenName,
    };

    const body = {
      ...dossierToSave,
      case_number: dossierToSave.caseNumber,
      case_name: chosenName,
      bundle_meta: dossierToSave.bundleMeta,
      dossier: dossierToSave,
    };

    state.isSavingCase = true;
    const saveBtn = $("saveCaseBtn");
    if (saveBtn) saveBtn.disabled = true;

    try {
      const res = await fetch(`${API_BASE}/api/library`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`Save failed (${res.status})`);
      const savedJson = await res.json().catch(() => ({}));
      const savedRecord = savedJson?.saved || savedJson;
      if (savedRecord?.id) {
        state.activeDossier = { ...dossierToSave, id: savedRecord.id };
      }
      await refreshLibrary();
      showToast(`Saved "${chosenName}" to Case Library.`, "success");
    } catch (err) {
      showToast(err.message || "Could not save case.", "error");
    } finally {
      state.isSavingCase = false;
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  function initTabs() {
    document.querySelectorAll('.tab-btn[role="tab"]').forEach((btn) => {
      btn.addEventListener("click", () => {
        const tab = btn.dataset.tab;
        document.querySelectorAll('.tab-btn[role="tab"]').forEach((b) => {
          const active = b === btn;
          b.classList.toggle("is-active", active);
          b.setAttribute("aria-selected", String(active));
        });
        document.querySelectorAll(".tab-panel").forEach((panel) => {
          panel.classList.toggle("is-active", panel.id === `panel-${tab}`);
        });
      });
    });

    document.querySelectorAll("[data-chrono-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.chronoFilter = btn.dataset.chronoFilter || "all";
        document.querySelectorAll("[data-chrono-filter]").forEach((b) => b.classList.toggle("is-active", b === btn));
        renderChronology();
      });
    });

    document.querySelectorAll("[data-pii-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.piiFilter = btn.dataset.piiFilter || "all";
        document.querySelectorAll("[data-pii-filter]").forEach((b) => b.classList.toggle("is-active", b === btn));
        renderPii(state.activeDossier?.pii || { total: 0, items: [], counts: {} });
      });
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    ensureScopedControls();
    bindUploadDropzone();
    initTabs();

    $("analyzeBtn")?.addEventListener("click", analyzeBundle);
    $("clearFilesBtn")?.addEventListener("click", clearStagedFilesOnly);
    $("clearWorkspaceBtn")?.addEventListener("click", clearWorkspaceContentOnly);
    $("saveCaseBtn")?.addEventListener("click", saveCurrentCase);
    $("saveCurrentFromLibraryBtn")?.addEventListener("click", saveCurrentCase);
    $("exportBriefBtn")?.addEventListener("click", downloadBriefFile);

    $("openLibraryBtn")?.addEventListener("click", async () => {
      await refreshLibrary();
      renderLibraryGrid();
      openModal("libraryModal");
    });
    $("librarySearchInput")?.addEventListener("input", renderLibraryGrid);

    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
    });

    $("closeDrawerBtn")?.addEventListener("click", closeEvidenceDrawer);
    $("drawerBackdrop")?.addEventListener("click", closeEvidenceDrawer);
    $("drawerPrevPageBtn")?.addEventListener("click", () => {
      if (state.drawerIndex > 0) {
        state.drawerIndex -= 1;
        renderDrawerPage();
      }
    });
    $("drawerNextPageBtn")?.addEventListener("click", () => {
      if (state.drawerIndex < state.drawerPages.length - 1) {
        state.drawerIndex += 1;
        renderDrawerPage();
      }
    });
    $("copyCitationBtn")?.addEventListener("click", () => {
      const p = state.drawerPages[state.drawerIndex];
      const cite = p ? `${p.docName} p.${p.page}` : "";
      navigator.clipboard?.writeText(cite);
      showToast(`Copied: ${cite}`, "info");
    });

    $("previewBriefInlineBtn")?.addEventListener("click", () => {
      if ($("briefPreviewPre")) $("briefPreviewPre").textContent = buildBriefText();
      openModal("briefModal");
    });
    $("copyBriefBtn")?.addEventListener("click", () => {
      navigator.clipboard?.writeText(buildBriefText());
      showToast("Brief copied.", "info");
    });
    $("downloadBriefBtn")?.addEventListener("click", downloadBriefFile);

    $("piiShieldToggle")?.addEventListener("click", (e) => {
      const btn = e.currentTarget;
      state.piiShieldEnabled = !state.piiShieldEnabled;
      btn.setAttribute("aria-checked", String(state.piiShieldEnabled));
      if ($("shieldStatusLabel")) {
        $("shieldStatusLabel").textContent = state.piiShieldEnabled
          ? "Active · Sensitive values masked"
          : "Paused · Raw display";
      }
    });
    $("jumpPiiTabBtn")?.addEventListener("click", () => {
      document.querySelector('.tab-btn[data-tab="pii"]')?.click();
    });

    $("piiSearchInput")?.addEventListener("input", (e) => {
      state.piiSearch = e.target.value || "";
      renderPii(state.activeDossier?.pii || { total: 0, items: [], counts: {} });
    });

    checkBackendHealth();
    refreshLibrary();
    setInterval(checkBackendHealth, 15000);
  });
})();