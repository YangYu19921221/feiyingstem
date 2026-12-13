"""绘本(2026-12-10)

用户发了两段别家 App 的录屏(Polly 一句一页的跟读绘本、Sam and Jesse 一页几段的点读绘本)→「教师端上传…生成对应的图片,
录音这些后面考虑」→「绘本这个是单独的模块,image2.6 根据短语单词现场生图」→「如果是句子呢,可能一个模块有多张图」
→ 选了「老师传句子或小故事」「老师自己分页」。

1. **一本绘本 = 老师写的几页**: 英文一行一句,中文写在下一行(或同一行用 | 隔开),**空一行 = 下一页**(parse_text)。
   一页最多 MAX_LINES 句,一本最多 MAX_PAGES 页。存成 picture_books + picture_book_pages(lines = [{en, zh}])。
2. **每页一张图**: 出图模型(默认 gpt-image-2.6-sunburst,低画质,横图)按这一页的英文画,**图里不让写字**(AI 写字会拼错),
   字都在网页上显示。老师可以写一句「书里的角色」(Polly 是一只彩色的鹦鹉),每页画图都带上。
   **第 1 页画好以后,后面的页拿第 1 页当参考图**(/v1/images/edits),同一本书里角色和画风一致;参考图那条路不通就退回普通出图。
   所以同一本书第 1 页先画,别的页等它画完(或画不出)再画。
3. **改了字只重画改了的页**: 每页记下画图时的文字 + 角色的散列(art_key)。保存时文字一样的页沿用原来的图,
   不一样的页重新排队;改了「角色」或第 1 页的图换了 = 整本重画(参考图变了)。
4. **花钱有上限**: 中转按请求次数扣钱(超时、被拒的那次也扣),按「今天请求了几次」限(默认 200 ≈ 6 美元,管理端可改),
   到了上限当天不再画,第二天接着。中转钱包低于 30 美元 / Key 失效(tutor_relay_health 的检查结果)不画 —— 和小鹰老师共用钱包,
   先保孩子问问题。401/402/403 停 PAUSE_SEC。502 / 503 多半是中转拒了这段文字: 第二次换成只给大意的说法。
   MAX_ROUNDS 轮都不成记 failed,老师 / 管理员能「重画」。敏感内容不画(none),那一页只有字。
   Key 用画记忆图那一行(image_tutor),模型单独定(那一行的模型是给记忆图用的)。
5. **谁能看、谁能改**: 老师建的书归他的机构(org_id);同机构的老师 / 机构管理员都能改,平台管理员建的(org_id NULL)只有平台管理员能改。
   学生看得到 = 已发布 + 没删 + (本机构或平台的)。PictureBook 不是租户锚点表,机构过滤一律显式写。
6. **图存哪**: UPLOAD_DIR/picture-book/{页 id}.jpg(经 /api/v1/files 公开 —— 只有画面,没有孩子的信息,和书封同性质),
   先写临时文件再换名;地址带 ?v=内容散列(/api/v1/files 是一年 immutable 缓存)。
7. **学生读**: 一句一句读(声音和每个词的时间来自 /pronunciation/read-along),正在读的那句整块亮、句子里读到的词也亮;
   一页读完自动翻下一页(能关)。不写学习记录、不算分。录音跟读打分以后再做。
"""
from __future__ import annotations

import asyncio
import base64
import hashlib
import io
import json
import logging
import os
import re
import time
from uuid import uuid4
from datetime import timedelta
from typing import Optional

import httpx
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.shared_store import store
from app.core.timeutil import local_today, utc_now
from app.models.picture_book import PictureBook, PictureBookPage
from app.models.system_config import SystemConfig

logger = logging.getLogger(__name__)

SETTINGS_KEY = "picture_book_settings"
DEFAULT_MODEL = "gpt-image-2.6-sunburst"
_MODEL_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{1,79}$")
DEFAULT_LIMIT = 200            # 每天最多请求几次出图(一次约 0.03 美元)
LIMIT_MAX = 2000
MAX_PAGES = 40
MAX_LINES = 6
MAX_LINE_LEN = 240
MAX_TITLE = 60
MAX_CHARACTERS = 200
TICK_SEC = 5
MAX_PARALLEL = 3
CALLS_PER_ROUND = 3
MAX_ROUNDS = 3
RETRY_SEC = 600
STALE_SEC = 900                # drawing 超过这么久 = 进程重启丢了,放回去
PAUSE_SEC = 1800
TIMEOUT_SEC = 300
OUT_W, OUT_H = 1280, 720
SUBDIR = "picture-book"
URL_PREFIX = f"/api/v1/files/{SUBDIR}/"
STORE_DAY = "picbook:calls:{day}"
STORE_PAUSE = "picbook:pause"
ADMIN_DROP = "管理员说这一页不配图"

STYLE = ("Style: warm hand-drawn children's picture book illustration, colored pencil and soft watercolor on textured paper, "
         "friendly cute characters, bright cheerful colors, simple uncluttered background. "
         "Wide landscape 16:9 composition. ")
NO_TEXT = "There is no text at all in the picture: no letters, no words, no numbers, no signs, no captions, no speech bubbles. "

# 和 11-07 全库配图(frontend/.impeccable/mocks/word-art/tools/gen_all.py)同一份名单
SENSITIVE_EN = re.compile(
    r"\b(suicid\w*|rape[ds]?|rapist|murder\w*|corpse|cadaver|heroin|cocaine|opium|marijuana|narcotic\w*|"
    r"porn\w*|prostitut\w*|brothel|sexual\w*|intercourse|erotic\w*|nude|naked|genocide|massacre|tortur\w*|"
    r"terroris\w*|behead\w*|slaughter\w*|abortion|overdose|self-harm|anal|anus|penis|vagina|nigger\w*|negro)\b", re.I)
SENSITIVE_CN = re.compile(r"自杀|强奸|强暴|谋杀|凶杀|尸体|毒品|海洛因|可卡因|鸦片|大麻|色情|淫|妓|卖淫|性交|性行为|裸体|屠杀|酷刑|"
                          r"恐怖分子|恐怖主义|处决|斩首|堕胎|吸毒|上吊")

_CJK = re.compile(r"[㐀-鿿]")
_LATIN = re.compile(r"[A-Za-z]")

_running: set[asyncio.Task] = set()
_loop_task: Optional[asyncio.Task] = None
# 测试里换成共用测试会话的工厂
session_factory = None


def _session():
    if session_factory is not None:
        return session_factory()
    from app.core.database import AsyncSessionLocal
    return AsyncSessionLocal()


def new_client() -> httpx.AsyncClient:
    """trust_env=False: 本机 SOCKS 代理会让 httpx 崩"""
    return httpx.AsyncClient(timeout=httpx.Timeout(TIMEOUT_SEC, connect=15.0), trust_env=False, follow_redirects=True)


class BookError(ValueError):
    """老师写的内容不合格(带一句能照着改的话)"""


# ---------------------------------------------------------------- 设置

async def _settings_row(db: AsyncSession) -> Optional[SystemConfig]:
    return (await db.execute(select(SystemConfig).where(SystemConfig.config_key == SETTINGS_KEY))).scalar_one_or_none()


async def get_settings(db: AsyncSession) -> dict:
    row = await _settings_row(db)
    out = {"enabled": True, "daily_limit": DEFAULT_LIMIT, "model": DEFAULT_MODEL}
    if row and row.config_value:
        try:
            data = json.loads(row.config_value)
        except ValueError:
            data = {}
        if isinstance(data, dict):
            if isinstance(data.get("enabled"), bool):
                out["enabled"] = data["enabled"]
            v = data.get("daily_limit")
            if isinstance(v, int) and not isinstance(v, bool) and 0 <= v <= LIMIT_MAX:
                out["daily_limit"] = v
            m = data.get("model")
            if isinstance(m, str) and _MODEL_RE.match(m.strip()):
                out["model"] = m.strip()
    return out


def valid_model(m: Optional[str]) -> bool:
    return bool(_MODEL_RE.match((m or "").strip()))


async def save_settings(db: AsyncSession, enabled: bool, daily_limit: int, model: Optional[str] = None) -> None:
    cur = await get_settings(db)
    cur.update(enabled=enabled, daily_limit=daily_limit, model=(model or "").strip() or cur["model"])
    value = json.dumps(cur)
    row = await _settings_row(db)
    if row is None:
        db.add(SystemConfig(config_key=SETTINGS_KEY, config_value=value, config_type="json",
                            description="绘本插图: 开没开、每天最多请求几次出图、出图模型"))
    else:
        row.config_value = value


def _day_key() -> str:
    return STORE_DAY.format(day=local_today().isoformat())


async def calls_today() -> int:
    try:
        return int(await store.get(_day_key()) or 0)
    except (TypeError, ValueError):
        return 0


async def pause_reason() -> Optional[str]:
    return await store.get(STORE_PAUSE)


async def wallet_problem() -> Optional[str]:
    """中转钱包 / Key 的上次检查(tutor_relay_health,30 分钟一次)说不能画就不画"""
    from app.services import tutor_relay_health as rh
    raw = await store.get(rh.STORE_KEY)
    if not raw:
        return None
    try:
        pic = (json.loads(raw) or {}).get("picture") or {}
    except ValueError:
        return None
    if pic.get("status") == "invalid":
        return "画图的 Key 失效了"
    if pic.get("status") in ("empty", "low"):
        return f"中转钱包只剩 {pic.get('balance')} 美元,先留给小鹰老师,充值后自动接着画"
    return None


# ---------------------------------------------------------------- 老师写的字 → 页

def _clean(s: str) -> str:
    return " ".join((s or "").replace("’", "'").replace("　", " ").split()).strip()


def parse_text(text: str) -> list[list[dict]]:
    """老师贴的一段字 → [[{en, zh}, …], …](一个内层列表 = 一页)

    - 英文一行一句;中文写在它下一行,或者同一行用 | / Tab 隔开
    - 空一行 = 下一页
    - 一行里只有中文: 算上一句英文的翻译(上一句已经有翻译就并上去)
    """
    pages: list[list[dict]] = []
    cur: list[dict] = []
    for raw in (text or "").replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        line = raw.strip()
        if not line:
            if cur:
                pages.append(cur)
                cur = []
            continue
        parts = [p for p in re.split(r"\s*[|｜\t]\s*", line) if p.strip()]
        if len(parts) >= 2 and _LATIN.search(parts[0]) and _CJK.search(" ".join(parts[1:])):
            cur.append({"en": _clean(parts[0]), "zh": _clean(" ".join(parts[1:]))})
        elif _CJK.search(line) and not _LATIN.search(re.sub(r"[A-Za-z]+\s*[㐀-鿿]", "", line)):
            if cur:
                cur[-1]["zh"] = _clean(((cur[-1].get("zh") or "") + " " + line))
            # 第一行就是中文(没有英文可挂): 丢掉
        else:
            cur.append({"en": _clean(line), "zh": ""})
    if cur:
        pages.append(cur)
    return pages


def check_pages(pages: list[list[dict]]) -> None:
    if not pages:
        raise BookError("一句英文都没有: 英文一行一句,空一行就是下一页")
    if len(pages) > MAX_PAGES:
        raise BookError(f"一本最多 {MAX_PAGES} 页,现在 {len(pages)} 页。分成两本吧")
    for i, p in enumerate(pages, 1):
        if len(p) > MAX_LINES:
            raise BookError(f"第 {i} 页有 {len(p)} 句,一页最多 {MAX_LINES} 句。在中间空一行分成两页")
        for ln in p:
            if not _LATIN.search(ln["en"]):
                raise BookError(f"第 {i} 页「{ln['en'][:20]}」里没有英文")
            if len(ln["en"]) > MAX_LINE_LEN or len(ln.get("zh") or "") > MAX_LINE_LEN:
                raise BookError(f"第 {i} 页有一句太长(超过 {MAX_LINE_LEN} 个字),拆成两句")


def to_text(pages: list[list[dict]]) -> str:
    """页 → 老师编辑框里的字(和 parse_text 互逆)"""
    out = []
    for p in pages:
        out.append("\n".join(f"{ln['en']} | {ln['zh']}" if ln.get("zh") else ln["en"] for ln in p))
    return "\n\n".join(out)


def is_sensitive(lines: list[dict], characters: Optional[str] = None) -> bool:
    en = " ".join(ln.get("en", "") for ln in lines) + " " + (characters or "")
    zh = " ".join(ln.get("zh", "") for ln in lines)
    return bool(SENSITIVE_EN.search(en) or SENSITIVE_CN.search(en) or SENSITIVE_CN.search(zh))


def page_key(lines: list[dict], characters: Optional[str], ref_url: Optional[str]) -> str:
    raw = json.dumps([ln["en"] for ln in lines], ensure_ascii=False) + "|" + (characters or "") + "|" + (ref_url or "")
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()


def build_prompt(lines: list[dict], characters: Optional[str], with_ref: bool, variant: int) -> str:
    """variant 0 = 原句;1 = 只给中文大意(中转把某些英文当成「改图」指令整条拒)"""
    en = " ".join(ln["en"] for ln in lines)[:600]
    zh = " ".join(ln.get("zh") or "" for ln in lines).strip()[:300]
    if variant >= 1 and zh:
        scene = f"The scene of this page (in Chinese): {zh}. "
    else:
        scene = f"Illustrate this page of the story: \"{en}\". " + (f"(Chinese meaning: {zh}) " if zh else "")
    who = f"Characters in this book: {characters.strip()[:MAX_CHARACTERS]}. " if (characters or "").strip() else ""
    ref = ("Keep exactly the same characters, character designs, colors and art style as the reference picture; "
           "only the scene changes. " if with_ref else "")
    return ("A page of a children's English picture book. " + scene + who + ref
            + "Show clearly what the words describe so a child can understand them from the picture. "
              "Friendly, no violence, no scary content. " + NO_TEXT + STYLE)


def process(raw: bytes) -> bytes:
    """出图回来的图(中转不认 size,一般是 1672×941 横图)→ 1280×720 JPEG,居中裁成 16:9"""
    from PIL import Image, ImageOps

    img = Image.open(io.BytesIO(raw))
    if img.mode in ("RGBA", "LA", "P"):
        img = img.convert("RGBA")
        bg = Image.new("RGB", img.size, (255, 255, 255))
        bg.paste(img, mask=img.split()[-1])
        img = bg
    else:
        img = img.convert("RGB")
    out = ImageOps.fit(img, (OUT_W, OUT_H), Image.LANCZOS, centering=(0.5, 0.45))
    buf = io.BytesIO()
    out.save(buf, "JPEG", quality=84, optimize=True)
    return buf.getvalue()


def _art_dir() -> str:
    return os.path.join(settings.UPLOAD_DIR, SUBDIR)


def _art_path(page_id: int) -> str:
    return os.path.join(_art_dir(), f"{page_id}.jpg")


def _remove_file(page_id: int) -> None:
    try:
        os.remove(_art_path(page_id))
    except OSError:
        pass


# ---------------------------------------------------------------- 书

async def pages_of(db: AsyncSession, book_id: int) -> list[PictureBookPage]:
    return list((await db.execute(
        select(PictureBookPage).where(PictureBookPage.book_id == book_id)
        .order_by(PictureBookPage.order_index, PictureBookPage.id)
    )).scalars().all())


def _queue(p: PictureBookPage, now, sensitive: bool) -> None:
    _remove_file(p.id) if p.id else None
    p.art_url, p.art_key, p.art_attempts, p.art_reason, p.claimed_at, p.done_at = None, None, 0, None, None, None
    if sensitive:
        p.art_status, p.art_reason, p.requested_at = "none", "这一页的字里有不适合画的内容,不配图", None
    else:
        p.art_status, p.requested_at = "pending", now


async def save_pages(db: AsyncSession, book: PictureBook, pages: list[list[dict]], characters_changed: bool) -> dict:
    """按新的字重排页: 文字一样的页沿用原来的行(图不动),不一样的重画。返回 {kept, redraw}"""
    check_pages(pages)
    old = await pages_of(db, book.id)
    first_id = old[0].id if old else None
    by_text: dict[str, list[PictureBookPage]] = {}
    for p in old:
        by_text.setdefault(json.dumps([ln["en"] for ln in p.lines], ensure_ascii=False), []).append(p)
    now = utc_now()
    kept = redraw = 0
    used: set[int] = set()
    new_rows: list[PictureBookPage] = []
    for i, lines in enumerate(pages):
        key = json.dumps([ln["en"] for ln in lines], ensure_ascii=False)
        cands = [p for p in by_text.get(key, []) if p.id not in used]
        if cands:
            p = cands[0]
            used.add(p.id)
            p.order_index, p.lines = i, lines          # 中文改了也存上(不用重画)
            sensitive = is_sensitive(lines, book.characters)
            ref_changed = i > 0 and new_rows[0].id != first_id
            if p.art_reason != ADMIN_DROP and (
                sensitive != (p.art_status == "none") or
                (not sensitive and (characters_changed or ref_changed))
            ):
                _queue(p, now, sensitive)
                redraw += 1
            else:
                kept += 1
        else:
            p = PictureBookPage(book_id=book.id, order_index=i, lines=lines)
            db.add(p)
            _queue(p, now, is_sensitive(lines, book.characters))
            redraw += 1
        new_rows.append(p)
    for p in old:
        if p.id not in used:
            _remove_file(p.id)
            await db.delete(p)
    await db.flush()
    book.updated_at = now
    return {"kept": kept, "redraw": redraw}


def page_out(p: PictureBookPage, enabled: bool) -> dict:
    state = {"ok": "ok", "none": "none", "failed": "failed"}.get(p.art_status, "drawing" if enabled else "off")
    return {"id": p.id, "lines": p.lines, "art_state": state,
            "image_url": p.art_url if p.art_status == "ok" else None,
            "art_reason": p.art_reason if p.art_status in ("failed", "none") else None}


async def _can_draw(db: AsyncSession) -> bool:
    from app.services import word_picture as wp

    st = await get_settings(db)
    return (st["enabled"] and st["daily_limit"] > await calls_today()
            and not await pause_reason() and not await wallet_problem()
            and await wp.image_conf(db) is not None)


async def book_out(db: AsyncSession, b: PictureBook, *, with_text: bool = False) -> dict:
    rows = await pages_of(db, b.id)
    active = any(p.art_status == "pending" for p in rows) and await _can_draw(db)
    pages = [page_out(p, active or p.art_status == "drawing") for p in rows]
    out = {"id": b.id, "title": b.title, "characters": b.characters, "status": b.status,
           "org_id": b.org_id, "created_by_name": b.created_by_name,
           "updated_at": b.updated_at.isoformat() if b.updated_at else None,
           "pages": pages, "drawing": sum(1 for p in pages if p["art_state"] == "drawing")}
    if with_text:
        out["text"] = to_text([p["lines"] for p in pages])
    return out


def summary_out(b: PictureBook, counts: dict) -> dict:
    return {"id": b.id, "title": b.title, "status": b.status, "org_id": b.org_id,
            "created_by_name": b.created_by_name,
            "updated_at": b.updated_at.isoformat() if b.updated_at else None,
            "pages": counts.get("pages", 0), "drawn": counts.get("ok", 0), "drawing": counts.get("drawing", 0),
            "cover": counts.get("cover")}


async def list_books(db: AsyncSession, where) -> list[dict]:
    books = list((await db.execute(select(PictureBook).where(PictureBook.deleted_at.is_(None), *where)
                                   .order_by(PictureBook.updated_at.desc(), PictureBook.id.desc()))).scalars().all())
    if not books:
        return []
    ids = [b.id for b in books]
    counts: dict[int, dict] = {i: {"pages": 0, "ok": 0, "drawing": 0, "cover": None} for i in ids}
    for p in (await db.execute(select(PictureBookPage).where(PictureBookPage.book_id.in_(ids))
                               .order_by(PictureBookPage.book_id, PictureBookPage.order_index))).scalars().all():
        c = counts[p.book_id]
        c["pages"] += 1
        if p.art_status == "ok":
            c["ok"] += 1
            c["cover"] = c["cover"] or p.art_url
        elif p.art_status in ("pending", "drawing"):
            c["drawing"] += 1
            if p.art_status == "drawing":
                c["inflight"] = c.get("inflight", 0) + 1
    if any(c["drawing"] for c in counts.values()) and not await _can_draw(db):
        for c in counts.values():
            c["drawing"] = c.get("inflight", 0)
    return [summary_out(b, counts[b.id]) for b in books]


def student_visible(org_id: Optional[int]):
    return [PictureBook.status == "published",
            or_(PictureBook.org_id.is_(None), PictureBook.org_id == org_id) if org_id is not None
            else PictureBook.org_id.is_(None)]


async def touch_requested(db: AsyncSession, book_id: int) -> None:
    """有人打开了这本: 还没画的页排到最前"""
    now = utc_now()
    await db.execute(update(PictureBookPage).where(
        PictureBookPage.book_id == book_id, PictureBookPage.art_status == "pending",
        or_(PictureBookPage.requested_at.is_(None), PictureBookPage.requested_at < now - timedelta(minutes=5))
    ).values(requested_at=now))


# ---------------------------------------------------------------- 画

class ImageApiError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(f"{status} {message}")
        self.status = status


async def _read_image(c: httpx.AsyncClient, r: httpx.Response) -> bytes:
    if r.status_code != 200:
        raise ImageApiError(r.status_code, "插图服务未完成请求")
    d = (r.json().get("data") or [{}])[0]
    if d.get("b64_json"):
        return base64.b64decode(d["b64_json"])
    if d.get("url"):
        img = await c.get(d["url"])
        img.raise_for_status()
        return img.content
    raise ImageApiError(0, "没有返回图片")


async def request_image(conf: dict, prompt: str, ref: Optional[bytes] = None) -> bytes:
    body = {"model": conf["model"], "prompt": prompt, "n": 1, "size": "1536x1024", "quality": conf["quality"]}
    hdr = {"Authorization": f"Bearer {conf['key']}"}
    async with new_client() as c:
        if ref is not None:
            r = await c.post(f"{conf['base']}/v1/images/edits", headers=hdr,
                             data={k: str(v) for k, v in body.items()},
                             files={"image": ("ref.jpg", ref, "image/jpeg")})
        else:
            r = await c.post(f"{conf['base']}/v1/images/generations", headers=hdr, json=body)
        return await _read_image(c, r)


def _write(page_id: int, data: bytes) -> None:
    os.makedirs(_art_dir(), exist_ok=True)
    path = _art_path(page_id)
    tmp = path + ".tmp"
    with open(tmp, "wb") as f:
        f.write(data)
    os.replace(tmp, path)          # 正在看的孩子不会取到半张图


async def _first_page(db: AsyncSession, book_id: int) -> Optional[PictureBookPage]:
    return (await db.execute(select(PictureBookPage).where(PictureBookPage.book_id == book_id)
                             .order_by(PictureBookPage.order_index, PictureBookPage.id).limit(1))).scalar_one_or_none()


async def draw(page_id: int, claim_key: Optional[str] = None) -> str:
    """画一页(已经认领成 drawing)。返回: ok / retry / failed / limit / paused / gone"""
    from app.services import word_picture as wp

    async with _session() as db:
        p = await db.get(PictureBookPage, page_id)
        if p is None or p.art_status != "drawing" or (claim_key is not None and p.art_key != claim_key):
            return "gone"
        # 同一个页 id 可能在上一次请求返回前已重画或重新认领。
        owned = (PictureBookPage.id == page_id, PictureBookPage.art_status == "drawing",
                 PictureBookPage.claimed_at == p.claimed_at, PictureBookPage.art_key == p.art_key)
        attempt = (p.art_attempts or 0) + 1
        book = await db.get(PictureBook, p.book_id)
        if book is None or book.deleted_at is not None:
            p.art_status = "none"
            await db.commit()
            return "gone"
        conf = await wp.image_conf(db)
        st = await get_settings(db)
        lines, characters = list(p.lines), book.characters
        first = await _first_page(db, p.book_id)
        ref_url = first.art_url if first is not None and first.id != p.id and first.art_status == "ok" else None
        ref_bytes = None
        if ref_url and first is not None:
            try:
                with open(_art_path(first.id), "rb") as f:
                    ref_bytes = f.read()
            except OSError:
                ref_bytes, ref_url = None, None

    async def put_back(**values) -> bool:
        async with _session() as db2:
            result = await db2.execute(update(PictureBookPage).where(*owned).values(**values))
            await db2.commit()
            return bool(result.rowcount)

    if conf is None or not st["enabled"] or await pause_reason() or await wallet_problem():
        await put_back(art_status="pending", claimed_at=None)
        return "paused"
    conf = {**conf, "model": st["model"], "quality": "low"}
    variant, last_err, calls, use_ref = 0, "", 0, ref_bytes is not None
    for _ in range(CALLS_PER_ROUND):
        if calls:
            async with _session() as db:
                if not (await db.execute(select(PictureBookPage.id).where(*owned))).scalar_one_or_none():
                    return "gone"
                st = await get_settings(db)
                current = await wp.image_conf(db)
            if not st["enabled"] or not current or await pause_reason() or await wallet_problem():
                await put_back(art_status="pending", claimed_at=None, art_calls=PictureBookPage.art_calls + calls)
                return "paused"
            conf = {**current, "model": st["model"], "quality": "low"}
        if not await store.incr_if_below(_day_key(), st["daily_limit"], 2 * 86400):
            await put_back(art_status="pending", claimed_at=None, art_calls=PictureBookPage.art_calls + calls)
            return "limit"
        calls += 1
        try:
            raw = await request_image(conf, build_prompt(lines, characters, use_ref, variant),
                                      ref_bytes if use_ref else None)
            data = await asyncio.to_thread(process, raw)
        except ImageApiError as e:
            last_err = str(e)[:300]
            if e.status in (401, 402, 403):
                await store.set(STORE_PAUSE, f"中转回 {e.status},暂停 {PAUSE_SEC // 60} 分钟: {last_err[:120]}", PAUSE_SEC)
                await put_back(art_status="pending", claimed_at=None, art_calls=PictureBookPage.art_calls + calls)
                return "paused"
            if use_ref:
                use_ref = False         # 参考图那条路不通(中转不支持 / 拒了): 退回普通出图
            elif e.status in (502, 503):
                variant = 1             # 多半是中转拒了这段文字,换成只给大意
            continue
        except Exception as e:  # noqa: BLE001 超时 / 连不上 / 图坏了
            last_err = f"插图服务暂时没有返回可用的图片 ({type(e).__name__})"
            continue
        async with _session() as db:
            # 先用带认领条件的更新锁住该行,确认仍属于本次任务才替换文件。
            url = f"{URL_PREFIX}{page_id}.jpg?v={hashlib.md5(data).hexdigest()[:8]}"
            result = await db.execute(update(PictureBookPage).where(*owned).values(
                art_status="ok", art_url=url, art_reason=None, done_at=utc_now(),
                art_key=page_key(lines, characters, ref_url if use_ref else None),
                art_calls=PictureBookPage.art_calls + calls))
            if not result.rowcount:
                return "gone"
            await asyncio.to_thread(_write, page_id, data)
            await db.commit()
        return "ok"
    failed = attempt >= MAX_ROUNDS
    if not await put_back(art_status="failed" if failed else "pending", art_attempts=attempt,
                          art_reason=last_err or "没画出来", claimed_at=utc_now(),
                          art_calls=PictureBookPage.art_calls + calls):
        return "gone"
    return "failed" if failed else "retry"


async def claim(db: AsyncSession, room: int, keys: Optional[dict[int, str]] = None) -> list[int]:
    """认领几页来画: 有人在等的先画;每本书第 1 页先画,别的页等第 1 页画完(或画不出)再画(要拿它当参考图)"""
    if room <= 0:
        return []
    now = utc_now()
    await db.execute(update(PictureBookPage).where(
        PictureBookPage.art_status == "drawing", PictureBookPage.claimed_at < now - timedelta(seconds=STALE_SEC)
    ).values(art_status="pending"))
    rows = (await db.execute(
        select(PictureBookPage.id, PictureBookPage.book_id, PictureBookPage.order_index)
        .join(PictureBook, PictureBook.id == PictureBookPage.book_id)
        .where(PictureBook.deleted_at.is_(None), PictureBookPage.art_status == "pending",
               or_(PictureBookPage.art_attempts == 0, PictureBookPage.claimed_at.is_(None),
                   PictureBookPage.claimed_at < now - timedelta(seconds=RETRY_SEC)))
        .order_by(PictureBookPage.requested_at.is_(None), PictureBookPage.requested_at.desc(),
                  PictureBookPage.book_id, PictureBookPage.order_index)
        .limit(200)
    )).all()
    firsts: dict[int, tuple[int, str]] = {}
    for bid in {r[1] for r in rows}:
        f = await _first_page(db, bid)
        if f is not None:
            firsts[bid] = (f.id, f.art_status)
    ids = []
    for pid, bid, _order in rows:
        fid, fstatus = firsts.get(bid, (pid, "ok"))
        if pid != fid and fstatus in ("pending", "drawing"):
            continue
        ids.append(pid)
        if len(ids) >= room:
            break
    got = []
    for i in ids:
        key = uuid4().hex
        r = await db.execute(update(PictureBookPage).where(PictureBookPage.id == i, PictureBookPage.art_status == "pending")
                             .values(art_status="drawing", claimed_at=now, art_key=key))
        if r.rowcount:
            got.append(i)
            if keys is not None:
                keys[i] = key
    await db.commit()
    return got


async def tick() -> None:
    """后台循环每几秒调一次: 有空位就开画"""
    from app.services import word_picture as wp

    async with _session() as db:
        st = await get_settings(db)
        if not st["enabled"] or st["daily_limit"] <= 0 or await calls_today() >= st["daily_limit"]:
            return
        if await pause_reason() or await wallet_problem() or await wp.image_conf(db) is None:
            return
        keys: dict[int, str] = {}
        ids = await claim(db, MAX_PARALLEL - len(_running), keys)
    for i in ids:
        task = asyncio.create_task(_draw_logged(i, keys[i]))
        _running.add(task)
        task.add_done_callback(_running.discard)


async def _draw_logged(page_id: int, key: str) -> None:
    try:
        r = await draw(page_id, key)
        if r not in ("ok", "retry", "limit"):
            logger.info("绘本插图 %s: %s", page_id, r)
    except Exception:  # noqa: BLE001
        logger.exception("绘本插图 %s 出错", page_id)
        try:
            async with _session() as db:
                p = await db.get(PictureBookPage, page_id)
                if not p or p.art_status != "drawing" or p.art_key != key:
                    return
                attempt = p.art_attempts + 1
                await db.execute(update(PictureBookPage).where(
                    PictureBookPage.id == page_id, PictureBookPage.art_status == "drawing",
                    PictureBookPage.art_key == key).values(
                        art_status="failed" if attempt >= MAX_ROUNDS else "pending",
                        art_reason="插图保存失败", claimed_at=utc_now(), art_attempts=attempt))
                await db.commit()
        except Exception:  # noqa: BLE001
            pass


async def tick_quietly() -> None:
    try:
        await tick()
    except asyncio.CancelledError:
        raise
    except Exception:  # noqa: BLE001
        logger.exception("绘本插图调度出错")


def start_background() -> None:
    """主进程起一个后台循环(sentence_speech.speech_loop 开头调,和 COS 同步一样不为它改 main.py)"""
    global _loop_task
    if _loop_task is not None and not _loop_task.done():
        return

    async def _loop():
        while True:
            await tick_quietly()
            await asyncio.sleep(TICK_SEC)

    _loop_task = asyncio.create_task(_loop())


async def redo_page(db: AsyncSession, p: PictureBookPage) -> None:
    book = await db.get(PictureBook, p.book_id)
    if book is None or book.deleted_at is not None:
        return
    now = utc_now()
    _queue(p, now, is_sensitive(p.lines, book.characters))
    if p.order_index == 0 and p.art_status == "pending":
        for other in await pages_of(db, p.book_id):
            if other.id != p.id and other.art_status != "none":
                _queue(other, now, is_sensitive(other.lines, book.characters))


# ---------------------------------------------------------------- 管理员

def art_out(p: PictureBookPage, title: Optional[str]) -> dict:
    return {"id": p.id, "book_id": p.book_id, "book_title": title, "text": " ".join(ln["en"] for ln in p.lines)[:160],
            "status": p.art_status, "reason": p.art_reason, "url": p.art_url, "calls": p.art_calls or 0,
            "done_at": p.done_at.isoformat() if p.done_at else None}


async def admin_state(db: AsyncSession) -> dict:
    from app.services import word_picture as wp

    st = await get_settings(db)
    counts = dict((await db.execute(select(PictureBookPage.art_status, func.count())
                                    .join(PictureBook, PictureBook.id == PictureBookPage.book_id)
                                    .where(PictureBook.deleted_at.is_(None))
                                    .group_by(PictureBookPage.art_status))).all())
    books = int((await db.execute(select(func.count()).select_from(PictureBook)
                                  .where(PictureBook.deleted_at.is_(None)))).scalar() or 0)

    async def rows(status: str, order, n: int):
        return [art_out(p, t) for p, t in (await db.execute(
            select(PictureBookPage, PictureBook.title).join(PictureBook, PictureBook.id == PictureBookPage.book_id)
            .where(PictureBookPage.art_status == status, PictureBook.deleted_at.is_(None)).order_by(*order).limit(n)
        )).all()]

    stop = await pause_reason() or await wallet_problem()
    if stop is None and await wp.image_conf(db) is None:
        stop = "没配画图的 Key(「AI 学习助手」卡片里「画单词记忆图」那一栏)"
    return {"enabled": st["enabled"], "daily_limit": st["daily_limit"], "model": st["model"],
            "calls_today": await calls_today(), "stopped": stop, "books": books,
            "counts": {k: int(counts.get(k, 0)) for k in ("pending", "drawing", "ok", "failed", "none")},
            "recent": await rows("ok", (PictureBookPage.done_at.desc(), PictureBookPage.id.desc()), 24),
            "failed": await rows("failed", (PictureBookPage.id.desc(),), 20)}


async def drop_page_art(db: AsyncSession, p: PictureBookPage) -> None:
    _remove_file(p.id)
    p.art_status, p.art_url, p.art_reason, p.done_at = "none", None, ADMIN_DROP, utc_now()
