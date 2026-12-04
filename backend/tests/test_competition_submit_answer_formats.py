"""单词竞赛交答案(POST /competition/submit-answer)要认得题库里三种答案写法。

2026-12-04 改版实测: 本机库副本里 10 道选择题的 correct_answer 存的是原样字母 "B",
旧代码对选择题一律 json.loads → 每交一题都 500;AI 出的填空题存 JSON 字符串 "\"because\"",
带选项的阅读题存 {"answer": "B"},旧代码拿原文比 → 永远判错;而且答题记录表的 CHECK 不认 reading,
阅读题每交一次都 500(现在按 choice 记)。
"""
import json

import pytest
from sqlalchemy import text

from app.models.competition import CompetitionQuestion, CompetitionQuestionOption
from app.models.user import User
from app.models.word import Word
from tests.conftest import _make_token


async def _setup(db):
    await db.execute(text(
        "INSERT INTO organizations (id, name, code, status, access_mode) "
        "VALUES (9903, '竞赛测试机构', 'comporg', 'active', 'assigned')"
    ))
    teacher = User(username="tchcomp", email="tchcomp@example.com", hashed_password="x", role="teacher", is_active=True, org_id=9903)
    student = User(username="stucomp", email="stucomp@example.com", hashed_password="x", role="student", is_active=True, org_id=9903)
    db.add_all([teacher, student])
    await db.flush()
    # 每道题一个词: 防作弊规则不许 5 秒内重复答同一个词
    words = [Word(word=w) for w in ("melon", "lemon", "because", "since", "sweet")]
    db.add_all(words)
    await db.flush()
    pool = iter(words)

    def q(qtype, answer, options=None):
        row = CompetitionQuestion(question_type=qtype, content=f"{qtype} 题", correct_answer=answer,
                                  difficulty="easy", word_id=next(pool).id, created_by=teacher.id)
        db.add(row)
        return row, options or []

    made = [
        q("choice", "B", ["西瓜", "甜瓜", "柠檬", "芒果"]),                      # 原样字母
        q("choice", json.dumps({"answer": "B"}), ["西瓜", "甜瓜", "柠檬", "芒果"]),  # 老师网页 / AI
        q("fill_blank", json.dumps("because")),                                  # AI 填空
        q("fill_blank", "because"),                                              # 老师手填
        q("reading", json.dumps({"answer": "B"}), ["cheap", "red and sweet", "mum likes them"]),
    ]
    await db.flush()
    for row, opts in made:
        for i, label in enumerate(opts):
            db.add(CompetitionQuestionOption(question_id=row.id, option_key="ABCD"[i], option_text=label,
                                             is_correct=(i == 1), display_order=i + 1))
    await db.commit()
    return [row.id for row, _ in made], _make_token(student.id)


async def _submit(client, token, qid, answer):
    return await client.post(
        "/api/v1/competition/submit-answer",
        json={"question_id": qid, "user_answer": answer, "time_spent_ms": 4000, "season_id": 1},
        headers={"Authorization": f"Bearer {token}"},
    )


@pytest.mark.asyncio
async def test_choice_with_plain_letter_answer_does_not_crash(client, db_session):
    ids, token = await _setup(db_session)
    r = await _submit(client, token, ids[0], "B")
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["result"]["is_correct"] is True
    assert d["correct_answer"] == {"key": "B", "text": "甜瓜"}

    r = await _submit(client, token, ids[1], "a")
    assert r.status_code == 200, r.text
    assert r.json()["result"]["is_correct"] is False
    assert r.json()["correct_answer"] == {"key": "B", "text": "甜瓜"}


@pytest.mark.asyncio
async def test_fill_blank_and_reading_json_answers_are_judged(client, db_session):
    ids, token = await _setup(db_session)
    r = await _submit(client, token, ids[2], " Because ")
    assert r.status_code == 200, r.text
    assert r.json()["result"]["is_correct"] is True
    assert r.json()["correct_answer"] == "because"     # 给孩子看的是答案本身,不是一串 JSON

    r = await _submit(client, token, ids[3], "because")
    assert r.json()["result"]["is_correct"] is True

    r = await _submit(client, token, ids[4], "B")
    assert r.status_code == 200, r.text
    assert r.json()["result"]["is_correct"] is True
    assert r.json()["correct_answer"] == {"key": "B", "text": "red and sweet"}


@pytest.mark.asyncio
async def test_same_word_twice_in_5_seconds_is_400_not_500(client, db_session):
    ids, token = await _setup(db_session)
    assert (await _submit(client, token, ids[0], "B")).status_code == 200
    r = await _submit(client, token, ids[0], "B")
    assert r.status_code == 400, r.text
    assert "5秒" in r.json()["detail"]
