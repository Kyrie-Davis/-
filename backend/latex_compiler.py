import subprocess
import tempfile
import shutil
import base64
import os
import platform
import stat
import tarfile
import zipfile
import httpx

COMPILERS = [
    {
        "id": "xelatex",
        "bin": "xelatex",
        "alt_paths": ["/Library/TeX/texbin/xelatex"],
        "label": "XeLaTeX (MacTeX/TeX Live)",
        "note": "建议安装 MacTeX 或 TeX Live",
    },
    {
        "id": "tectonic",
        "bin": "tectonic",
        "alt_paths": [],
        "label": "Tectonic",
        "note": "点击「下载编译器」自动安装（约 20MB）",
    },
    {
        "id": "pdflatex",
        "bin": "pdflatex",
        "alt_paths": ["/Library/TeX/texbin/pdflatex"],
        "label": "pdfLaTeX (TeX Live)",
        "note": "建议安装 MacTeX 或 TeX Live",
    },
]


def get_bin_dir():
    d = os.path.join(os.path.dirname(__file__), "bin")
    os.makedirs(d, exist_ok=True)
    return d


def find_compiler():
    bin_dir = get_bin_dir()
    bin_tectonic = os.path.join(bin_dir, "tectonic")

    for c in COMPILERS:
        path = shutil.which(c["bin"])
        if not path:
            if c["id"] == "tectonic" and os.path.exists(bin_tectonic):
                path = bin_tectonic
            else:
                for alt in c["alt_paths"]:
                    if os.path.exists(alt):
                        path = alt
                        break
        if path and os.path.exists(path):
            return c["id"], path
    return None, None


def detect_platform():
    system = platform.system().lower()
    machine = platform.machine().lower()

    if system == "darwin":
        if machine in ("arm64", "aarch64"):
            return "aarch64-apple-darwin"
        return "x86_64-apple-darwin"
    elif system == "linux":
        return "x86_64-unknown-linux-gnu"
    elif system == "windows":
        return "x86_64-pc-windows-msvc"
    else:
        raise Exception(f"不支持的操作系统：{system}")


def get_download_urls(version: str, target: str):
    ext = "zip" if "windows" in target else "tar.gz"
    filename = f"tectonic-{version}-{target}.{ext}"
    direct = f"https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%40{version}/{filename}"
    mirrors = [
        direct,
        f"https://ghproxy.com/{direct}",
        f"https://gh.con.sh/{direct}",
    ]
    return filename, mirrors


async def download_tectonic():
    bin_dir = get_bin_dir()
    target = detect_platform()

    async with httpx.AsyncClient(timeout=30) as client:
        resp = await client.get(
            "https://api.github.com/repos/tectonic-typesetting/tectonic/releases/latest",
            headers={"Accept": "application/vnd.github+json"},
        )
        if resp.status_code != 200:
            raise Exception(f"获取 GitHub Release 信息失败 (HTTP {resp.status_code})")
        data = resp.json()
        version = data["tag_name"].replace("tectonic@", "")

    filename, urls = get_download_urls(version, target)
    dl_path = os.path.join(bin_dir, filename)

    last_error = None
    for url in urls:
        try:
            async with httpx.AsyncClient(timeout=600, follow_redirects=True) as client:
                resp = await client.get(url)
                if resp.status_code == 200:
                    with open(dl_path, "wb") as f:
                        f.write(resp.content)
                    last_error = None
                    break
            last_error = f"HTTP {resp.status_code} from {url}"
        except Exception as e:
            last_error = str(e)

    if last_error:
        raise Exception(f"下载失败，请检查网络连接。\n{last_error}")

    if filename.endswith(".tar.gz"):
        with tarfile.open(dl_path, "r:gz") as tf:
            tf.extractall(bin_dir)
    elif filename.endswith(".zip"):
        with zipfile.ZipFile(dl_path, "r") as zf:
            zf.extractall(bin_dir)

    os.remove(dl_path)
    tectonic_path = os.path.join(bin_dir, "tectonic")
    if not os.path.exists(tectonic_path):
        raise Exception("解压后未找到 tectonic 可执行文件")

    st = os.stat(tectonic_path)
    os.chmod(tectonic_path, st.st_mode | stat.S_IEXEC | stat.S_IXGRP | stat.S_IXOTH)

    return {
        "version": version,
        "path": tectonic_path,
        "message": f"Tectonic {version} 安装成功！",
    }


def compile_local(latex: str, engine: str, bin_path: str):
    workdir = tempfile.mkdtemp(prefix="latex_")
    tex_path = os.path.join(workdir, "paper.tex")
    pdf_path = os.path.join(workdir, "paper.pdf")

    try:
        with open(tex_path, "w", encoding="utf-8") as f:
            f.write(latex)

        if engine == "tectonic":
            proc = subprocess.run(
                [bin_path, "-X", "compile", tex_path],
                capture_output=True, text=True, timeout=120, cwd=workdir,
            )
            log = proc.stderr or proc.stdout or ""
        else:
            for _ in range(2):
                proc = subprocess.run(
                    [bin_path, "-interaction=nonstopmode", "-output-directory", workdir, tex_path],
                    capture_output=True, text=True, timeout=60, cwd=workdir,
                )
            log = proc.stderr or proc.stdout or ""

        if not os.path.exists(pdf_path):
            raise Exception(f"{engine} 编译失败\n{log[-2000:]}")

        with open(pdf_path, "rb") as f:
            pdf_b64 = base64.b64encode(f.read()).decode()

        return {"pdf_base64": pdf_b64, "log": log[-3000:]}
    finally:
        shutil.rmtree(workdir, ignore_errors=True)


def compile(latex: str):
    engine, path = find_compiler()
    if engine:
        result = compile_local(latex, engine, path)
        result["engine"] = engine
        return result

    install_hints = [
        f"  • {c['label']}: {c['note']}" for c in COMPILERS
    ]
    raise Exception(
        "未找到任何 LaTeX 编译器。\n\n"
        "请安装以下任一工具：\n"
        + "\n".join(install_hints)
        + "\n\n安装后重启服务即可使用。"
    )
