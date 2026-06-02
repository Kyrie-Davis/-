function getProvider() {
    return localStorage.getItem("provider") || "deepseek";
}

function getApiKey() {
    return localStorage.getItem("api_key") || "";
}

const API = {
    async chat(step, prompt) {
        const res = await fetch("/api/chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                step,
                prompt,
                provider: getProvider(),
                api_key: getApiKey(),
            }),
        });
        if (!res.ok) {
            const err = await res.json().catch(() => ({ detail: "请求失败" }));
            throw new Error(err.detail || `HTTP ${res.status}`);
        }
        const data = await res.json();
        return data.content;
    },

    async parsePdf(file) {
        const form = new FormData();
        form.append("file", file);
        const res = await fetch("/api/parse-pdf", {
            method: "POST",
            body: form,
        });
        if (!res.ok) {
            const err = await res.json().catch(() => ({ detail: "解析失败" }));
            throw new Error(err.detail || `HTTP ${res.status}`);
        }
        return res.json();
    },

    async parseTemplate(file) {
        const form = new FormData();
        form.append("file", file);
        form.append("provider", getProvider());
        form.append("api_key", getApiKey());
        const res = await fetch("/api/parse-template", {
            method: "POST",
            body: form,
        });
        if (!res.ok) {
            const err = await res.json().catch(() => ({ detail: "解析失败" }));
            throw new Error(err.detail || `HTTP ${res.status}`);
        }
        return res.json();
    },

    async exportDocx(data) {
        const res = await fetch("/api/export-docx", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
        });
        if (!res.ok) {
            const err = await res.json().catch(() => ({ detail: "导出失败" }));
            throw new Error(err.detail || `HTTP ${res.status}`);
        }
        return res.json();
    },

};
