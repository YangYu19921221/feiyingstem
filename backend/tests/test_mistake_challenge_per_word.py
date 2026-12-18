"""错题闯关按词算(2026-12-18,用户「错一个就要从头来,错的要留在最后集中处理」)。

以前一关 10 个词要第一次全对才算通关,错一个整关重打,写对的 9 个也要陪着重写。
现在: 第一次就写对的词当场攻克;写错的留在错题本,下次闯关再考。
页面上写错的词在这一关最后集中再写一遍,那几遍看过答案,不交给后端。
"""
import pytest
import pytest_asyncio
from sqlalchemy import select, text

from app.models.user import User
from tests.conftest import _make_token

from app.models.learning import ChallengeReview, LearningRecord, WordMastery
from app.models.word import Word, WordDefinition


@pytest_asyncio.fixture
async def stu(db_session):
    """挂在 active 机构下的学生(org_id 为空会被机构到期闸门挡成 402)"""
    await db_session.execute(text(
        "INSERT INTO organizations (id, name, code, status, access_mode) "
        "VALUES (9902, '测试机构', 'mkorg', 'active', 'assigned')"
    ))
    u = User(username="mkstudent", email="mkstudent@example.com", hashed_password="x",
             role="student", full_name="Mk Student", is_active=True, org_id=9902)
    db_session.add(u)
    await db_session.commit()
    await db_session.refresh(u)
    return _make_token(u.id), u.id


async def _mistakes(db, user_id: int, texts: list[str]) -> list[int]:
    ids = []
    for t in texts:
        w = Word(word=t, difficulty=2)
        db.add(w)
        await db.flush()
        db.add(WordDefinition(word_id=w.id, meaning=f"{t} 的意思", part_of_speech="n."))
        db.add(LearningRecord(user_id=user_id, word_id=w.id, learning_mode="spelling", is_correct=False))
        ids.append(w.id)
    await db.commit()
    return ids


async def _level(db, user_id: int, word_id: int) -> int:
    m = (await db.execute(select(WordMastery).where(
        WordMastery.user_id == user_id, WordMastery.word_id == word_id))).scalar_one_or_none()
    return (m.mastery_level or 0) if m else 0


async def _reviewed(db, user_id: int, word_id: int) -> bool:
    r = (await db.execute(select(ChallengeReview).where(
        ChallengeReview.user_id == user_id, ChallengeReview.word_id == word_id))).scalar_one_or_none()
    return r is not None


@pytest.mark.asyncio
async def test_first_try_right_words_are_cleared_even_if_one_is_wrong(client, db_session, stu):
    token, uid = stu
    a, b, c = await _mistakes(db_session, uid, ["apple", "banana", "cherry"])
    h = {"Authorization": f"Bearer {token}"}

    r = await client.post("/api/v1/student/mistake-book/challenge-submit", headers=h, json={
        "level": 1,
        "answers": [
            {"word_id": a, "user_answer": "apple"},
            {"word_id": b, "user_answer": "banan"},
            {"word_id": c, "user_answer": "cherry"},
        ],
    })
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["passed"] is False
    assert body["correct_count"] == 2 and body["total_count"] == 3
    assert [w["word_id"] for w in body["wrong_words"]] == [b]

    # 写对的两个当场攻克,不用陪着写错的那个重打
    db_session.expire_all()
    assert await _level(db_session, uid, a) >= 4
    assert await _level(db_session, uid, c) >= 4
    assert await _reviewed(db_session, uid, a) and await _reviewed(db_session, uid, c)
    # 写错的留在错题本
    assert await _level(db_session, uid, b) < 4
    assert not await _reviewed(db_session, uid, b)

    # 下次闯关只剩写错的那个
    r = await client.get("/api/v1/student/mistake-book/challenge-levels", headers=h)
    assert r.status_code == 200, r.text
    left = [w["word_id"] for lv in r.json()["levels"] for w in lv["words"]]
    assert left == [b]


@pytest.mark.asyncio
async def test_same_word_twice_counts_once(client, db_session, stu):
    """页面只交第一次写的;就算一个词传了两遍(老页面 / 重放),也只认第一条"""
    token, uid = stu
    (a,) = await _mistakes(db_session, uid, ["orange"])
    h = {"Authorization": f"Bearer {token}"}

    r = await client.post("/api/v1/student/mistake-book/challenge-submit", headers=h, json={
        "level": 1,
        "answers": [
            {"word_id": a, "user_answer": "orang"},
            {"word_id": a, "user_answer": "orange"},
        ],
    })
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["correct_count"] == 0 and body["total_count"] == 1
    db_session.expire_all()
    assert await _level(db_session, uid, a) < 4
    rec = (await db_session.execute(select(LearningRecord).where(
        LearningRecord.user_id == uid, LearningRecord.word_id == a,
        LearningRecord.learning_mode == "spelling"))).scalars().all()
    # 造数据那 1 条 + 这次交的 1 条
    assert len(rec) == 2


@pytest.mark.asyncio
async def test_all_right_still_passes(client, db_session, stu):
    token, uid = stu
    a, b = await _mistakes(db_session, uid, ["grape", "lemon"])
    h = {"Authorization": f"Bearer {token}"}
    r = await client.post("/api/v1/student/mistake-book/challenge-submit", headers=h, json={
        "level": 1,
        "answers": [{"word_id": a, "user_answer": "grape"}, {"word_id": b, "user_answer": "lemon"}],
    })
    assert r.status_code == 200, r.text
    assert r.json()["passed"] is True
    db_session.expire_all()
    assert await _level(db_session, uid, a) >= 4 and await _level(db_session, uid, b) >= 4
