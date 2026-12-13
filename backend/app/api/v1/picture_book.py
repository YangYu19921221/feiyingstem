"""绘本(2026-12-10,规则见 services/picture_book.py)

老师   GET/POST /teacher/picture-books、GET/PUT/DELETE /teacher/picture-books/{id}、
       POST /teacher/picture-books/{id}/publish、POST /teacher/picture-books/{id}/pages/{pid}/redo
学生   GET /student/picture-books、GET /student/picture-books/{id}
管理   GET/PUT /admin/picture-book、POST /admin/picture-book/pages/{id}/redo|drop
挂在 api/v1/tutor.py 的三个 router 上,不为它改 main.py(生产 main.py 有 drift)
"""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import or_
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.auth import get_current_admin, get_current_student, require_role
from app.core.actor import acting_user
from app.core.database import get_db
from app.core.timeutil import utc_now
from app.models.picture_book import PictureBook, PictureBookPage
from app.models.user import User
from app.services import audit_log
from app.services import picture_book as pb

student_router = APIRouter()
teacher_router = APIRouter()
admin_router = APIRouter()

_staff = require_role("teacher", "org_admin", "admin")


def _can_view(user: User, b: PictureBook) -> bool:
    return user.role == "admin" or b.org_id is None or b.org_id == user.org_id


def _can_edit(user: User, b: PictureBook) -> bool:
    if user.role == "admin":
        return True
    return b.org_id is not None and b.org_id == user.org_id


async def _book_for_staff(db: AsyncSession, user: User, book_id: int, edit: bool) -> PictureBook:
    b = await db.get(PictureBook, book_id)
    if b is None or b.deleted_at is not None or not _can_view(user, b):
        raise HTTPException(404, detail={"code": "not_found", "message": "没有这本绘本(可能已经删了)"})
    if edit and not _can_edit(user, b):
        raise HTTPException(403, detail={"code": "read_only", "message": "这本是平台的绘本,只能看,不能改"})
    return b


class BookIn(BaseModel):
    title: str = Field(..., max_length=200)
    characters: Optional[str] = Field(None, max_length=1000)
    text: str = Field(..., max_length=40000)


def _clean_in(body: BookIn) -> tuple[str, Optional[str], list]:
    title = " ".join((body.title or "").split())[:pb.MAX_TITLE]
    if not title:
        raise HTTPException(400, detail={"code": "bad_book", "message": "给绘本起个名字"})
    characters = " ".join((body.characters or "").split())[:pb.MAX_CHARACTERS] or None
    pages = pb.parse_text(body.text)
    try:
        pb.check_pages(pages)
    except pb.BookError as e:
        raise HTTPException(400, detail={"code": "bad_book", "message": str(e)})
    return title, characters, pages


async def _staff_out(db: AsyncSession, user: User, b: PictureBook) -> dict:
    return {**await pb.book_out(db, b, with_text=True), "can_edit": _can_edit(user, b)}


@teacher_router.get("/picture-books")
async def staff_list(db: AsyncSession = Depends(get_db), user: User = Depends(_staff)):
    where = [] if user.role == "admin" else [or_(PictureBook.org_id.is_(None), PictureBook.org_id == user.org_id)]
    items = await pb.list_books(db, where)
    for it in items:
        it["can_edit"] = user.role == "admin" or (it["org_id"] is not None and it["org_id"] == user.org_id)
    return {"items": items, "limits": {"pages": pb.MAX_PAGES, "lines": pb.MAX_LINES}}


@teacher_router.post("/picture-books")
async def staff_create(body: BookIn, request: Request, db: AsyncSession = Depends(get_db), user: User = Depends(_staff)):
    title, characters, pages = _clean_in(body)
    actor = acting_user(user)
    b = PictureBook(org_id=None if user.role == "admin" else user.org_id, title=title, characters=characters,
                    status="draft", created_by=actor.id, created_by_name=actor.full_name or actor.username)
    db.add(b)
    await db.flush()
    await pb.save_pages(db, b, pages, characters_changed=False)
    audit_log.record(db, request, user, "picture_book.create", f"建了绘本「{title}」({len(pages)} 页)",
                     target_type="picture_book", target_id=b.id)
    await db.commit()
    return await _staff_out(db, user, b)


@teacher_router.get("/picture-books/{book_id}")
async def staff_get(book_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(_staff)):
    b = await _book_for_staff(db, user, book_id, edit=False)
    await pb.touch_requested(db, b.id)
    await db.commit()
    return await _staff_out(db, user, b)


@teacher_router.put("/picture-books/{book_id}")
async def staff_update(book_id: int, body: BookIn, request: Request, db: AsyncSession = Depends(get_db),
                       user: User = Depends(_staff)):
    b = await _book_for_staff(db, user, book_id, edit=True)
    title, characters, pages = _clean_in(body)
    changed = (characters or "") != (b.characters or "")
    b.title, b.characters = title, characters
    res = await pb.save_pages(db, b, pages, characters_changed=changed)
    audit_log.record(db, request, user, "picture_book.update",
                     f"改了绘本「{title}」: {len(pages)} 页,{res['redraw']} 页要重画",
                     target_type="picture_book", target_id=b.id)
    await db.commit()
    return {**await _staff_out(db, user, b), "saved": res}


class PublishIn(BaseModel):
    published: bool


@teacher_router.post("/picture-books/{book_id}/publish")
async def staff_publish(book_id: int, body: PublishIn, request: Request, db: AsyncSession = Depends(get_db),
                        user: User = Depends(_staff)):
    b = await _book_for_staff(db, user, book_id, edit=True)
    b.status = "published" if body.published else "draft"
    b.updated_at = utc_now()
    audit_log.record(db, request, user, "picture_book.publish",
                     f"绘本「{b.title}」{'发给学生' if body.published else '收回成草稿'}",
                     target_type="picture_book", target_id=b.id)
    await db.commit()
    return await _staff_out(db, user, b)


@teacher_router.delete("/picture-books/{book_id}")
async def staff_delete(book_id: int, request: Request, db: AsyncSession = Depends(get_db), user: User = Depends(_staff)):
    b = await _book_for_staff(db, user, book_id, edit=True)
    b.deleted_at = utc_now()
    for p in await pb.pages_of(db, b.id):
        pb._remove_file(p.id)
        if p.art_status in ("pending", "drawing"):
            p.art_status = "none"
    audit_log.record(db, request, user, "picture_book.delete", f"删了绘本「{b.title}」",
                     target_type="picture_book", target_id=b.id)
    await db.commit()
    return {"ok": True}


@teacher_router.post("/picture-books/{book_id}/pages/{page_id}/redo")
async def staff_redo(book_id: int, page_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(_staff)):
    b = await _book_for_staff(db, user, book_id, edit=True)
    p = await db.get(PictureBookPage, page_id)
    if p is None or p.book_id != b.id:
        raise HTTPException(404, detail={"code": "not_found", "message": "没有这一页"})
    await pb.redo_page(db, p)
    await db.commit()
    return await _staff_out(db, user, b)


@student_router.get("/picture-books")
async def student_list(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_student)):
    return {"items": [it for it in await pb.list_books(db, pb.student_visible(user.org_id)) if it["pages"]]}


@student_router.get("/picture-books/{book_id}")
async def student_get(book_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_student)):
    b = await db.get(PictureBook, book_id)
    ok = (b is not None and b.deleted_at is None and b.status == "published"
          and (b.org_id is None or b.org_id == user.org_id))
    if not ok:
        raise HTTPException(404, detail={"code": "not_found", "message": "这本绘本找不到了(老师可能收回或删掉了)"})
    await pb.touch_requested(db, b.id)
    await db.commit()
    out = await pb.book_out(db, b)
    out.pop("org_id", None)
    return out


class SettingsIn(BaseModel):
    enabled: bool
    daily_limit: int
    model: Optional[str] = None      # 不传 = 不改


@admin_router.get("/picture-book")
async def admin_state(db: AsyncSession = Depends(get_db), _admin: User = Depends(get_current_admin)):
    return await pb.admin_state(db)


@admin_router.put("/picture-book")
async def admin_save(body: SettingsIn, request: Request, db: AsyncSession = Depends(get_db),
                     admin: User = Depends(get_current_admin)):
    if not 0 <= body.daily_limit <= pb.LIMIT_MAX:
        raise HTTPException(400, f"每天最多请求几次要在 0 到 {pb.LIMIT_MAX} 之间")
    if body.model is not None and body.model.strip() and not pb.valid_model(body.model):
        raise HTTPException(400, "模型名只能是字母、数字和 . _ : -,比如 gpt-image-2.6-sunburst")
    before = await pb.get_settings(db)
    await pb.save_settings(db, body.enabled, body.daily_limit, body.model)
    after = await pb.get_settings(db)
    audit_log.record(db, request, admin, "picture_book.settings",
                     f"绘本插图: {'开' if after['enabled'] else '关'},每天最多 {after['daily_limit']} 次,模型 {after['model']}",
                     target_type="system_config", detail={"before": before, "after": after})
    await db.commit()
    return await pb.admin_state(db)


async def _admin_page(db: AsyncSession, page_id: int) -> PictureBookPage:
    p = await db.get(PictureBookPage, page_id)
    if p is None:
        raise HTTPException(404, "没有这一页")
    return p


@admin_router.post("/picture-book/pages/{page_id}/redo")
async def admin_redo(page_id: int, request: Request, db: AsyncSession = Depends(get_db),
                     admin: User = Depends(get_current_admin)):
    p = await _admin_page(db, page_id)
    await pb.redo_page(db, p)
    audit_log.record(db, request, admin, "picture_book.redo", "绘本一页重画",
                     target_type="picture_book_page", target_id=page_id, detail={"lines": p.lines})
    await db.commit()
    return await pb.admin_state(db)


@admin_router.post("/picture-book/pages/{page_id}/drop")
async def admin_drop(page_id: int, request: Request, db: AsyncSession = Depends(get_db),
                     admin: User = Depends(get_current_admin)):
    p = await _admin_page(db, page_id)
    await pb.drop_page_art(db, p)
    audit_log.record(db, request, admin, "picture_book.drop", "绘本一页不配图了",
                     target_type="picture_book_page", target_id=page_id, detail={"lines": p.lines})
    await db.commit()
    return await pb.admin_state(db)
