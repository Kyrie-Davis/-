const Workflow = (() => {
    let project = null;

    function load(pid) {
        project = Storage.get(pid);
        return project;
    }

    function current() {
        return project;
    }

    function setStep(step) {
        project.currentStep = step;
        Storage.save(project);
    }

    function canAccessStep(step) {
        if (!project) return false;
        switch (step) {
            case 1: return true;
            case 2: return project.literature.some(l => l.skeleton);
            case 3: return project.mergedSkeleton.length > 0;
            case 4: {
                const kps = project.keypoints;
                return Object.keys(kps).length > 0
                    && Object.values(kps).every(k => k.status === "approved");
            }
            case 5: {
                const prose = project.prose;
                return Object.keys(prose).length > 0
                    && Object.values(prose).every(p => p.status === "done");
            }
            default: return false;
        }
    }

    function getStepStatus() {
        if (!project) return [false, false, false, false, false];
        return [
            canAccessStep(1),
            canAccessStep(2),
            canAccessStep(3),
            canAccessStep(4),
            canAccessStep(5),
            canAccessStep(6),
        ];
    }

    function addLiterature(filename, text) {
        const lit = {
            id: "lit_" + Date.now(),
            filename,
            text,
            skeleton: null,
        };
        project.literature.push(lit);
        Storage.save(project);
        return lit;
    }

    function removeLiterature(litId) {
        project.literature = project.literature.filter(l => l.id !== litId);
        Storage.save(project);
    }

    function setLiteratureSkeleton(litId, skeleton) {
        const lit = project.literature.find(l => l.id === litId);
        if (lit) {
            lit.skeleton = skeleton;
            Storage.save(project);
        }
    }

    function setLiteratureReferences(litId, refs) {
        const lit = project.literature.find(l => l.id === litId);
        if (lit) {
            lit.references = refs;
            Storage.save(project);
        }
    }

    function addTemplate(filename, text, fmt) {
        if (!project.templates) project.templates = [];
        project.templates.push({
            id: "tpl_" + Date.now(),
            filename,
            text,
            charCount: text.length,
            format: fmt || {},
        });
        if (fmt && Object.keys(fmt).length > 0) {
            setPaperFormat(fmt);
        }
        Storage.save(project);
    }

    function removeTemplate(tplId) {
        if (!project.templates) return;
        project.templates = project.templates.filter(t => t.id !== tplId);
        Storage.save(project);
    }

    function getTemplates() {
        return project.templates || [];
    }

    function saveArticleSelection(sel) {
        project.articleSelection = sel;
        Storage.save(project);
    }

    function getArticleSelection() {
        return project.articleSelection || {};
    }

    function setMergedSkeleton(skeletonText) {
        const sections = parseSkeletonSections(skeletonText);
        project.mergedSkeleton = sections;
        // 提取参考文献行
        const refMatch = skeletonText.match(/\n参考文献\n([\s\S]*)/);
        if (refMatch) {
            project.mergedReferences = refMatch[1].split("\n").filter(l => l.trim());
        } else {
            project.mergedReferences = [];
        }
        Storage.save(project);
    }

    function getMergedReferences() {
        return project.mergedReferences || [];
    }

    function setMergedReferences(refs) {
        project.mergedReferences = refs;
        Storage.save(project);
    }

    function parseSkeletonSections(text) {
        const lines = text.split("\n").filter(l => l.trim());
        const sections = [];
        lines.forEach(line => {
            const m = line.match(/^(\d+\.\d*)\s+(.+)/);
            if (m) {
                sections.push({ id: "sec_" + sections.length, number: m[1], title: m[2].trim() });
            }
        });
        if (sections.length === 0) {
            text.split("\n").filter(l => l.trim()).forEach((line, i) => {
                sections.push({ id: "sec_" + i, number: String(i + 1), title: line.trim().replace(/^[#\-\*\d.]+\s*/, "") });
            });
        }
        return sections;
    }

    function setKeypoints(sectionId, content) {
        const prevStatus = project.keypoints[sectionId] ? project.keypoints[sectionId].status : "pending";
        project.keypoints[sectionId] = { content, status: prevStatus };
        Storage.save(project);
    }

    function setBulkKeypoints(keypointsMap) {
        Object.entries(keypointsMap).forEach(([id, content]) => {
            project.keypoints[id] = { content, status: "pending" };
        });
        Storage.save(project);
    }

    function setKeypointStatus(sectionId, status) {
        if (project.keypoints[sectionId]) {
            project.keypoints[sectionId].status = status;
            Storage.save(project);
        }
    }

    function setProse(sectionId, content) {
        project.prose[sectionId] = { content, status: "done" };
        Storage.save(project);
    }

    function getMergedSkeletonText() {
        return project.mergedSkeleton
            .map(s => `${s.number} ${s.title}`)
            .join("\n");
    }

    function buildSkeletonPrompt() {
        let text = "以下是我确认的论文总骨架：\n\n";
        project.mergedSkeleton.forEach(s => {
            text += `${s.number} ${s.title}\n`;
        });
        text += "\n请为以上每个段落填充 3-5 个 Keypoints。";
        return text;
    }

    function buildKeypointForSection(sectionId) {
        const sec = project.mergedSkeleton.find(s => s.id === sectionId);
        const kp = project.keypoints[sectionId];
        if (!sec || !kp) return "";

        return [
            `标题：${sec.number} ${sec.title}`,
            ``,
            `Keypoints:`,
            kp.content,
            ``,
            `请将以上内容扩展为 500-1500 字的学术正文。`,
        ].join("\n");
    }

    function buildFinalPaper() {
        const parts = [];
        parts.push(`# ${project.name}\n\n`);
        project.mergedSkeleton.forEach(sec => {
            parts.push(`## ${sec.number} ${sec.title}\n`);
            const prose = project.prose[sec.id];
            if (prose && prose.content) {
                parts.push(prose.content);
                parts.push("");
            }
        });
        return parts.join("\n");
    }

    function escapeLatex(text) {
        if (!text && text !== 0) return "";
        const repl = [
            ["\\", "\\textbackslash{}"],
            ["&", "\\&"],
            ["%", "\\%"],
            ["$", "\\$"],
            ["#", "\\#"],
            ["_", "\\_"],
            ["{", "\\{"],
            ["}", "\\}"],
            ["~", "\\textasciitilde{}"],
            ["^", "\\textasciicircum{}"],
        ];
        return repl.reduce((t, [from, to]) => t.split(from).join(to), String(text));
    }

    function setPaperMeta(meta) {
        project.meta = { ...project.meta, ...meta };
        Storage.save(project);
    }

    function getPaperMeta() {
        return project.meta || {};
    }

    function setPaperFormat(fmt) {
        project.paperFormat = { ...project.paperFormat, ...fmt };
        Storage.save(project);
    }

    function getPaperFormat() {
        return project.paperFormat || {
            bodyFont: "宋体",
            bodySize: "小四",
            h1Font: "黑体",
            h1Size: "四号",
            h2Font: "黑体",
            h2Size: "小四",
            h3Font: "楷体",
            h3Size: "小四",
            lineSpacing: "1.5",
            marginTop: "2.5cm",
            marginBottom: "2.5cm",
            marginLeft: "3cm",
            marginRight: "3cm",
        };
    }

    function buildLatexPaper() {
        const meta = project.meta || {};
        const college = meta.college || "";
        const major = meta.major || "";
        const author = meta.author || "";
        const studentId = meta.studentId || "";

        const fmt = getPaperFormat();
        const sizeMap = { "小四": "12pt", "五号": "10.5pt", "四号": "14pt", "小三": "15pt", "三号": "16pt", "小二": "18pt", "二号": "22pt" };
        const fs = sizeMap[fmt.bodySize] || "12pt";
        const h1Size = sizeMap[fmt.h1Size] || "14pt";
        const h2Size = sizeMap[fmt.h2Size] || "12pt";
        const h3Size = sizeMap[fmt.h3Size] || "12pt";
        const lsMap = { "1.5": "\\onehalfspacing", "2": "\\doublespacing", "1": "\\singlespacing" };
        const ls = lsMap[fmt.lineSpacing] || ("\\setstretch{" + fmt.lineSpacing + "}");

        const lines = [];
        lines.push("\\documentclass[" + fs + ",a4paper]{ctexart}");
        lines.push("\\usepackage[top=" + fmt.marginTop + ",bottom=" + fmt.marginBottom + ",left=" + fmt.marginLeft + ",right=" + fmt.marginRight + "]{geometry}");
        lines.push("\\usepackage{fancyhdr}");
        lines.push("\\usepackage{setspace}");
        lines.push(ls);
        lines.push("\\usepackage{graphicx}");
        lines.push("\\usepackage{hyperref}");
        lines.push("\\usepackage{amsmath,amssymb}");
        if (fmt.bodyFont && fmt.bodyFont !== "宋体") {
            lines.push("\\setCJKmainfont{" + fmt.bodyFont + "}");
        }
        // 标题格式
        lines.push("\\ctexset{");
        lines.push("  section = { format = {\\" + (fmt.h1Bold ? "bfseries" : "") + "\\heiti\\zihao{" + fmt.h1Size + "}\\centering} },");
        lines.push("  subsection = { format = {\\" + (fmt.h2Bold ? "bfseries" : "") + "\\heiti\\zihao{" + fmt.h2Size + "}} },");
        lines.push("  subsubsection = { format = {\\zihao{" + fmt.h3Size + "}} },");
        lines.push("}");
        lines.push("");
        lines.push("\\pagestyle{fancy}");
        lines.push("\\fancyhf{}");
        lines.push("\\fancyhead[C]{" + escapeLatex(project.name) + "}");
        lines.push("\\fancyfoot[C]{\\thepage}");
        lines.push("\\setlength{\\parindent}{2em}");
        lines.push("");
        lines.push("\\begin{document}");
        lines.push("");
        lines.push("\\begin{titlepage}");
        lines.push("\\centering");
        lines.push("\\vspace*{2cm}");
        lines.push("{\\Huge\\heiti 课\\ 程\\ 论\\ 文\\par}");
        lines.push("\\vspace{1.5cm}");
        lines.push("{\\LARGE\\heiti " + escapeLatex(project.name) + "\\par}");
        lines.push("\\vspace{3cm}");
        lines.push("\\begin{tabular}{r@{：}l}");
        if (college) lines.push("  {\\large 学院} & {\\large " + escapeLatex(college) + "} \\\\[0.8em]");
        if (major) lines.push("  {\\large 专业班级} & {\\large " + escapeLatex(major) + "} \\\\[0.8em]");
        if (author) lines.push("  {\\large 姓名} & {\\large " + escapeLatex(author) + "} \\\\[0.8em]");
        if (studentId) lines.push("  {\\large 学号} & {\\large " + escapeLatex(studentId) + "} \\\\[0.8em]");
        lines.push("\\end{tabular}");
        lines.push("\\vspace{2cm}");
        lines.push("{\\large \\today\\par}");
        lines.push("\\end{titlepage}");
        lines.push("");

        project.mergedSkeleton.forEach(sec => {
            const title = escapeLatex(sec.title || sec.number || "");
            if (!title) return;
            lines.push("\\section{" + title + "}");
            lines.push("");
            const prose = project.prose[sec.id];
            if (prose && prose.content) {
                String(prose.content).split("\n").forEach(para => {
                    const t = para.trim();
                    if (t) {
                        lines.push(escapeLatex(t));
                        lines.push("");
                    }
                });
            }
        });

        lines.push("\\end{document}");
        return lines.join("\n");
    }

    return {
        load, current, setStep, canAccessStep, getStepStatus,
        addLiterature, removeLiterature, setLiteratureSkeleton,
        setLiteratureReferences,
        setMergedSkeleton, getMergedReferences, setMergedReferences,
        setKeypoints, setBulkKeypoints,
        setKeypointStatus, setProse,
        addTemplate, removeTemplate, getTemplates,
        saveArticleSelection, getArticleSelection,
        getMergedSkeletonText, buildSkeletonPrompt,
        buildKeypointForSection, buildFinalPaper,
        escapeLatex, buildLatexPaper,
        setPaperMeta, getPaperMeta, setPaperFormat, getPaperFormat,
    };
})();
