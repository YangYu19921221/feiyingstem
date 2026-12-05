"""选词填空的词库要写句子里要的那个词形。

2026-12-05 用户反馈: 老师布置的填空作业「选的这个词时态这些都不对」。
例句是「He always helps others.」,挖掉的是 helps,词库里却给原形 help;
孩子选 help 填进去也判对(按 word_id 判),等于教他写「He always help others」。
现在词库和 answer 都是句子里原来那个样子,原形放在 base。
"""
import pytest
from httpx import AsyncClient

from app.api.v1.ai import cloze_surface
from app.core import tenancy
from app.core.timeutil import local_today
from app.models.learning import BookAssignment
from app.models.organization import Organization
from app.models.user import User, DailyCheckin
from app.models.word import WordBook, Unit, UnitWord, Word, WordDefinition
from tests.conftest import _make_token

WORDS = [
    ("help", "帮助", "He always helps others."),
    ("go", "去", "I went to school yesterday."),
    ("happy", "快乐的", "Happy birthday to you!"),
]


@pytest.fixture
async def cloze_unit(db_session):
    tenancy._org_cache.clear()
    org = Organization(name="测试机构", code="CLZ01", status="active")
    db_session.add(org)
    await db_session.flush()
    teacher = User(username="clz_t", email="clz_t@e.com", hashed_password="x",
                   role="teacher", full_name="王老师", is_active=True, org_id=org.id)
    stu = User(username="clz_stu", email="clz_stu@e.com", hashed_password="x",
               role="student", full_name="学生甲", is_active=True, org_id=org.id)
    db_session.add_all([teacher, stu])
    await db_session.flush()
    db_session.add(DailyCheckin(user_id=stu.id, checkin_date=local_today()))
    book = WordBook(name="人教版四上", is_public=True, grade_level="小学四年级")
    db_session.add(book)
    await db_session.flush()
    unit = Unit(book_id=book.id, unit_number=1, name="Unit 1")
    db_session.add(unit)
    await db_session.flush()
    for i, (word, meaning, example) in enumerate(WORDS):
        w = Word(word=word)
        db_session.add(w)
        await db_session.flush()
        db_session.add(WordDefinition(word_id=w.id, meaning=meaning, example_sentence=example, is_primary=True))
        db_session.add(UnitWord(unit_id=unit.id, word_id=w.id, order_index=i))
    db_session.add(BookAssignment(student_id=stu.id, book_id=book.id,
                                  scope_type="book", teacher_id=teacher.id))
    await db_session.commit()
    return stu, unit


async def test_bank_shows_the_form_the_sentence_needs(client: AsyncClient, cloze_unit):
    stu, unit = cloze_unit
    r = await client.post("/api/v1/ai/generate-unit-cloze",
                          json={"unit_id": unit.id, "blank_count": 3},
                          headers={"Authorization": f"Bearer {_make_token(stu.id)}"})
    assert r.status_code == 200, r.text
    data = r.json()
    # 词库是句子里要的样子,不是原形;句首的 Happy 改回小写(不然等于告诉孩子它放句首)
    assert sorted(b["word"] for b in data["bank"]) == ["happy", "helps", "went"]
    bank = {b["word_id"]: b["word"] for b in data["bank"]}
    for it in data["items"]:
        assert bank[it["word_id"]] == it["answer"]
        assert "______" in it["sentence"]
        assert it["answer"].lower() not in it["sentence"].lower()
    assert sorted(it["base"] for it in data["items"]) == ["go", "happy", "help"]


def test_cloze_surface_keeps_real_capitals():
    assert cloze_surface("He always helps others.", "help") == "helps"
    assert cloze_surface("A cat is here.", "a") == "a"
    # 原形就大写的(I / 专有名词 / 缩写)不动
    assert cloze_surface("I like TV.", "tv") == "TV"
    assert cloze_surface("I am Amy.", "I") == "I"
    # 挖不出空退回原形
    assert cloze_surface("Nothing here.", "apple") == "apple"
