"""学生打开一篇阅读文章(GET /student/reading/passages/{id})。

2026-12-04 改版时实测: 这个接口每次都 500。原因是先给 view_count +1 再 commit,
updated_at 带 onupdate=func.now(),flush 之后 SQLAlchemy 把它标成过期(值在数据库里算的),
随后用 passage.__dict__ 组装响应时少了 updated_at → ValidationError。
生产 3 篇文章从没有学生答过,所以一直没人发现。
"""
import pytest
from sqlalchemy import text

from app.models.reading import QuestionOption, ReadingAssignment, ReadingPassage, ReadingQuestion
from app.models.user import User
from tests.conftest import _make_token


async def _setup(db):
    await db.execute(text(
        "INSERT INTO organizations (id, name, code, status, access_mode) "
        "VALUES (9902, '阅读测试机构', 'readorg', 'active', 'assigned')"
    ))
    teacher = User(username="tchreading", email="tchreading@example.com", hashed_password="x",
                   role="teacher", is_active=True, org_id=9902)
    student = User(username="stureading", email="stureading@example.com", hashed_password="x",
                   role="student", is_active=True, org_id=9902)
    db.add_all([teacher, student])
    await db.flush()
    passage = ReadingPassage(title="My First Day", content="Lily was nervous.\n\nShe made a friend.",
                             difficulty=2, word_count=7, created_by=teacher.id, is_public=False, org_id=9902)
    db.add(passage)
    await db.flush()
    q = ReadingQuestion(passage_id=passage.id, question_type="multiple_choice",
                        question_text="How did Lily feel?", order_index=1, points=1)
    db.add(q)
    await db.flush()
    db.add_all([
        QuestionOption(question_id=q.id, option_text="Nervous", option_label="A", is_correct=True, order_index=1),
        QuestionOption(question_id=q.id, option_text="Angry", option_label="B", is_correct=False, order_index=2),
    ])
    db.add(ReadingAssignment(passage_id=passage.id, student_id=student.id, teacher_id=teacher.id))
    await db.commit()
    return passage.id, _make_token(student.id)


@pytest.mark.asyncio
async def test_student_can_open_assigned_passage_and_answers_stay_hidden(client, db_session):
    pid, token = await _setup(db_session)
    r = await client.get(f"/api/v1/student/reading/passages/{pid}", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["title"] == "My First Day"
    assert d["updated_at"]
    assert d["view_count"] == 1
    opts = d["questions"][0]["options"]
    assert [o["option_label"] for o in opts] == ["A", "B"]
    # 学生端不能拿到正确答案
    assert all(o["is_correct"] is False for o in opts)

    # 再打开一次还是 200,次数累加
    r2 = await client.get(f"/api/v1/student/reading/passages/{pid}", headers={"Authorization": f"Bearer {token}"})
    assert r2.status_code == 200, r2.text
    assert r2.json()["view_count"] == 2
