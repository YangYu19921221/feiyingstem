"""填句学情接口(2026-11-29)。数从 services/sentencefill_report 出,这里只管谁能看

- 老师 GET  /teacher/sentencefill-report/students/{id}?days=30   一个学生的完整版(只本班)
- 老师 GET  /teacher/sentencefill-report/class?days=30&class_id=&q=&status=&page=&page_size=
                                                                全班(分页 / 搜名字 / 按班 / 按状态)+ 全班最多人错的词、各单元做完几人
- 学生 POST /student/sentencefill/retry                         第一次写错之后,看提示改对了还是看了答案(填句页自己报)

挂在 content_homework 的 teacher_router / student_router 上,main.py 不动。
"""
from __future__ import annotations

import time
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.auth import get_current_student, get_current_user
from app.core.database import get_db
from app.models.sentencefill import SentenceFillRetry
from app.models.user import User
from app.models.word import Word
from app.services import sentencefill_report as sr

teacher_router = APIRouter(prefix="/sentencefill-report")
student_router = APIRouter(prefix="/sentencefill")

DAYS_ALLOWED = (7, 30, 90, 0)
PAGE_SIZES = (20, 50, 100)
STATUS = ("all", "attention", "not_started", "ok")


def _days(days: int) -> int:
    if days not in DAYS_ALLOWED:
        raise HTTPException(status_code=400, detail="时间范围只能选 7 天 / 30 天 / 90 天 / 全部")
    return days


def _staff(user: User) -> None:
    if user.role not in ("teacher", "org_admin", "admin"):
        raise HTTPException(status_code=403, detail="只有老师能看填句学情")


async def _roster(db: AsyncSession, user: User) -> dict[int, str] | None:
    """老师本班学生 {id: 名字};平台 admin 返回 None(不限)"""
    if user.role == "admin":
        return None
    from app.api.v1.teacher._permissions import get_my_class_student_ids
    ids = await get_my_class_student_ids(db, user.id)
    if not ids:
        return {}
    return {u.id: (u.full_name or u.username) for u in (await db.execute(
        select(User).where(User.id.in_(ids)))).scalars()}


@teacher_router.get("/students/{student_id}")
async def teacher_student_report(student_id: int, days: int = Query(sr.DAYS), db: AsyncSession = Depends(get_db),
                                 user: User = Depends(get_current_user)):
    _staff(user)
    days = _days(days)
    roster = await _roster(db, user)
    if roster is not None and student_id not in roster:
        raise HTTPException(status_code=403, detail="只能看你班上学生的填句学情")
    stu = (await db.execute(select(User).where(User.id == student_id))).scalar_one_or_none()
    if stu is None or stu.role != "student":
        raise HTTPException(status_code=404, detail="学生不存在")
    out = await sr.build(db, student_id, days)
    out["student"] = {"id": stu.id, "name": stu.full_name or stu.username}
    return out


# 全班算一次要把每个学生都过一遍,翻页 / 换筛选不该每次重算: 同一个老师 + 时间范围 + 班级 60 秒内复用。
# 只是性能缓存,过期了重算,不影响对错;每个进程各一份
_CACHE: dict[tuple, tuple[float, dict]] = {}
_CACHE_TTL = 60
_CACHE_MAX = 64


async def _my_classes(db: AsyncSession, user: User) -> list[dict]:
    from app.models.user import Class, ClassStudent
    rows = (await db.execute(
        select(Class.id, Class.name, func.count(ClassStudent.id))
        .join(ClassStudent, (ClassStudent.class_id == Class.id) & ClassStudent.is_active.is_(True), isouter=True)
        .where(Class.teacher_id == user.id).group_by(Class.id).order_by(Class.id))).all()
    return [{"id": i, "name": n, "students": c} for i, n, c in rows]


async def _class_roster(db: AsyncSession, user: User, class_id: Optional[int]) -> dict[int, str]:
    roster = await _roster(db, user) or {}
    if class_id is None:
        return roster
    from app.models.user import Class, ClassStudent
    ids = {sid for (sid,) in (await db.execute(
        select(ClassStudent.student_id).join(Class, Class.id == ClassStudent.class_id)
        .where(Class.id == class_id, Class.teacher_id == user.id, ClassStudent.is_active.is_(True)))).all()}
    return {k: v for k, v in roster.items() if k in ids}


@teacher_router.get("/class")
async def teacher_class_report(
    days: int = Query(sr.DAYS),
    class_id: Optional[int] = Query(None),
    q: Optional[str] = Query(None, max_length=50),
    status: str = Query("all"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """全班。排序: 要关注的在前(正确率从低到高)→ 没做过的 → 其余。
    全班统计(最多人错的词、写错类型、各单元)按**当前班级**算,不跟着搜索 / 状态 / 翻页变"""
    _staff(user)
    days = _days(days)
    if status not in STATUS:
        raise HTTPException(status_code=400, detail="筛选条件不对")
    if page_size not in PAGE_SIZES:
        raise HTTPException(status_code=400, detail="每页只能 20 / 50 / 100 人")
    if await _roster(db, user) is None:
        raise HTTPException(status_code=400, detail="平台管理员没有班级,请从学生详情页看单个学生")
    classes = await _my_classes(db, user)
    if class_id is not None and class_id not in {c["id"] for c in classes}:
        raise HTTPException(status_code=403, detail="只能看你自己的班级")

    key = (user.id, days, class_id)
    hit = _CACHE.get(key)
    if hit and time.monotonic() - hit[0] < _CACHE_TTL:
        full = hit[1]
    else:
        roster = await _class_roster(db, user, class_id)
        full = await sr.class_overview(db, list(roster), roster, days)
        if len(_CACHE) >= _CACHE_MAX:
            _CACHE.pop(min(_CACHE, key=lambda k: _CACHE[k][0]), None)
        _CACHE[key] = (time.monotonic(), full)

    every = full["students"]
    rows = every
    if q and q.strip():
        needle = q.strip().lower()
        rows = [r for r in rows if needle in (r["name"] or "").lower()]
    if status == "attention":
        rows = [r for r in rows if r["attention"]]
    elif status == "not_started":
        rows = [r for r in rows if not r["has_data"]]
    elif status == "ok":
        rows = [r for r in rows if r["has_data"] and not r["attention"]]
    total = len(rows)
    pages = max(1, (total + page_size - 1) // page_size)
    page = min(page, pages)
    return {
        "days": days, "class_id": class_id, "classes": classes,
        "summary": full["summary"], "error_types": full["error_types"], "form_kinds": full["form_kinds"],
        "hard_words": full["hard_words"], "units": full["units"],
        "class_total": len(every),
        "counts": {"all": len(every), "attention": sum(1 for r in every if r["attention"]),
                   "not_started": sum(1 for r in every if not r["has_data"]),
                   "ok": sum(1 for r in every if r["has_data"] and not r["attention"])},
        "total": total, "page": page, "pages": pages, "page_size": page_size,
        "students": rows[(page - 1) * page_size: page * page_size],
    }


class RetryIn(BaseModel):
    word_id: int
    unit_id: Optional[int] = None
    fixed: bool
    second_answer: Optional[str] = Field(None, max_length=200)
    client_batch_id: Optional[str] = None


@student_router.post("/retry")
async def report_retry(data: RetryIn, db: AsyncSession = Depends(get_db),
                       user: User = Depends(get_current_student)):
    """第一次写错、进了「再写一次」之后的结果。只给老师的学情用,不进正确率 / 掌握度"""
    from app.api.v1.student.learning_records import claim_client_batch
    if (await db.execute(select(Word.id).where(Word.id == data.word_id))).scalar_one_or_none() is None:
        raise HTTPException(status_code=404, detail="单词不存在")
    if not await claim_client_batch(db, data.client_batch_id, user.id):
        return {"ok": True, "duplicate": True}
    second = (data.second_answer or "").strip()[:100] or None
    db.add(SentenceFillRetry(user_id=user.id, word_id=data.word_id, unit_id=data.unit_id, fixed=data.fixed,
                             second_answer=None if data.fixed else second, created_at=datetime.utcnow()))
    await db.commit()
    return {"ok": True}
