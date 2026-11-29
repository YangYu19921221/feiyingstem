"""填句学情(services/sentencefill_report.py)

锁住:
1. 写错分五类: 词形没变对(并分出复数 / 三单)、拼错、填成别的词、拼得差很远、没写出来
2. 「后来写对了」看之后的第一次作答;时间范围外的作答不算进正确率
3. 完成度: 学过八成的单元算「在学」,做完填句的算完成,没例句的单元不算
4. 老师只看本班;学生不能看老师的接口
5. 「提示之后」上报: 同一个 client_batch_id 只记一次、改对了不存第二次写的、词不存在 404、老师不能报
"""
from datetime import datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select

from app.core import tenancy
from app.models.learning import LearningProgress, LearningRecord, WordMastery
from app.models.organization import Organization
from app.models.sentencefill import SentenceFillRetry
from app.models.user import Class, ClassStudent, User
from app.models.word import Unit, UnitWord, Word, WordBook, WordDefinition
from app.services.sentencefill_report import classify_wrong
from tests.conftest import _make_token

T = "/api/v1/teacher/sentencefill-report"
S = "/api/v1/student/sentencefill"

WORDS = [  # (词, 词性, 例句)
    ("chore", "n.", "I do my chores before I play games."),
    ("help", "v.", "He always helps others."),
    ("climb", "v.", "The monkey can climb the tall tree."),
    ("busy", "adj.", "My mother is busy in the kitchen now."),
    ("thousand", "num.", "There are one thousand books in our school library."),
]


def H(tok):
    return {"Authorization": f"Bearer {tok}"}


@pytest.fixture
async def world(db_session):
    tenancy._org_cache.clear()
    o = Organization(name="填句机构", code="SFR01", status="active")
    db_session.add(o)
    await db_session.flush()
    t = User(username="sf_t", email="sf_t@e.com", hashed_password="x", role="teacher", is_active=True, org_id=o.id)
    t2 = User(username="sf_t2", email="sf_t2@e.com", hashed_password="x", role="teacher", is_active=True, org_id=o.id)
    s = User(username="sf_s", email="sf_s@e.com", hashed_password="x", role="student", is_active=True, org_id=o.id,
             full_name="小红")
    s2 = User(username="sf_s2", email="sf_s2@e.com", hashed_password="x", role="student", is_active=True,
              org_id=o.id, full_name="小刚")
    db_session.add_all([t, t2, s, s2])
    await db_session.flush()
    c = Class(name="二班", teacher_id=t.id, org_id=o.id)
    db_session.add(c)
    await db_session.flush()
    db_session.add_all([ClassStudent(class_id=c.id, student_id=s.id, is_active=True),
                        ClassStudent(class_id=c.id, student_id=s2.id, is_active=True)])
    b = WordBook(name="四上", org_id=None)
    db_session.add(b)
    await db_session.flush()
    u1 = Unit(book_id=b.id, unit_number=1, name="Unit 1")
    u2 = Unit(book_id=b.id, unit_number=2, name="Unit 2")
    u3 = Unit(book_id=b.id, unit_number=3, name="Unit 3")   # 没有例句: 学过也不算进完成度
    db_session.add_all([u1, u2, u3])
    await db_session.flush()
    ids = {}
    for i, (w, pos, sent) in enumerate(WORDS):
        word = Word(word=w)
        db_session.add(word)
        await db_session.flush()
        db_session.add(WordDefinition(word_id=word.id, part_of_speech=pos, meaning="意思", example_sentence=sent,
                                      example_translation="翻译", is_primary=True))
        db_session.add(UnitWord(unit_id=u1.id, word_id=word.id, order_index=i))
        ids[w] = word.id
    for unit, words in ((u2, ["apple", "pear"]), (u3, ["one", "two"])):
        for i, w in enumerate(words):
            word = Word(word=w)
            db_session.add(word)
            await db_session.flush()
            db_session.add(WordDefinition(word_id=word.id, meaning="意思", is_primary=True,
                                          example_sentence="I like apples." if unit is u2 else None))
            db_session.add(UnitWord(unit_id=unit.id, word_id=word.id, order_index=i))
            ids[w] = word.id
    await db_session.commit()
    return {"t": _make_token(t.id), "t2": _make_token(t2.id), "s": _make_token(s.id), "s2": _make_token(s2.id),
            "sid": s.id, "sid2": s2.id, "book": b.id, "u1": u1.id, "u2": u2.id, "u3": u3.id, "ids": ids}


def _rec(sid, wid, ok, ans=None, at=None):
    return LearningRecord(user_id=sid, word_id=wid, learning_mode="sentencefill", is_correct=ok, user_answer=ans,
                          time_spent=20_000, created_at=at or datetime.utcnow())


def test_classify_wrong_types():
    known = {"cook", "park"}
    assert classify_wrong("chore", WORDS[0][2], "chore", known, "n.")["code"] == "form"
    c = classify_wrong("help", WORDS[1][2], "help", known, "v.")
    assert c["form_kind"] == "third" and c["base"] and c["expected"] == "helps"
    assert classify_wrong("chore", WORDS[0][2], "chore", known, "n.")["form_kind"] == "plural"
    assert classify_wrong("jump", "The dog is jumping on the bed.", "jump", known, "v.")["form_kind"] == "ing"
    assert classify_wrong("climb", WORDS[2][2], "cliam", known)["code"] == "spelling"
    # 句子里抄来的词 / 词库里有的词 = 填成了别的词
    assert classify_wrong("busy", WORDS[3][2], "kitchen", known)["code"] == "other_word"
    assert classify_wrong("busy", WORDS[3][2], "cook", known)["code"] == "other_word"
    assert classify_wrong("thousand", WORDS[4][2], "cilmetrwe", known)["code"] == "far"
    # 只敲了一两个字母、空着 = 没写出来
    assert classify_wrong("restaurant", "We eat at the restaurant.", "k", known)["code"] == "blank"
    assert classify_wrong("busy", WORDS[3][2], None, known)["code"] == "blank"
    # 句子要原形: 加了 s 是「不该变的变了」,词干一样但拼错了还是拼错(sometims 不是变形)
    c = classify_wrong("toilet", "Where is the toilet?", "toilets", known)
    assert c["code"] == "form" and c["form_kind"] == "extra"
    assert classify_wrong("sometimes", "I sometimes read books.", "sometims", known)["code"] == "spelling"
    # 句子要变形、变错了形 = 词形没变对
    assert classify_wrong("run", "He is running fast.", "runing", known, "v.")["code"] == "form"
    # 大小写不算: 句首的 Whose 写成 whoes 还是拼错
    assert classify_wrong("whose", "Whose bag is this?", "whoes", known)["code"] == "spelling"


async def test_student_report_types_later_right_and_completion(client: AsyncClient, world, db_session):
    d = world
    sid, ids = d["sid"], d["ids"]
    old = datetime.utcnow() - timedelta(days=3)
    db_session.add_all([
        _rec(sid, ids["chore"], False, "chore", old),
        _rec(sid, ids["help"], False, "help", old),
        _rec(sid, ids["climb"], False, "cliam", old),
        _rec(sid, ids["busy"], False, "kitchen", old),
        _rec(sid, ids["thousand"], False, None, old),
        _rec(sid, ids["climb"], True, None, datetime.utcnow()),        # 后来写对了
        _rec(sid, ids["chore"], True, None, datetime.utcnow() - timedelta(days=60)),  # 范围外,不算
    ])
    # Unit 1 填句做了没做完;Unit 2 学全了没做填句;Unit 3 学全了但没例句
    for w in ("apple", "pear", "one", "two") + tuple(x[0] for x in WORDS):
        db_session.add(WordMastery(user_id=sid, word_id=ids[w], last_practiced_at=datetime.utcnow()))
    db_session.add(LearningProgress(user_id=sid, book_id=d["book"], unit_id=d["u1"], learning_mode="sentencefill",
                                    is_completed=False, last_studied_at=datetime.utcnow()))
    db_session.add(SentenceFillRetry(user_id=sid, word_id=ids["climb"], unit_id=d["u1"], fixed=True,
                                     created_at=datetime.utcnow()))
    db_session.add(SentenceFillRetry(user_id=sid, word_id=ids["busy"], unit_id=d["u1"], fixed=False,
                                     second_answer="cook", created_at=datetime.utcnow()))
    await db_session.commit()

    r = (await client.get(f"{T}/students/{sid}", headers=H(d["t"]))).json()
    s = r["summary"]
    assert s["answers"] == 6 and s["first_right"] == 1          # 60 天前那条不算
    assert s["retry_fixed"] == 1 and s["retry_revealed"] == 1
    types = {e["code"]: e["times"] for e in r["error_types"]}
    assert types == {"form": 2, "spelling": 1, "other_word": 1, "blank": 1}
    assert {k["kind"] for k in r["form_kinds"]} == {"plural", "third"}
    assert r["base_form"] == 2
    words = {w["word"]: w for w in r["words"]}
    assert words["climb"]["later_right"] is True and words["chore"]["later_right"] is False
    assert words["help"]["expected"] == "helps" and "____" in words["help"]["sentence"]
    assert r["words"][-1]["word"] == "climb"                     # 后来写对的排最后
    status = {u["unit"]: u["status"] for u in r["units"]}
    assert status == {"Unit 1": "doing", "Unit 2": "todo"}        # Unit 3 没例句,不算
    assert s["units_eligible"] == 2 and s["units_done"] == 0 and s["completion"] == 0
    assert any("Unit 2" in a for a in r["advice"])


async def test_completed_unit_counts_done(client: AsyncClient, world, db_session):
    d = world
    db_session.add(_rec(d["sid"], d["ids"]["chore"], True))
    db_session.add(LearningProgress(user_id=d["sid"], book_id=d["book"], unit_id=d["u1"], learning_mode="sentencefill",
                                    is_completed=True, completed_at=datetime.utcnow(), last_studied_at=datetime.utcnow()))
    await db_session.commit()
    r = (await client.get(f"{T}/students/{d['sid']}", headers=H(d["t"]))).json()
    assert r["summary"]["units_done"] == 1 and r["summary"]["completion"] == 1
    assert r["units"][0]["status"] == "done"


async def test_only_own_class_and_staff(client: AsyncClient, world):
    d = world
    assert (await client.get(f"{T}/students/{d['sid']}", headers=H(d["t2"]))).status_code == 403
    assert (await client.get(f"{T}/students/{d['sid']}", headers=H(d["s"]))).status_code == 403
    assert (await client.get(f"{T}/class", headers=H(d["s"]))).status_code == 403
    assert (await client.get(f"{T}/class?days=5", headers=H(d["t"]))).status_code == 400


async def test_class_overview_hard_words_and_status(client: AsyncClient, world, db_session):
    d = world
    ids = d["ids"]
    for sid in (d["sid"], d["sid2"]):
        db_session.add(_rec(sid, ids["help"], False, "help"))
    # 小红答满 10 题、只对 3 题 → 要关注
    for i in range(9):
        db_session.add(_rec(d["sid"], ids["climb"], i < 3, None if i < 3 else "clim"))
    await db_session.commit()
    r = (await client.get(f"{T}/class", headers=H(d["t"]))).json()
    assert r["hard_words"][0]["word"] == "help" and r["hard_words"][0]["students_wrong"] == 2
    assert r["hard_words"][0]["expected"] == "helps"
    assert r["counts"] == {"all": 2, "attention": 1, "not_started": 0, "ok": 1}
    assert r["students"][0]["name"] == "小红" and r["students"][0]["attention"]
    only = (await client.get(f"{T}/class?status=attention", headers=H(d["t"]))).json()
    assert [s["name"] for s in only["students"]] == ["小红"]
    assert {e["code"] for e in r["error_types"]} == {"form", "spelling"}
    # 老师 2 没有这个班
    r2 = (await client.get(f"{T}/class", headers=H(d["t2"]))).json()
    assert r2["class_total"] == 0


async def test_retry_report(client: AsyncClient, world, db_session):
    d = world
    from sqlalchemy import text
    # 幂等去重表: 生产由 database_schema.sql 建,模型里没有(同 test_sentence_learning)
    await db_session.execute(text(
        "CREATE TABLE IF NOT EXISTS client_submit_dedup (batch_id VARCHAR(80) PRIMARY KEY, "
        "user_id INTEGER, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)"))
    await db_session.commit()
    wid = d["ids"]["climb"]
    body = {"word_id": wid, "unit_id": d["u1"], "fixed": True, "second_answer": "climb", "client_batch_id": "b-1"}
    assert (await client.post(f"{S}/retry", json=body, headers=H(d["s"]))).status_code == 200
    again = await client.post(f"{S}/retry", json=body, headers=H(d["s"]))
    assert again.json().get("duplicate") is True
    body2 = {"word_id": wid, "fixed": False, "second_answer": "  climp ", "client_batch_id": "b-2"}
    assert (await client.post(f"{S}/retry", json=body2, headers=H(d["s"]))).status_code == 200
    rows = (await db_session.execute(select(SentenceFillRetry).order_by(SentenceFillRetry.id))).scalars().all()
    assert [(r.fixed, r.second_answer) for r in rows] == [(True, None), (False, "climp")]
    assert (await client.post(f"{S}/retry", json={**body2, "word_id": 999999, "client_batch_id": "b-3"},
                              headers=H(d["s"]))).status_code == 404
    assert (await client.post(f"{S}/retry", json={**body2, "client_batch_id": "b-4"},
                              headers=H(d["t"]))).status_code == 403


async def test_studied_units_same_both_ways(world, db_session, monkeypatch):
    """一个孩子走 IN 一批批查、全班走物化子查询(_COVER_SQL),两条路算出来必须一样"""
    from app.services import sentencefill_report as sr
    d = world
    for w in ("apple", "pear", "one", "chore", "help", "climb", "busy", "thousand"):
        db_session.add(WordMastery(user_id=d["sid"], word_id=d["ids"][w], last_practiced_at=datetime.utcnow()))
    # 小刚 40 天前学完的 Unit 2,今天复习碰到了(last_practiced_at 是今天): 不算「近 30 天在学」
    db_session.add(WordMastery(user_id=d["sid2"], word_id=d["ids"]["apple"], last_practiced_at=datetime.utcnow(),
                               created_at=datetime.utcnow() - timedelta(days=40)))
    db_session.add(WordMastery(user_id=d["sid2"], word_id=d["ids"]["pear"], last_practiced_at=datetime.utcnow(),
                               created_at=datetime.utcnow() - timedelta(days=40)))
    await db_session.commit()
    since = datetime.utcnow() - timedelta(days=30)
    small = await sr._studied_units(db_session, [d["sid"], d["sid2"]], since)
    monkeypatch.setattr(sr, "BIG_ROSTER", 0)
    big = await sr._studied_units(db_session, [d["sid"], d["sid2"]], since)
    assert dict(small) == dict(big)
    # Unit 3 只学了 1/2 不到八成;小刚 40 天前学的 Unit 2 不在近 30 天里
    assert small[d["sid"]] == {d["u1"], d["u2"]} and d["sid2"] not in small
    # 「全部」从填句上线那天算: 上线前学完的单元不算(当时没有填句可做)
    monkeypatch.setattr(sr, "BIG_ROSTER", 20)
    monkeypatch.setattr(sr, "FILL_START", datetime.utcnow() - timedelta(days=60))
    assert (await sr._studied_units(db_session, [d["sid2"]], None))[d["sid2"]] == {d["u2"]}
    monkeypatch.setattr(sr, "FILL_START", datetime.utcnow() - timedelta(days=10))
    assert d["sid2"] not in await sr._studied_units(db_session, [d["sid2"]], None)
