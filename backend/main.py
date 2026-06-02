from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel
import os
import re
import base64
from io import BytesIO

from .providers import chat, PROVIDERS
from .pdf_parser import extract_pdf_text

app = FastAPI(title="课程论文水文流水线")


class ChatRequest(BaseModel):
    step: int
    prompt: str
    provider: str = "deepseek"
    api_key: str = ""


class DocxExportRequest(BaseModel):
    title: str = ""
    meta: dict = {}
    sections: list = []
    format: dict = {}


@app.get("/api/providers")
async def api_providers():
    return {
        "ok": True,
        "providers": [
            {"id": pid, "name": cfg["name"], "key_url": cfg["key_url"]}
            for pid, cfg in PROVIDERS.items()
        ],
    }


@app.post("/api/chat")
async def api_chat(req: ChatRequest):
    try:
        content = await chat(req.step, req.prompt, req.provider, req.api_key)
        return {"ok": True, "content": content}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/parse-pdf")
async def api_parse_pdf(file: UploadFile = File(...)):
    if not file.filename.endswith(".pdf"):
        raise HTTPException(status_code=400, detail="仅支持 PDF 文件")
    try:
        text = extract_pdf_text(await file.read())
        return {
            "ok": True,
            "filename": file.filename,
            "text": text,
            "charCount": len(text),
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


def _pt_to_chinese(pt):
    mapping = {42: "初号", 36: "小初", 26: "一号", 24: "小一", 22: "二号", 18: "小二",
               16: "三号", 15: "小三", 14: "四号", 12: "小四", 10.5: "五号", 9: "小五"}
    for k, v in sorted(mapping.items(), reverse=True):
        if abs(pt - k) < 0.6:
            return v
    return f"{pt:.0f}pt"


def _extract_docx_format(doc):
    fmt = {}
    import re
    try:
        # 页边距
        if doc.sections:
            s = doc.sections[0]
            fmt["marginTop"] = f"{s.top_margin / 360000:.1f}cm"
            fmt["marginBottom"] = f"{s.bottom_margin / 360000:.1f}cm"
            fmt["marginLeft"] = f"{s.left_margin / 360000:.1f}cm"
            fmt["marginRight"] = f"{s.right_margin / 360000:.1f}cm"

        # Normal 样式作为正文兜底
        normal_style = doc.styles["Normal"]
        body_font = normal_style.font.name
        body_size_emu = normal_style.font.size
        pf = normal_style.paragraph_format
        if pf.line_spacing and pf.line_spacing > 1:
            fmt["lineSpacing"] = f"{pf.line_spacing:.1f}"

        # 扫描所有段落，按内容模式归类提取 run 级格式
        body_samples = []
        h1_samples = []
        h2_samples = []
        h3_samples = []

        for p in doc.paragraphs:
            text = p.text.strip()
            if not text:
                continue
            for run in p.runs:
                fname = run.font.name
                fsize = run.font.size
                fbold = run.font.bold
                if not fname or not fsize:
                    continue

                pt = fsize / 12700

                # 一级标题：单数字开头如 "1 引言" 或 "1.引言"
                if re.match(r"^\d+\s", text) and not re.match(r"^\d+\.\d+", text):
                    h1_samples.append({"font": fname, "size": pt, "bold": fbold})

                # 二级标题：双数字如 "1.1" 开头
                elif re.match(r"^\d+\.\d+\s", text):
                    h2_samples.append({"font": fname, "size": pt, "bold": fbold})

                # 三级标题：三数字如 "1.1.1" 开头
                elif re.match(r"^\d+\.\d+\.\d+\s", text):
                    h3_samples.append({"font": fname, "size": pt, "bold": fbold})

                # 正文：非标题且非前几段（跳过标题页）
                elif len(text) > 30 and not re.match(r"^[\d一二三四五六七八九十]+[、.\s]", text):
                    body_samples.append({"font": fname, "size": pt, "bold": fbold})

        # 汇总归类
        def _most_common(samples, key):
            if not samples:
                return None
            from collections import Counter
            cnt = Counter(s[key] for s in samples)
            return cnt.most_common(1)[0][0]

        if body_samples:
            fmt["bodyFont"] = _most_common(body_samples, "font") or "宋体"
            fmt["bodySize"] = _pt_to_chinese(_most_common(body_samples, "size") or 12)
        elif body_font:
            fmt["bodyFont"] = body_font
        if body_size_emu:
            fmt["bodySize"] = _pt_to_chinese(body_size_emu / 12700)

        if h1_samples:
            fmt["h1Font"] = _most_common(h1_samples, "font")
            fmt["h1Size"] = _pt_to_chinese(_most_common(h1_samples, "size") or 14)
            fmt["h1Bold"] = _most_common(h1_samples, "bold") or False
        if h2_samples:
            fmt["h2Font"] = _most_common(h2_samples, "font")
            fmt["h2Size"] = _pt_to_chinese(_most_common(h2_samples, "size") or 12)
            fmt["h2Bold"] = _most_common(h2_samples, "bold") or False
        if h3_samples:
            fmt["h3Font"] = _most_common(h3_samples, "font")
            fmt["h3Size"] = _pt_to_chinese(_most_common(h3_samples, "size") or 12)

    except Exception:
        pass
    return fmt


def _extract_format_text(doc):
    keywords = ["排版", "格式", "字号", "字体", "行距", "页边距", "缩进",
                "标题", "黑体", "宋体", "楷体", "仿宋", "小四", "四号",
                "摘要", "关键词", "一级", "二级", "三级"]
    blocks = []
    for p in doc.paragraphs:
        text = p.text.strip()
        if len(text) > 10 and any(k in text for k in keywords):
            blocks.append(text)
    for table in doc.tables:
        for row in table.rows:
            for cell in row.cells:
                for p in cell.paragraphs:
                    text = p.text.strip()
                    if len(text) > 10 and any(k in text for k in keywords):
                        blocks.append(text)
    return "\n".join(blocks) if blocks else ""


async def _parse_format_with_ai(text: str, provider: str, api_key: str):
    prompt = (
        "以下是一份文档中关于论文排版格式的要求说明，请提取所有格式参数，"
        "以 JSON 格式返回（只返回 JSON，不要其他文字）：\n\n"
        + text
        + "\n\n返回格式：\n"
        + '{"bodyFont":"宋体","bodySize":"小四","h1Font":"黑体","h1Size":"四号",'
        + '"h2Font":"黑体","h2Size":"小四","h3Font":"楷体","h3Size":"小四",'
        + '"lineSpacing":"1.5"}\n'
        + "字号统一用中文（四号/小四/五号等），字体用中文名。"
    )
    result = await chat(0, prompt, provider, api_key)
    import re, json
    m = re.search(r"\{[\s\S]*\}", result)
    if m:
        return json.loads(m.group())
    return {}


def _extract_tex_format(text):
    import re
    fmt = {}
    m = re.search(r"\\documentclass(?:\[([^\]]*)\])?\{([^}]*)\}", text)
    if m:
        opts = m.group(1) or ""
        sz = re.search(r"(\d+)pt", opts)
        if sz: fmt["fontSize"] = sz.group(1) + "pt"
    m = re.search(r"setCJKmainfont\{([^}]*)\}", text)
    if m: fmt["bodyFont"] = m.group(1)
    m = re.search(r"setCJKsansfont\{([^}]*)\}", text)
    if m: fmt["titleFont"] = m.group(1)
    m = re.search(r"\\usepackage(?:\[([^\]]*)\])?\{geometry\}", text)
    geo_src = m.group(1) if m else ""
    for key in ("top", "bottom", "left", "right"):
        g = re.search(rf"{key}\s*=\s*([\d.]+cm)", geo_src)
        if g: fmt[f"margin{key.capitalize()}"] = g.group(1)
    if "doublespacing" in text:
        fmt["lineSpacing"] = "2"
    elif "onehalfspacing" in text:
        fmt["lineSpacing"] = "1.5"
    m = re.search(r"setstretch\{([\d.]+)\}", text)
    if m: fmt["lineSpacing"] = m.group(1)
    return fmt


@app.post("/api/parse-template")
async def api_parse_template(
    file: UploadFile = File(...),
    provider: str = Form("deepseek"),
    api_key: str = Form(""),
):
    ext = os.path.splitext(file.filename)[1].lower()
    if ext not in (".docx", ".tex", ".txt", ".md"):
        raise HTTPException(status_code=400, detail="仅支持 .docx / .tex / .txt / .md 格式")
    try:
        content = await file.read()
        fmt = {}
        if ext == ".docx":
            from docx import Document
            doc = Document(BytesIO(content))
            text = "\n".join(p.text for p in doc.paragraphs if p.text.strip())
            fmt = _extract_docx_format(doc)
            format_text = _extract_format_text(doc)
            if format_text and api_key:
                try:
                    ai_fmt = await _parse_format_with_ai(format_text, provider, api_key)
                    fmt.update(ai_fmt)
                except Exception:
                    pass
        else:
            text = content.decode("utf-8", errors="replace")
            if ext == ".tex":
                fmt = _extract_tex_format(text)
        return {
            "ok": True,
            "filename": file.filename,
            "text": text,
            "charCount": len(text),
            "format": fmt,
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


FONT_NORMALIZE = {
    "方正仿宋_GB2312": "仿宋", "方正仿宋": "仿宋", "Songti SC": "宋体",
    "Songti SC Light": "宋体", "Heiti SC": "黑体", "Heiti SC Light": "黑体",
    "Kaiti SC": "楷体", "STSong": "宋体", "STHeiti": "黑体", "STKaiti": "楷体",
    "SimSun": "宋体", "SimHei": "黑体", "KaiTi": "楷体", "FangSong": "仿宋",
}


def _normalize_font(name):
    return FONT_NORMALIZE.get(name, name)


def _set_run_font(run, font_name):
    font_name = _normalize_font(font_name)
    run.font.name = font_name
    r = run._element
    ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
    rPr = r.find(f"{{{ns}}}rPr")
    if rPr is None:
        import xml.etree.ElementTree as ET
        rPr = ET.SubElement(r, f"{{{ns}}}rPr")
    rFonts = rPr.find(f"{{{ns}}}rFonts")
    if rFonts is None:
        import xml.etree.ElementTree as ET
        rFonts = ET.SubElement(rPr, f"{{{ns}}}rFonts")
    rFonts.set(f"{{{ns}}}eastAsia", font_name)
    rFonts.set(f"{{{ns}}}hAnsi", font_name)


@app.post("/api/export-docx")
async def api_export_docx(req: DocxExportRequest):
    from docx import Document
    from docx.shared import Pt, Cm, Emu
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from io import BytesIO

    doc = Document()
    fmt = req.format
    size_map_cn = {"初号": 42, "小初": 36, "一号": 26, "小一": 24, "二号": 22, "小二": 18,
                   "三号": 16, "小三": 15, "四号": 14, "小四": 12, "五号": 10.5, "小五": 9}

    def _pt(size_str):
        if size_str in size_map_cn:
            return Pt(size_map_cn[size_str])
        return Pt(float(size_str.replace("pt", "")) if "pt" in str(size_str) else 12)

    body_font = fmt.get("bodyFont", "宋体")
    body_size = _pt(fmt.get("bodySize", "小四"))
    h1_font = fmt.get("h1Font", "黑体")
    h1_size = _pt(fmt.get("h1Size", "四号"))
    h2_font = fmt.get("h2Font", "黑体")
    h2_size = _pt(fmt.get("h2Size", "小四"))
    h3_font = fmt.get("h3Font", "楷体")
    h3_size = _pt(fmt.get("h3Size", "小四"))

    # 页边距
    margin_map = {}
    for k in ("marginTop", "marginBottom", "marginLeft", "marginRight"):
        val = fmt.get(k, "2.5cm")
        margin_map[k] = Cm(float(val.replace("cm", "")))

    for s in doc.sections:
        s.top_margin = margin_map["marginTop"]
        s.bottom_margin = margin_map["marginBottom"]
        s.left_margin = margin_map["marginLeft"]
        s.right_margin = margin_map["marginRight"]

    # 行距
    ls = fmt.get("lineSpacing", "1.5")
    ls_val = float(ls)

    # 标题页
    for _ in range(3):
        doc.add_paragraph()
    title_p = doc.add_paragraph()
    title_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = title_p.add_run("课  程  论  文")
    _set_run_font(run, h1_font)
    run.font.size = Pt(26)
    run.bold = True

    doc.add_paragraph()
    name_p = doc.add_paragraph()
    name_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = name_p.add_run(req.title)
    _set_run_font(run, h1_font)
    run.font.size = Pt(18)
    run.bold = True

    doc.add_paragraph()
    doc.add_paragraph()
    meta_items = [
        ("学院", req.meta.get("college", "")),
        ("专业班级", req.meta.get("major", "")),
        ("姓名", req.meta.get("author", "")),
        ("学号", req.meta.get("studentId", "")),
    ]
    for label, value in meta_items:
        if value:
            p = doc.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            run = p.add_run(f"{label}：{value}")
            _set_run_font(run, body_font)
            run.font.size = Pt(14)

    doc.add_page_break()

    # 正文
    for sec in req.sections:
        # 一级标题
        h = doc.add_paragraph()
        h.paragraph_format.space_before = Pt(12)
        h.paragraph_format.space_after = Pt(6)
        h.paragraph_format.line_spacing = ls_val
        run = h.add_run(f"{sec['number']} {sec['title']}")
        _set_run_font(run, h1_font)
        run.font.size = h1_size
        run.bold = True

        content = sec.get("content", "")
        if content:
            for para_text in content.split("\n"):
                para_text = para_text.strip()
                if not para_text:
                    continue
                # 二级标题
                if re.match(r"^\d+\.\d+\s", para_text) and len(para_text) < 40:
                    h2 = doc.add_paragraph()
                    h2.paragraph_format.space_before = Pt(6)
                    h2.paragraph_format.line_spacing = ls_val
                    run = h2.add_run(para_text)
                    _set_run_font(run, h2_font)
                    run.font.size = h2_size
                    run.bold = True
                # 三级标题
                elif re.match(r"^\d+\.\d+\.\d+\s", para_text) and len(para_text) < 50:
                    h3 = doc.add_paragraph()
                    h3.paragraph_format.line_spacing = ls_val
                    run = h3.add_run(para_text)
                    _set_run_font(run, h3_font)
                    run.font.size = h3_size
                else:
                    p = doc.add_paragraph()
                    p.paragraph_format.first_line_indent = Cm(0.74)
                    p.paragraph_format.line_spacing = ls_val
                    run = p.add_run(para_text)
                    _set_run_font(run, body_font)
                    run.font.size = body_size

    buf = BytesIO()
    doc.save(buf)
    buf.seek(0)
    return {"ok": True, "docx_base64": base64.b64encode(buf.read()).decode()}


frontend_dir = os.path.join(os.path.dirname(__file__), "..", "frontend")


@app.get("/")
async def index():
    return FileResponse(os.path.join(frontend_dir, "index.html"))


@app.get("/prose")
async def prose_page():
    return FileResponse(os.path.join(frontend_dir, "prose.html"))


app.mount("/css", StaticFiles(directory=os.path.join(frontend_dir, "css")), name="css")
app.mount("/js", StaticFiles(directory=os.path.join(frontend_dir, "js")), name="js")
