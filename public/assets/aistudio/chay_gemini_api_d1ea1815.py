#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Chạy prompt rà soát / thiết kế giao diện VietLabel 3.3 qua Gemini API (không cần dán tay vào AI Studio).

Chỉ dùng thư viện chuẩn của Python 3.8+. Khóa API đọc từ biến môi trường GEMINI_API_KEY
(hoặc GOOGLE_API_KEY); nếu chưa đặt, script hỏi khóa và không hiện chữ khi gõ.
Khóa KHÔNG được ghi ra tệp hay in ra màn hình.

Ví dụ (PowerShell, đặt các tệp của gói trong cùng một thư mục):
    python chay_gemini_api.py --prompt ra-soat
    python chay_gemini_api.py --prompt giao-dien
    python chay_gemini_api.py --prompt giao-dien --chi-dem-token
    python chay_gemini_api.py --danh-sach-mo-hinh
"""
import argparse
import base64
import datetime
import getpass
import glob
import json
import os
import sys
import time
import urllib.error
import urllib.request

DIR = os.path.dirname(os.path.abspath(__file__))
BUNDLE = "VietLabel-3.3-ma-nguon.txt"
PROMPTS = {
    "ra-soat": ("prompt-ra-soat-gemini.txt", False),        # (tệp prompt, có gửi ảnh giao diện không)
    "giao-dien": ("prompt-thiet-ke-giao-dien.txt", True),
}
DEFAULT_MODEL = "gemini-3.1-pro-preview"
DEFAULT_BASE = "https://generativelanguage.googleapis.com/v1beta"
CONTINUE_MARK = "CÒN TIẾP"


def log(msg):
    sys.stderr.write(msg + "\n")
    sys.stderr.flush()


def read_text(name):
    path = name if os.path.isabs(name) else os.path.join(DIR, name)
    if not os.path.isfile(path):
        sys.exit("Không thấy tệp: %s (đặt các tệp của gói cùng thư mục với script)" % path)
    with open(path, "r", encoding="utf-8") as f:
        return f.read()


def get_key():
    key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    if not key and sys.stdin.isatty():
        key = getpass.getpass("Dán khóa Gemini API (không hiện chữ), rồi Enter: ")
    key = (key or "").strip()
    if not key:
        sys.exit("Chưa có khóa. Lấy khóa ở aistudio.google.com -> Get API key, rồi đặt biến GEMINI_API_KEY.")
    return key


def call(base, key, method, path, body=None, timeout=900, retries=3):
    url = base.rstrip("/") + "/" + path.lstrip("/")
    data = None if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8")
    for attempt in range(retries + 1):
        req = urllib.request.Request(url, data=data, method=method)
        req.add_header("x-goog-api-key", key)          # khóa đi trong header, không nằm trong URL
        if data is not None:
            req.add_header("Content-Type", "application/json; charset=utf-8")
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", "replace")[:1500]
            if e.code in (429, 500, 503, 504) and attempt < retries:
                wait = 20 * (attempt + 1)
                log("Máy chủ trả %d, thử lại sau %d giây..." % (e.code, wait))
                time.sleep(wait)
                continue
            hint = {400: "yêu cầu sai hoặc mô hình không nhận kiểu dữ liệu này",
                    401: "khóa sai", 403: "khóa không có quyền / dự án chưa bật Gemini API",
                    404: "sai tên mô hình (chạy --danh-sach-mo-hinh để xem tên đúng)",
                    429: "hết hạn mức (gói miễn phí giới hạn token mỗi phút/ngày)"}.get(e.code, "")
            sys.exit("Lỗi HTTP %d %s\n%s" % (e.code, ("(" + hint + ")") if hint else "", detail))
        except urllib.error.URLError as e:
            if attempt < retries:
                log("Lỗi mạng (%s), thử lại..." % e.reason)
                time.sleep(10)
                continue
            sys.exit("Không kết nối được: %s" % e.reason)


def build_first_turn(prompt_name, send_images):
    prompt_file, wants_images = PROMPTS.get(prompt_name, (prompt_name, False))
    parts = [{"text": "Tệp đính kèm: " + BUNDLE + "\n\n" + read_text(BUNDLE)}]
    if send_images and wants_images:
        pngs = sorted(glob.glob(os.path.join(DIR, "anh-giao-dien", "*.png")))
        if not pngs:
            log("Cảnh báo: không thấy thư mục anh-giao-dien\\*.png, gửi không kèm ảnh.")
        for p in pngs:
            with open(p, "rb") as f:
                b64 = base64.b64encode(f.read()).decode("ascii")
            parts.append({"text": "Ảnh chụp giao diện: " + os.path.basename(p)})
            parts.append({"inlineData": {"mimeType": "image/png", "data": b64}})
    parts.append({"text": read_text(prompt_file)})          # câu hỏi đặt sau tài liệu dài
    return {"role": "user", "parts": parts}


def answer_text(resp):
    cands = resp.get("candidates") or []
    if not cands:
        fb = resp.get("promptFeedback") or {}
        return "", "KHÔNG CÓ CÂU TRẢ LỜI (%s)" % (fb.get("blockReason") or "không rõ lý do"), None
    c = cands[0]
    content = c.get("content") or {"role": "model", "parts": []}
    text = "".join(p.get("text", "") for p in content.get("parts", []) if not p.get("thought"))
    return text, c.get("finishReason", ""), content


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description="Chạy prompt VietLabel qua Gemini API")
    ap.add_argument("--prompt", default="ra-soat",
                    help="ra-soat | giao-dien | đường dẫn tệp prompt khác (mặc định ra-soat)")
    ap.add_argument("--model", default=os.environ.get("GEMINI_MODEL", DEFAULT_MODEL),
                    help="tên mô hình (mặc định %s)" % DEFAULT_MODEL)
    ap.add_argument("--out", help="tệp kết quả .md (mặc định ket-qua-<prompt>-<giờ>.md cạnh script)")
    ap.add_argument("--so-vong-tiep", type=int, default=3,
                    help="số lần tự gõ 'tiếp' khi Gemini dừng ở CÒN TIẾP (mặc định 3)")
    ap.add_argument("--khong-gui-anh", action="store_true", help="không gửi ảnh giao diện")
    ap.add_argument("--chi-dem-token", action="store_true", help="chỉ đếm token đầu vào, không chạy")
    ap.add_argument("--danh-sach-mo-hinh", action="store_true", help="liệt kê mô hình dùng được với khóa này")
    ap.add_argument("--base-url", default=DEFAULT_BASE, help=argparse.SUPPRESS)
    a = ap.parse_args()
    key = get_key()

    if a.danh_sach_mo_hinh:
        r = call(a.base_url, key, "GET", "models?pageSize=1000", timeout=60)
        for m in r.get("models", []):
            if "generateContent" in m.get("supportedGenerationMethods", []):
                print("%-45s vào %8s  ra %6s token" % (m["name"].replace("models/", ""),
                      m.get("inputTokenLimit", "?"), m.get("outputTokenLimit", "?")))
        return

    first = build_first_turn(a.prompt, not a.khong_gui_anh)
    model_path = "models/" + a.model.replace("models/", "")

    if a.chi_dem_token:
        r = call(a.base_url, key, "POST", model_path + ":countTokens", {"contents": [first]}, timeout=120)
        print("Token đầu vào (%s): %s" % (a.model, r.get("totalTokens")))
        return

    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M")
    tag = a.prompt if a.prompt in PROMPTS else os.path.splitext(os.path.basename(a.prompt))[0]
    out = a.out or os.path.join(DIR, "ket-qua-%s-%s.md" % (tag, stamp))
    history = [first]
    sections = []
    usage_total = {"vào": 0, "ra": 0, "suy nghĩ": 0}
    for rnd in range(a.so_vong_tiep + 1):
        log("Vòng %d: gửi tới %s, có thể mất vài phút..." % (rnd + 1, a.model))
        t0 = time.time()
        resp = call(a.base_url, key, "POST", model_path + ":generateContent", {"contents": history})
        text, finish, content = answer_text(resp)
        u = resp.get("usageMetadata") or {}
        usage_total["vào"] += u.get("promptTokenCount", 0)
        usage_total["ra"] += u.get("candidatesTokenCount", 0)
        usage_total["suy nghĩ"] += u.get("thoughtsTokenCount", 0)
        log("  xong sau %.0f giây, kết thúc: %s, token vào %s / ra %s" % (
            time.time() - t0, finish, u.get("promptTokenCount"), u.get("candidatesTokenCount")))
        sections.append(text if text else "_(%s)_" % finish)
        if content is None:
            break
        history.append({"role": "model", "parts": content.get("parts", [])})   # giữ nguyên, kể cả thoughtSignature
        need_more = CONTINUE_MARK in text[-400:] or finish == "MAX_TOKENS"
        if not need_more or rnd == a.so_vong_tiep:
            break
        history.append({"role": "user", "parts": [{"text": "tiếp"}]})

    header = ["# Kết quả Gemini: %s" % tag, "",
              "- Mô hình: %s" % a.model,
              "- Thời điểm: %s" % datetime.datetime.now().strftime("%d/%m/%Y %H:%M"),
              "- Token: vào %d, ra %d, suy nghĩ %d (cộng mọi vòng)" % (
                  usage_total["vào"], usage_total["ra"], usage_total["suy nghĩ"]),
              "- Lưu ý: Gemini có thể trích sai số dòng; đối chiếu với mã thật trước khi sửa.", ""]
    with open(out, "w", encoding="utf-8") as f:
        f.write("\n".join(header) + "\n" + "\n\n---\n\n".join(sections) + "\n")
    print("Đã lưu: " + out)


if __name__ == "__main__":
    main()
