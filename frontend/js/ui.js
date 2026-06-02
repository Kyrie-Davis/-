(function () {
    let activeStep = 0;
    let prosePollTimer = null;

    /* ──────── 工具 ──────── */
    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => document.querySelectorAll(sel);
    const el = (tag, cls, html) => {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (html !== undefined) e.innerHTML = html;
        return e;
    };

    function toast(msg, type) {
        const t = el("div", "toast " + (type || ""), msg);
        document.body.appendChild(t);
        setTimeout(() => t.remove(), 3000);
    }

    function showLoading(container) {
        container.innerHTML = '<div class="loading"><span class="spinner"></span>小查思考中…</div>';
    }

    function hideAllPanels() {
        $$(".step-panel").forEach(p => p.classList.add("hidden"));
    }

    function showPanel(step) {
        hideAllPanels();
        const panel = $("#step" + step + "-panel") || $("#empty-state");
        if (panel) panel.classList.remove("hidden");
        activeStep = step;
        if (step === 4) startProsePoll(); else stopProsePoll();
    }

    /* ──────── 步骤导航更新 ──────── */
    function updateSidebar() {
        const proj = Workflow.current();
        const status = Workflow.getStepStatus();
        $$(".step-item").forEach(item => {
            const s = parseInt(item.dataset.step);
            item.classList.remove("active", "completed", "locked");
            if (s === activeStep) {
                item.classList.add("active");
            } else if (status[s - 1]) {
                item.classList.add("completed");
            } else if (!proj) {
                item.classList.add("locked");
            } else {
                let canClick = false;
                if (s === 1) canClick = true;
                else if (s === 2 && status[0]) canClick = true;
                else if (s > 2 && status[s - 2] && status[s - 2] !== undefined) canClick = true;
                if (!canClick) item.classList.add("locked");
            }
        });
    }

    function updateFooter() {
        const proj = Workflow.current();
        const prevBtn = $("#btn-prev-step");
        const nextBtn = $("#btn-next-step");
        const indicator = $("#current-step-indicator");
        const statusText = $("#status-text");

        if (!proj) {
            prevBtn.disabled = true;
            nextBtn.disabled = true;
            indicator.textContent = "";
            statusText.textContent = "💡 选择或新建项目开始";
            return;
        }

        const canAccess = Workflow.getStepStatus();
        indicator.textContent = `步骤 ${activeStep}/5`;
        prevBtn.disabled = activeStep <= 1;
        nextBtn.disabled = activeStep >= 5 || !canAccess[activeStep];

        const hints = {
            1: "📤 上传文献 PDF，让小查拆解骨架",
            2: "🔧 挑选融合文献骨架，形成你的论文大纲",
            3: "💡 小查为每个段落填充关键论点",
            4: "✅ 逐段审核 Keypoints，通过或删改",
            5: "🚀 每个段落独立窗口生成完整正文",
            6: "📝 最后润色、核实引用、导出论文",
        };
        statusText.textContent = hints[activeStep] || "";
    }

    /* ──────── 加载项目 ──────── */
    function loadProject(pid) {
        Workflow.load(pid);
        const proj = Workflow.current();
        const step = proj ? proj.currentStep : 1;
        $("#app-header h1").textContent = proj ? "🖋️ " + proj.name : "🖋️ 课程论文水文流水线";
        const delBtn = $("#btn-delete-project");
        if (delBtn) delBtn.style.display = proj ? "" : "none";
        showPanel(step);
        renderCurrentStep();
        updateSidebar();
        updateFooter();
    }

    /* ──────── 项目选择器 ──────── */
    function refreshProjectSelector() {
        const sel = $("#project-selector");
        sel.innerHTML = '<option value="">-- 选择项目 --</option>';
        const projects = Object.values(Storage.getAll()).sort(
            (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
        );
        projects.forEach(p => {
            const opt = document.createElement("option");
            opt.value = p.id;
            opt.textContent = p.name;
            sel.appendChild(opt);
        });
    }

    /* ──────── 各步骤渲染 ──────── */
    function renderCurrentStep() {
        const proj = Workflow.current();
        if (!proj) return;

        switch (activeStep) {
            case 1: renderStep1(); break;
            case 2: renderStep2(); break;
            case 3: renderStep3(); break;
            case 4: renderStep4(); break;
            case 5: renderStep5(); break;
        }
    }

    function renderStep1() {
        const proj = Workflow.current();
        const list = $("#literature-list");
        list.innerHTML = "";
        proj.literature.forEach(lit => {
            const card = el("div", "lit-card");
            const nameEl = el("div", "lit-name", lit.filename);
            const metaEl = el("div", "lit-meta",
                (lit.text ? `约 ${lit.text.length} 字` : "无文本")
                + (lit.skeleton ? " · 已拆骨架 ✓" : ""));
            const info = el("div", "lit-info");
            info.appendChild(nameEl);
            info.appendChild(metaEl);
            const actions = el("div", "lit-actions");
            const delBtn = el("button", "btn btn-sm btn-outline", "删除");
            delBtn.onclick = () => {
                Workflow.removeLiterature(lit.id);
                renderStep1();
                updateStep1Button();
            };
            actions.appendChild(delBtn);
            card.appendChild(info);
            card.appendChild(actions);
            list.appendChild(card);
        });
        updateStep1Button();
    }

    function updateStep1Button() {
        const proj = Workflow.current();
        const btn = $("#btn-step1-analyze");
        btn.disabled = !proj || !proj.literature.some(l => l.text && !l.skeleton);
    }

    function parseArticleSections(skeleton) {
        const articleMatch = skeleton.match(/【文章骨架】\s*([\s\S]*?)(?=【段落骨架】|$)/);
        const paraMatch = skeleton.match(/【段落骨架】\s*([\s\S]*)/);
        if (!articleMatch) return [];
        const articleLines = articleMatch[1].split("\n").filter(l => l.trim());
        const paraText = paraMatch ? paraMatch[1] : "";
        const sections = [];
        articleLines.forEach(line => {
            const m = line.match(/^(\d+)\.\s+(.+)/);
            if (!m) return;
            const num = m[1];
            const title = m[2].trim();
            const paraRx = new RegExp("^" + num + "\\.\\s[\\s\\S]*?(?=^\\d+\\.\\s|\\Z)", "m");
            const paraBlock = paraText.match(paraRx);
            sections.push({
                number: num,
                title: title,
                paraSkeleton: paraBlock ? paraBlock[0].trim() : title,
            });
        });
        return sections;
    }

    function rebuildMergedFromCheckboxes() {
        const proj = Workflow.current();
        const hasSkeleton = proj.literature.filter(l => l.skeleton);
        const savedSel = Workflow.getArticleSelection();
        const ordered = Object.entries(savedSel)
            .filter(([, v]) => v)
            .sort(([, a], [, b]) => (typeof a === "number" ? a : 0) - (typeof b === "number" ? b : 0));
        const parts = [];
        const paraMap = {};
        const refParts = [];
        let seq = 0;
        let refSeq = 0;
        ordered.forEach(([key]) => {
            if (key.startsWith("ref_")) {
                // 参考文献条目：ref_<litIdx>_<refIdx>
                const parts2 = key.split("_");
                const litIdx = parseInt(parts2[1]);
                const refIdx = parseInt(parts2[2]);
                const lit = hasSkeleton[litIdx];
                if (!lit || !lit.references) return;
                const refText = lit.references[refIdx];
                if (!refText) return;
                refSeq++;
                refParts.push("[" + refSeq + "] " + refText);
                return;
            }
            const [litIdx, num] = key.split("_");
            const lit = hasSkeleton[parseInt(litIdx)];
            if (!lit) return;
            const sections = parseArticleSections(lit.skeleton);
            const sec = sections.find(s => s.number === num);
            if (!sec) return;
            seq++;
            const newNum = String(seq);
            parts.push(newNum + ". " + sec.title);
            let renum = sec.paraSkeleton;
            renum = renum.replace(/^\d+\.\s/, newNum + ". ");
            const subRx = new RegExp("^(\\s*)" + num + "\\.(\\d+)", "gm");
            renum = renum.replace(subRx, "$1" + newNum + ".$2");
            paraMap["sec_" + (seq - 1)] = renum;
        });
        let mergedText = parts.join("\n");
        if (refParts.length > 0) {
            mergedText += "\n\n参考文献\n" + refParts.join("\n");
        }
        if (mergedText.trim()) {
            Workflow.setMergedSkeleton(mergedText);
            Workflow.setBulkKeypoints(paraMap);
        } else {
            Workflow.setMergedSkeleton("");
        }
        return mergedText;
    }

    function renderStep2() {
        const proj = Workflow.current();
        const pool = $("#step2-literature-skeletons");
        pool.innerHTML = "";
        const labels = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
        const hasSkeleton = proj.literature.filter(l => l.skeleton);
        const savedSel = Workflow.getArticleSelection();

        hasSkeleton.forEach((lit, idx) => {
            const sections = parseArticleSections(lit.skeleton);
            if (sections.length === 0) return;
            const card = el("div", "result-box skeleton-lit-card");
            card.innerHTML = "<h4>📄 文献" + labels[idx] + "：" + escapeHtml(lit.filename) + "</h4>"
                + "<div class='skeleton-check-grid'>"
                + "<div style='font-weight:600;margin-bottom:2px;color:var(--text-muted)'>文章架构选择卡</div>"
                + sections.map(sec => {
                    const key = idx + "_" + sec.number;
                    const checked = key in savedSel ? " checked" : "";
                    const cbId = "sel_" + key;
                    return "<label class='skeleton-check-item'><input type='checkbox' id='" + cbId
                        + "'" + checked + " onchange='window._onSkeletonCheck()'><span>"
                        + sec.number + ". " + escapeHtml(sec.title) + "</span></label>";
                }).join("")
                + "</div>"
                + (lit.references && lit.references.length > 0
                    ? "<div class='skeleton-check-grid' style='margin-top:8px;border-top:1px dashed var(--border);padding-top:8px'>"
                    + "<div style='font-weight:600;margin-bottom:2px;color:var(--text-muted)'>参考文献选择卡</div>"
                    + lit.references.map((ref, ri) => {
                        const refKey = "ref_" + idx + "_" + ri;
                        const checked = refKey in savedSel ? " checked" : "";
                        const refCbId = "sel_" + refKey;
                        const shortRef = ref.length > 60 ? ref.substring(0, 60) + "…" : ref;
                        return "<label class='skeleton-check-item'><input type='checkbox' id='" + refCbId
                            + "'" + checked + " onchange='window._onSkeletonCheck()'><span style='font-size:12px;color:#555'>"
                            + escapeHtml(shortRef) + "</span></label>";
                    }).join("")
                    + "</div>" : "");
            pool.appendChild(card);
        });

        function showMergedDisplay() {
            let text = Workflow.getMergedSkeletonText();
            const refs = Workflow.getMergedReferences();
            if (refs.length > 0) {
                text += "\n\n参考文献\n" + refs.join("\n");
            }
            $("#merged-skeleton").classList.remove("hidden");
            $("#merged-skeleton-display").innerHTML = "<pre>" + escapeHtml(text) + "</pre>";
            $("#merged-skeleton-editor").value = text;
        }

        if (proj.mergedSkeleton.length > 0) {
            showMergedDisplay();
        } else if (Object.keys(savedSel).length > 0) {
            rebuildMergedFromCheckboxes();
            if (proj.mergedSkeleton.length > 0) {
                showMergedDisplay();
            }
        } else {
            $("#merged-skeleton").classList.add("hidden");
        }
        updateConfirmButton();
    }

    window._onSkeletonCheck = function () {
        // 保存当前勾选状态及点击顺序
        const savedSel = Workflow.getArticleSelection();
        let maxOrder = 0;
        Object.values(savedSel).forEach(v => { if (typeof v === "number" && v > maxOrder) maxOrder = v; });
        document.querySelectorAll(".skeleton-check-item input[type='checkbox']").forEach(cb => {
            const key = cb.id.replace("sel_", "");
            if (cb.checked) {
                if (!savedSel[key]) savedSel[key] = ++maxOrder;
            } else {
                delete savedSel[key];
            }
        });
        Workflow.saveArticleSelection(savedSel);

        const mergedText = rebuildMergedFromCheckboxes();
        if (mergedText.trim()) {
            let displayText = Workflow.getMergedSkeletonText();
            const refs = Workflow.getMergedReferences();
            if (refs.length > 0) displayText += "\n\n参考文献\n" + refs.join("\n");
            $("#merged-skeleton").classList.remove("hidden");
            $("#merged-skeleton-display").innerHTML = "<pre>" + escapeHtml(displayText) + "</pre>";
            $("#merged-skeleton-editor").value = displayText;
        } else {
            $("#merged-skeleton").classList.add("hidden");
        }
        updateConfirmButton();
    };

    function updateConfirmButton() {
        const proj = Workflow.current();
        const editorHasContent = $("#merged-skeleton-editor").value.trim().length > 0;
        $("#btn-step2-confirm").disabled = proj.mergedSkeleton.length === 0 && !editorHasContent;
    }

    function renderStep3() {
        const proj = Workflow.current();
        $("#step3-skeleton-preview").innerHTML =
            "<div class='result-box'><h3>📋 文章架构</h3><pre>"
            + escapeHtml(Workflow.getMergedSkeletonText())
            + "</pre></div>";

        const kpResult = $("#keypoints-result");
        if (Object.keys(proj.keypoints).length > 0) {
            kpResult.classList.remove("hidden");
            kpResult.innerHTML = "<h3>📝 段落骨架及叙事逻辑（确认 / 驳回 / 编辑）</h3>"
                + "<p style='font-size:13px;color:var(--text-muted)'>全部确认后即可进入下一步</p>";
            // 显示参考文献（可编辑）
            const refs = Workflow.getMergedReferences();
            if (refs.length > 0) {
                const refCard = el("div", "keypoint-card");
                refCard.innerHTML = "<h4>📚 参考文献</h4>"
                    + "<div class='kp-content' id='merged-refs-content' style='white-space:pre-wrap;font-size:13px;line-height:1.8;color:#555;margin:8px 0'>"
                    + refs.map(r => escapeHtml(r)).join("<br>") + "</div>";
                const refActions = el("div", "kp-actions");
                const editRefBtn = el("button", "btn btn-sm btn-outline", "✏️ 编辑参考文献");
                editRefBtn.onclick = () => {
                    const contentDiv = document.getElementById("merged-refs-content");
                    contentDiv.contentEditable = "true";
                    contentDiv.style.outline = "2px solid var(--primary)";
                    contentDiv.style.borderRadius = "4px";
                    contentDiv.style.padding = "8px";
                    contentDiv.style.background = "#fefce8";
                    contentDiv.focus();
                    refActions.innerHTML = "";
                    const saveBtn = el("button", "btn btn-sm btn-primary", "💾 保存");
                    saveBtn.onclick = () => {
                        const lines = contentDiv.innerText.split("\n").filter(l => l.trim());
                        proj.mergedReferences = lines;
                        Workflow.setMergedReferences(lines);
                        contentDiv.contentEditable = "false";
                        contentDiv.style.outline = "";
                        contentDiv.style.background = "";
                        contentDiv.style.padding = "";
                        renderStep3();
                        toast("参考文献已保存", "success");
                    };
                    const cancelBtn = el("button", "btn btn-sm btn-outline", "取消");
                    cancelBtn.onclick = () => { renderStep3(); };
                    refActions.appendChild(saveBtn);
                    refActions.appendChild(cancelBtn);
                };
                refActions.appendChild(editRefBtn);
                refCard.appendChild(refActions);
                kpResult.appendChild(refCard);
            }
            proj.mergedSkeleton.forEach(sec => {
                const kp = proj.keypoints[sec.id];
                if (!kp) return;
                const card = el("div", "keypoint-card");
                const statusBadge = kp.status === "approved"
                    ? '<span style="color:var(--success)">✓ 已确认</span>'
                    : kp.status === "rejected"
                        ? '<span style="color:var(--danger)">✗ 已驳回</span>'
                        : '<span style="color:var(--warning)">⏳ 待确认</span>';
                card.innerHTML =
                    "<h4>" + sec.number + " " + escapeHtml(sec.title) + " " + statusBadge + "</h4>"
                    + "<div class='kp-content' style='white-space:pre-wrap;font-size:14px;line-height:1.8;margin:8px 0'>"
                    + escapeHtml(kp.content) + "</div>";
                card.appendChild(buildKpActions(sec, kp));
                kpResult.appendChild(card);
            });
        } else {
            kpResult.classList.add("hidden");
        }
    }

    function buildKpActions(sec, kp) {
        const actions = el("div", "kp-actions");
        const approveBtn = el("button", "btn btn-sm btn-success", "✓ 确认");
        approveBtn.onclick = () => {
            Workflow.setKeypointStatus(sec.id, "approved");
            renderStep3();
            updateFooter();
        };
        const rejectBtn = el("button", "btn btn-sm btn-outline", "✗ 驳回");
        rejectBtn.onclick = () => {
            Workflow.setKeypointStatus(sec.id, "rejected");
            renderStep3();
            updateFooter();
        };
        const editBtn = el("button", "btn btn-sm btn-outline", "✏️ 编辑");
        editBtn.onclick = () => enterEditMode(sec);

        if (kp.status !== "approved") actions.appendChild(approveBtn);
        if (kp.status !== "rejected") actions.appendChild(rejectBtn);
        actions.appendChild(editBtn);
        return actions;
    }

    function enterEditMode(sec) {
        const proj = Workflow.current();
        const kp = proj.keypoints[sec.id];
        const cards = $$(".keypoint-card");
        for (const card of cards) {
            const h4 = card.querySelector("h4");
            if (h4 && h4.textContent.includes(sec.number + " ")) {
                const contentDiv = card.querySelector(".kp-content");
                const actionsDiv = card.querySelector(".kp-actions");

                contentDiv.contentEditable = "true";
                contentDiv.style.outline = "2px solid var(--primary)";
                contentDiv.style.borderRadius = "4px";
                contentDiv.style.padding = "8px";
                contentDiv.style.background = "#fefce8";
                contentDiv.focus();

                actionsDiv.innerHTML = "";
                const saveBtn = el("button", "btn btn-sm btn-primary", "💾 保存");
                saveBtn.onclick = () => {
                    const newContent = contentDiv.innerText.trim();
                    contentDiv.contentEditable = "false";
                    contentDiv.style.outline = "";
                    contentDiv.style.background = "";
                    contentDiv.style.padding = "";
                    Workflow.setKeypoints(sec.id, newContent);
                    renderStep3();
                    toast("已保存", "success");
                };
                const cancelBtn = el("button", "btn btn-sm btn-outline", "取消");
                cancelBtn.onclick = () => { renderStep3(); };
                actionsDiv.appendChild(saveBtn);
                actionsDiv.appendChild(cancelBtn);
                break;
            }
        }
    }

    function renderTemplateList() {
        const list = $("#template-list");
        if (!list) return;
        const templates = Workflow.getTemplates();
        if (templates.length === 0) {
            list.innerHTML = "暂无模板";
            return;
        }
        list.innerHTML = templates.map(t => {
            const ext = t.filename.split(".").pop().toUpperCase();
            return '<div class="template-item" style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--border)">'
                + '<span><span class="template-ext" style="display:inline-block;background:var(--primary);color:#fff;font-size:10px;padding:1px 6px;border-radius:3px;margin-right:8px">' + ext + '</span>'
                + escapeHtml(t.filename) + ' <span style="color:var(--text-muted);font-size:11px">' + t.charCount + ' 字</span></span>'
                + '<button class="btn btn-sm btn-outline btn-del-tpl" data-id="' + t.id + '" style="font-size:11px;padding:2px 6px">✕</button>'
                + '</div>';
        }).join("");
    }

    function renderStep4() {
        const proj = Workflow.current();
        renderTemplateList();
        const container = $("#prose-section-list");
        container.innerHTML = "";
        proj.mergedSkeleton.forEach(sec => {
            const kp = proj.keypoints[sec.id];
            if (!kp || kp.status !== "approved") return;
            const p = proj.prose[sec.id];
            const card = el("div", "prose-section-card");
            const status = p && p.status === "done"
                ? '<span class="ps-status done">✓ 已生成</span>'
                : '<span class="ps-status">⏳ 待生成</span>';
            card.innerHTML =
                "<div class='ps-info'>"
                + "<div class='ps-title'>" + sec.number + " " + escapeHtml(sec.title) + "</div>"
                + status + "</div>";
            const actions = el("div", "lit-actions");
            const openBtn = el("button", "btn btn-sm btn-primary", "开窗生成");
            openBtn.onclick = () => {
                const url = "/prose?project=" + proj.id + "&section=" + sec.id;
                window.open(url, "prose_" + sec.id, "width=800,height=700");
            };
            actions.appendChild(openBtn);
            if (p && p.status === "done") {
                const viewBtn = el("button", "btn btn-sm btn-outline", "预览");
                viewBtn.onclick = () => {
                    alert(p.content.substring(0, 2000) + (p.content.length > 2000 ? "\n\n…[内容较长，切换到步骤5查看全文]" : ""));
                };
                actions.appendChild(viewBtn);
            }
            card.appendChild(actions);
            container.appendChild(card);
        });
    }

    function renderStep5() {
        const proj = Workflow.current();
        if (proj) Workflow.load(proj.id);

        const meta = Workflow.getPaperMeta();
        const setVal = (sel, val) => { const el = $(sel); if (el) el.value = val || ""; };
        setVal("#paper-college", meta.college);
        setVal("#paper-major", meta.major);
        setVal("#paper-author", meta.author);
        setVal("#paper-student-id", meta.studentId);

        renderWordPreview();
    }

    function renderWordPreview() {
        const preview = $("#paper-word-preview");
        if (!preview || !preview.offsetParent) return;
        const proj = Workflow.current();
        if (!proj) return;
        const meta = proj.meta || {};
        let html = "<h1>" + escapeHtml(proj.name) + "</h1>";
        html += "<div class='pw-meta'>";
        if (meta.college) html += "学院：" + escapeHtml(meta.college) + "<br>";
        if (meta.major) html += "专业班级：" + escapeHtml(meta.major) + "<br>";
        if (meta.author) html += "姓名：" + escapeHtml(meta.author) + "<br>";
        if (meta.studentId) html += "学号：" + escapeHtml(meta.studentId);
        html += "</div>";
        proj.mergedSkeleton.forEach(sec => {
            html += "<div class='pw-section'>";
            html += "<div class='pw-h1'>" + escapeHtml(sec.number + " " + sec.title) + "</div>";
            const prose = proj.prose[sec.id];
            if (prose && prose.content) {
                String(prose.content).split("\n").forEach(para => {
                    const t = para.trim();
                    if (!t) return;
                    if (/^\d+\.\d+\s/.test(t) && t.length < 40) {
                        html += "<div class='pw-h2'>" + escapeHtml(t) + "</div>";
                    } else {
                        html += "<div class='pw-body'>" + escapeHtml(t) + "</div>";
                    }
                });
            } else {
                html += "<div class='pw-body' style='color:var(--text-muted)'>（待生成）</div>";
            }
            html += "</div>";
        });
        // 参考文献放在最后
        const refs = Workflow.getMergedReferences();
        if (refs.length > 0) {
            html += "<div class='pw-section'><div class='pw-h1'>参考文献</div>";
            refs.forEach(r => { html += "<div class='pw-body' style='text-indent:0'>" + escapeHtml(r) + "</div>"; });
            html += "</div>";
        }
        preview.innerHTML = html;
    }

    function escapeHtml(text) {
        const d = document.createElement("div");
        d.textContent = text;
        return d.innerHTML;
    }

    /* ──────── 事件绑定 ──────── */
    function bindEvents() {
        /* 步骤导航点击 */
        $$("#step-nav .step-item").forEach(item => {
            item.addEventListener("click", () => {
                const step = parseInt(item.dataset.step);
                if (item.classList.contains("locked")) return;
                Workflow.setStep(step);
                showPanel(step);
                renderCurrentStep();
                updateSidebar();
                updateFooter();
            });
        });

        /* 新建项目 */
        $("#btn-new-project").addEventListener("click", () => {
            $("#new-project-dialog").showModal();
            $("#new-project-name").focus();
        });
        $("#btn-dialog-cancel").addEventListener("click", () => {
            $("#new-project-dialog").close();
        });
        $("#btn-dialog-create").addEventListener("click", () => {
            const name = $("#new-project-name").value.trim();
            if (!name) { toast("请输入项目名称", "error"); return; }
            const proj = Storage.create(name);
            $("#new-project-dialog").close();
            $("#new-project-name").value = "";
            refreshProjectSelector();
            $("#project-selector").value = proj.id;
            loadProject(proj.id);
        });

        /* 项目选择器 */
        $("#project-selector").addEventListener("change", (e) => {
            const pid = e.target.value;
            if (pid) {
                loadProject(pid);
                const delBtn = $("#btn-delete-project");
                if (delBtn) delBtn.style.display = "";
            } else {
                Workflow.load(null);
                showPanel(0);
                updateSidebar();
                updateFooter();
                hideAllPanels();
                const delBtn = $("#btn-delete-project");
                if (delBtn) delBtn.style.display = "none";
            }
        });

        /* 删除项目 */
        $("#btn-delete-project").addEventListener("click", () => {
            const proj = Workflow.current();
            if (!proj) return;
            if (!confirm("确定删除项目「" + proj.name + "」？此操作不可恢复。")) return;
            Storage.remove(proj.id);
            Workflow.load(null);
            showPanel(0);
            updateSidebar();
            updateFooter();
            hideAllPanels();
            refreshProjectSelector();
            const delBtn = $("#btn-delete-project");
            if (delBtn) delBtn.style.display = "none";
            toast("项目已删除", "success");
        });

        /* AI 模型设置 */
        const providerInfo = {
            deepseek: { url: "https://platform.deepseek.com/api_keys", hint: "注册送 500 万 tokens 免费额度" },
            kimi: { url: "https://platform.moonshot.cn/console/api-keys", hint: "注册送 15 元免费额度" },
            doubao: { url: "https://console.volcengine.com/ark/region:ark+cn-beijing/apiKey", hint: "注册送 50 万 tokens 免费额度" },
        };

        $("#provider-select").addEventListener("change", () => {
            const pid = $("#provider-select").value;
            const info = providerInfo[pid];
            $("#settings-key-url").href = info.url;
            $("#settings-key-hint").innerHTML = "<a href='" + info.url + "' target='_blank' id='settings-key-url'>获取 Key →</a> " + info.hint;
        });

        $("#btn-settings").addEventListener("click", () => {
            const savedProvider = localStorage.getItem("provider") || "deepseek";
            const savedKey = localStorage.getItem("api_key") || "";
            $("#provider-select").value = savedProvider;
            const info = providerInfo[savedProvider];
            $("#settings-key-url").href = info.url;
            $("#settings-key-hint").innerHTML = "<a href='" + info.url + "' target='_blank' id='settings-key-url'>获取 Key →</a> " + info.hint;
            const input = $("#api-key-input");
            input.value = savedKey || "";
            if (savedKey) {
                const masked = savedKey.substring(0, 5) + "..." + savedKey.substring(savedKey.length - 4);
                input.placeholder = "已保存: " + masked;
            }
            $("#settings-dialog").showModal();
        });
        $("#btn-settings-cancel").addEventListener("click", () => {
            $("#settings-dialog").close();
        });
        $("#btn-settings-save").addEventListener("click", () => {
            const key = $("#api-key-input").value.trim();
            if (!key) { toast("请输入 API Key", "error"); return; }
            const provider = $("#provider-select").value;
            localStorage.setItem("provider", provider);
            localStorage.setItem("api_key", key);
            $("#settings-dialog").close();
            updateSettingsButton();
            toast(providerInfo[provider] ? "已保存 " + provider + " API Key" : "API Key 已保存", "success");
        });
        $("#btn-settings-clear").addEventListener("click", () => {
            localStorage.removeItem("api_key");
            $("#api-key-input").value = "";
            $("#api-key-input").placeholder = "sk-...";
            $("#settings-dialog").close();
            updateSettingsButton();
            toast("API Key 已清除", "success");
        });

        /* 文件上传 */
        const uploadZone = $("#upload-zone");
        const fileInput = $("#file-input");
        uploadZone.addEventListener("click", (e) => {
            if (e.target.tagName === "BUTTON") return;
            fileInput.click();
        });
        $("#btn-select-pdf").addEventListener("click", () => fileInput.click());
        uploadZone.addEventListener("dragover", (e) => {
            e.preventDefault();
            uploadZone.classList.add("drag-over");
        });
        uploadZone.addEventListener("dragleave", () => {
            uploadZone.classList.remove("drag-over");
        });
        uploadZone.addEventListener("drop", (e) => {
            e.preventDefault();
            uploadZone.classList.remove("drag-over");
            handleFiles(e.dataTransfer.files);
        });
        fileInput.addEventListener("change", () => {
            handleFiles(fileInput.files);
            fileInput.value = "";
        });

        async function handleFiles(files) {
            for (const file of files) {
                if (!file.name.endsWith(".pdf")) {
                    toast("仅支持 PDF 文件：" + file.name, "error");
                    continue;
                }
                try {
                    const result = await API.parsePdf(file);
                    Workflow.addLiterature(result.filename, result.text);
                    renderStep1();
                    toast("已上传：" + file.name, "success");
                } catch (err) {
                    toast("上传失败：" + err.message, "error");
                }
            }
        }

        function checkSkeletonCompleteness(response) {
            const articleMatch = response.match(/【文章骨架】\s*([\s\S]*?)(?=【段落骨架】|$)/);
            const paraMatch = response.match(/【段落骨架】\s*([\s\S]*)/);
            if (!articleMatch || !paraMatch) return [];
            const articleNums = new Set();
            const articleBlock = articleMatch[1];
            const artLines = articleBlock.split("\n").filter(l => l.trim());
            artLines.forEach(line => {
                const m = line.match(/^(\d+)\.\s/);
                if (m) articleNums.add(m[1]);
            });
            const paraNums = new Set();
            const paraBlock = paraMatch[1];
            const paraLines = paraBlock.split("\n").filter(l => l.trim());
            paraLines.forEach(line => {
                const m = line.match(/^(\d+)\.\s/);
                if (m) paraNums.add(m[1]);
            });
            const missing = [...articleNums].filter(n => !paraNums.has(n));
            return missing;
        }

        function parseReferences(text) {
            const patterns = ["参考文献", "References", "REFERENCES", "reference"];
            let startIdx = -1;
            for (const p of patterns) {
                const idx = text.lastIndexOf(p);
                if (idx > startIdx) startIdx = idx;
            }
            if (startIdx < 0) return [];
            const refText = text.substring(startIdx);
            const lines = refText.split("\n");
            // 检测参考文献格式
            let numberedCount = 0;
            let plainCount = 0;
            for (const line of lines) {
                if (/^\s*\[?\d+\]?[.\s]+/.test(line)) numberedCount++;
                else if (/[A-Z]|[一-鿿].*\d{4}|\[[JDSMRCN]\]/.test(line)) plainCount++;
            }
            const refs = [];
            if (numberedCount > plainCount) {
                // 有编号的格式
                let current = "";
                for (const line of lines) {
                    const m = line.match(/^\s*\[?\d+\]?[.\s]+/);
                    if (m) {
                        if (current.trim().length > 10) refs.push(current.trim());
                        current = line.replace(m[0], "").trim();
                    } else if (current) {
                        current += " " + line.trim();
                    }
                }
                if (current.trim().length > 10) refs.push(current.trim());
            } else {
                // 无编号格式：每行一条参考文献
                for (const line of lines) {
                    const t = line.trim();
                    if (t.length > 15 && !/^(参考|文献|Ref|ref)/i.test(t)) {
                        refs.push(t);
                    }
                }
            }
            return refs.filter(r => r.length > 15 && !/^[①②③④⑤⑥⑦⑧⑨⑩]/.test(r));
        }

        /* 步骤1：拆骨架 */
        $("#btn-step1-analyze").addEventListener("click", async () => {
            const proj = Workflow.current();
            const unprocessed = proj.literature.filter(l => l.text && !l.skeleton);
            if (unprocessed.length === 0) return;
            const btn = $("#btn-step1-analyze");
            btn.disabled = true;

            const maxLen = 15000;

            try {
                for (let i = 0; i < unprocessed.length; i++) {
                    const lit = unprocessed[i];
                    const text = lit.text.length > maxLen
                        ? lit.text.substring(0, maxLen) + "\n\n…[文本过长，已截断]"
                        : lit.text;
                    const basePrompt = "论文文件名：" + lit.filename + "\n\n" + text;

                    btn.textContent = "⏳ 拆解中（" + (i + 1) + "/" + unprocessed.length + "）…";
                    let response = await API.chat(1, basePrompt);

                    for (let retry = 0; retry < 2; retry++) {
                        const missing = checkSkeletonCompleteness(response);
                        if (missing.length === 0) break;
                        btn.textContent = "⏳ 校验中（" + (i + 1) + "/" + unprocessed.length + "）第" + (retry + 2) + "遍…";
                        const fixPrompt = "你的【段落骨架】遗漏了【文章骨架】中的以下章节："
                            + missing.map(n => n + "、" ).join("") + "。请补充完整，确保【文章骨架】中的每一个一级编号在【段落骨架】中都有对应。\n\n"
                            + "你之前的回复：\n" + response;
                        response = await API.chat(1, fixPrompt);
                    }

                    Workflow.setLiteratureSkeleton(lit.id, response);
                    // 提取参考文献
                    const refs = parseReferences(lit.text);
                    Workflow.setLiteratureReferences(lit.id, refs);
                }

                toast("骨架拆解完成！（" + unprocessed.length + " 篇）", "success");
                Workflow.setStep(2);
                showPanel(2);
                renderStep2();
                updateSidebar();
                updateFooter();
            } catch (err) {
                toast("拆解失败：" + err.message, "error");
            } finally {
                btn.textContent = "🔍 小查拆骨架";
                updateStep1Button();
            }
        });

        $("#merged-skeleton-editor").addEventListener("input", () => {
            updateConfirmButton();
        });

        $("#btn-toggle-edit-skeleton").addEventListener("click", () => {
            const display = $("#merged-skeleton-display");
            const editor = $("#merged-skeleton-editor");
            const btn = $("#btn-toggle-edit-skeleton");
            if (editor.classList.contains("hidden")) {
                editor.classList.remove("hidden");
                display.classList.add("hidden");
                btn.textContent = "👁 预览";
            } else {
                editor.classList.add("hidden");
                display.classList.remove("hidden");
                Workflow.setMergedSkeleton(editor.value);
                display.innerHTML = "<pre>" + escapeHtml(Workflow.getMergedSkeletonText()) + "</pre>";
                updateConfirmButton();
                btn.textContent = "✏️ 编辑";
            }
        });

        $("#btn-step2-confirm").addEventListener("click", () => {
            const btn = $("#btn-step2-confirm");
            if (btn.disabled) return;
            // 如果在编辑模式，先保存编辑器内容
            if (!$("#merged-skeleton-editor").classList.contains("hidden")) {
                Workflow.setMergedSkeleton($("#merged-skeleton-editor").value);
            }
            Workflow.setStep(3);
            showPanel(3);
            renderStep3();
            updateSidebar();
            updateFooter();
        });

        /* 模板导入 */
        $("#btn-import-template").addEventListener("click", () => {
            $("#template-file-input").click();
        });
        $("#template-file-input").addEventListener("change", async () => {
            const input = $("#template-file-input");
            const file = input.files[0];
            if (!file) return;
            try {
                const result = await API.parseTemplate(file);
                Workflow.addTemplate(result.filename, result.text, result.format);
                renderTemplateList();
                toast("模板 " + result.filename + " 导入成功" + (result.format && Object.keys(result.format).length ? "，格式已检测" : ""), "success");
            } catch (err) {
                toast("导入失败：" + err.message, "error");
            }
            input.value = "";
        });
        document.addEventListener("click", (e) => {
            const btn = e.target.closest(".btn-del-tpl");
            if (!btn) return;
            Workflow.removeTemplate(btn.dataset.id);
            renderTemplateList();
            toast("模板已删除", "success");
        });

        /* 步骤4：完成 */
        $("#btn-step5-complete").addEventListener("click", () => {
            Workflow.setStep(5);
            showPanel(5);
            renderStep5();
            updateSidebar();
            updateFooter();
        });

        /* 导出 Word */
        const btnExportDocx = $("#btn-export-docx");
        if (btnExportDocx) btnExportDocx.addEventListener("click", async () => {
            const proj = Workflow.current();
            if (!proj) return;
            if (proj) Workflow.load(proj.id);
            btnExportDocx.disabled = true;
            btnExportDocx.textContent = "⏳ 生成中…";
            try {
                const fmt = Workflow.getPaperFormat();
                const data = {
                    title: proj.name,
                    meta: proj.meta || {},
                    sections: proj.mergedSkeleton.map(sec => ({
                        number: sec.number,
                        title: sec.title,
                        content: (proj.prose[sec.id] && proj.prose[sec.id].content) || "",
                    })),
                    format: fmt,
                };
                const result = await API.exportDocx(data);
                const raw = atob(result.docx_base64);
                const bytes = new Uint8Array(raw.length);
                for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
                const blob = new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url; a.download = proj.name + ".docx"; a.click();
                URL.revokeObjectURL(url);
                toast("已导出 Word", "success");
            } catch (err) {
                toast("导出失败：" + err.message, "error");
            } finally {
                btnExportDocx.disabled = false;
                btnExportDocx.textContent = "📄 导出 Word";
            }
        });

        /* 论文元信息输入自动刷新 LaTeX */
        ["#paper-college", "#paper-major", "#paper-author", "#paper-student-id"].forEach(sel => {
            const el = $(sel);
            if (!el) return;
            el.addEventListener("input", () => {
                const idMap = {
                    "#paper-college": "college",
                    "#paper-major": "major",
                    "#paper-author": "author",
                    "#paper-student-id": "studentId",
                };
                Workflow.setPaperMeta({ [idMap[sel]]: el.value });
                renderWordPreview();
            });
        });

        function downloadFile(filename, content, type) {
            const blob = new Blob([content], { type });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = filename;
            a.click();
            URL.revokeObjectURL(url);
        }

        /* 底部导航 */
        $("#btn-prev-step").addEventListener("click", () => {
            if (activeStep <= 1) return;
            Workflow.setStep(activeStep - 1);
            showPanel(activeStep - 1);
            renderCurrentStep();
            updateSidebar();
            updateFooter();
        });
        $("#btn-next-step").addEventListener("click", () => {
            const canAccess = Workflow.getStepStatus();
            if (activeStep >= 5 || !canAccess[activeStep]) return;
            Workflow.setStep(activeStep + 1);
            showPanel(activeStep + 1);
            renderCurrentStep();
            updateSidebar();
            updateFooter();
        });

        /* 监听 localStorage 变化（多窗口同步） */
        window.addEventListener("storage", (e) => {
            if (e.key === "pipeline_projects") refreshFromStorage();
        });
    }

    function refreshFromStorage() {
        const proj = Workflow.current();
        if (!proj) return;
        const updated = Storage.get(proj.id);
        if (!updated) return;
        Workflow.load(proj.id);
        renderCurrentStep();
        updateSidebar();
        updateFooter();
        if (activeStep === 4) startProsePoll();
    }

    function startProsePoll() {
        if (prosePollTimer) return;
        prosePollTimer = setInterval(() => {
            const proj = Workflow.current();
            if (!proj || activeStep !== 4) { stopProsePoll(); return; }
            const stored = Storage.get(proj.id);
            if (!stored) return;
            const hasChange = Object.entries(stored.prose || {}).some(([id, p]) => {
                const cur = proj.prose[id];
                return !cur || cur.status !== p.status;
            });
            if (hasChange) {
                Workflow.load(proj.id);
                renderStep4();
                updateSidebar();
            }
        }, 2000);
    }

    function stopProsePoll() {
        if (prosePollTimer) { clearInterval(prosePollTimer); prosePollTimer = null; }
    }

    function updateSettingsButton() {
        const savedKey = localStorage.getItem("api_key") || "";
        const provider = localStorage.getItem("provider") || "deepseek";
        const names = { deepseek: "DeepSeek", kimi: "Kimi", doubao: "豆包" };
        const btn = $("#btn-settings");
        if (savedKey) {
            const masked = savedKey.substring(0, 5) + "..." + savedKey.substring(savedKey.length - 4);
            btn.title = names[provider] + " API Key: " + masked;
            btn.classList.add("has-key");
        } else {
            btn.title = "设置 AI 模型 & API Key";
            btn.classList.remove("has-key");
        }
    }

    /* ──────── 初始化 ──────── */
    function init() {
        updateSettingsButton();
        refreshProjectSelector();
        bindEvents();
        showPanel(0);
        updateSidebar();
        updateFooter();
    }

    // 已关闭过使用指南则自动移除
    if (localStorage.getItem("welcome_dismissed")) {
        const ov = document.getElementById("welcome-overlay");
        if (ov) ov.remove();
    }
    document.addEventListener("DOMContentLoaded", init);
})();
