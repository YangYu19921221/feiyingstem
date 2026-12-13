"""开口背后台转写: 比对口径 + 上传/查看的权限边界 + 转完删音频"""
import os

import pytest
from sqlalchemy import select, text

from app.core.config import settings
from app.models.sentence import Sentence, SentenceBook, SentenceUnit
from app.models.sentence_speech import SentenceSpeech
from app.models.user import Class, ClassStudent, User
from app.services import sentence_speech as ss
from tests.conftest import _make_token

AUDIO = b"\x1aE\xdf\xa3" + b"0" * 4000


# ---------- 比对 ----------

def test_compare_exact_and_contraction():
    assert ss.compare("It's a cat.", "it is a cat")[0] == 1.0
    assert ss.compare("— What's your name?", "What is your name")[0] == 1.0


def test_compare_reports_missed_words():
    ratio, missed = ss.compare("I like apples very much.", "I like very much")
    assert missed == ["apples"] and ratio == pytest.approx(0.8)


def test_compare_tolerates_plural_slip_but_not_short_word_swap():
    assert ss.compare("I like apples.", "I like apple")[0] == 1.0
    # 短词必须完全一致: is → it 不放水
    assert ss.compare("This is a pen.", "This it a pen")[1] == ["is"]


def test_compare_order_matters_and_numbers():
    assert ss.compare("There are 3 books.", "there are three books")[0] == 1.0
    # 乱序念不能全中
    assert ss.compare("I like red apples", "apples red like I")[0] < ss.PASS_RATIO


def test_judge_one_content_word_swapped_fails():
    # 七成阈值曾放过这句(80%)
    assert ss.judge("My mother is a teacher.", "My mother is a banana")[2] is False
    assert ss.judge("My mother is a teacher.", "My mother a teacher")[2] is True   # 只吞了虚词 is


def test_compare_gibberish_fails():
    assert ss.compare("We go to school by bus.", "hello hello")[0] < ss.PASS_RATIO


@pytest.mark.parametrize("target, heard", [
    ("Hi!", "banana"), ("Yes.", "No."), ("How are you?", ""),
    ("How are you?", "how is she"), ("Go!", "No"), ("...", "hello"),
    ("I like apples.", "I do not like apples"), ("I can't swim.", "I can swim."),
    ("I like apples.", "hello I like apples goodbye"), ("I like apples.", "apples"),
    ("I like apples.", "apples like I"), ("This is a house.", "This is a mouse."),
    ("My mother is a teacher.", "My mother is a banana."),
])
def test_wrong_recitation_never_passes(target, heard):
    assert ss.judge(target, heard)[2] is False


@pytest.mark.parametrize("target, heard", [
    ("— Hi!", "hi"), ("How are you?", "how are you"), ("Yes!", "yes"),
    ("It's a cat.", "it is a cat"), ("There are 3 apples.", "there are three apples"),
    ("I like apples.", "I like apple"), ("My mother is a teacher.", "my mother a teacher"),
])
def test_recitation_accepts_real_matches(target, heard):
    assert ss.judge(target, heard)[2] is True


# ---------- 端点 ----------

async def _setup(db):
    await db.execute(text("INSERT INTO organizations (id, name, code, status, access_mode) "
                          "VALUES (9901, 'A', 'orga', 'active', 'assigned'), (9902, 'B', 'orgb', 'active', 'assigned')"))
    stu = User(username="stuspeech", email="s@x.com", hashed_password="x", role="student", is_active=True, org_id=9901)
    tch = User(username="tchspeech", email="t@x.com", hashed_password="x", role="teacher", is_active=True, org_id=9901)
    other = User(username="tchother", email="o@x.com", hashed_password="x", role="teacher", is_active=True, org_id=9901)
    db.add_all([stu, tch, other]); await db.flush()
    c = Class(name="c", teacher_id=tch.id, org_id=9901); db.add(c); await db.flush()
    db.add(ClassStudent(class_id=c.id, student_id=stu.id, is_active=True))
    book = SentenceBook(name="b", is_public=True); db.add(book); await db.flush()
    u = SentenceUnit(book_id=book.id, unit_number=1, name="U1"); db.add(u)
    u2 = SentenceUnit(book_id=book.id, unit_number=2, name="U2"); db.add(u2); await db.flush()
    s = Sentence(unit_id=u.id, english="I like apples.", chinese="我喜欢苹果"); db.add(s)
    s2 = Sentence(unit_id=u2.id, english="Hi.", chinese="嗨"); db.add(s2)
    await db.commit()
    return stu, tch, other, u, s, s2


@pytest.fixture
def speech_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "SENTENCE_SPEECH_DIR", str(tmp_path))
    monkeypatch.setattr(ss, "is_available", lambda: True)
    return tmp_path


async def _upload(client, token, sid, uid, data=AUDIO):
    return await client.post("/api/v1/student/sentences/speech",
                             headers={"Authorization": f"Bearer {token}"},
                             data={"sentence_id": str(sid), "unit_id": str(uid)},
                             files={"audio": ("a.webm", data, "audio/webm")})


async def test_upload_queues_and_rejects_foreign_sentence(client, db_session, speech_dir):
    stu, _, _, u, s, s2 = await _setup(db_session)
    tok = _make_token(stu.id)
    r = await _upload(client, tok, s.id, u.id)
    assert r.status_code == 200, r.text
    row = (await db_session.execute(select(SentenceSpeech))).scalar_one()
    assert row.status == "pending" and os.path.exists(os.path.join(speech_dir, row.file_path))
    # 别的单元的句子塞进本单元 → 400
    assert (await _upload(client, tok, s2.id, u.id)).status_code == 400
    assert (await _upload(client, tok, s.id, u.id, b"x" * 10)).status_code == 400


async def test_speech_result_is_private_and_attempt_specific(client, db_session, speech_dir):
    stu, _, _, u, s, _ = await _setup(db_session)
    other = User(username="otherstu", email="another@x.com", hashed_password="x",
                 role="student", is_active=True, org_id=stu.org_id)
    db_session.add(other)
    await db_session.commit()
    token = _make_token(stu.id)
    first, second = [(await _upload(client, token, s.id, u.id)).json()["id"] for _ in range(2)]
    assert first != second

    async def result(rid, who=token):
        return await client.get(f"/api/v1/student/sentences/speech/{rid}",
                                headers={"Authorization": f"Bearer {who}"})

    assert (await result(first, _make_token(other.id))).status_code == 404
    assert (await result(second + 1)).status_code == 404
    row = await db_session.get(SentenceSpeech, first)
    row.status, row.passed, row.transcript = "done", True, "I like apples"
    await db_session.commit()
    assert (await result(first)).json() == {
        "id": first, "sentence_id": s.id, "unit_id": u.id, "status": "done", "passed": True,
    }
    row = await db_session.get(SentenceSpeech, second)
    for state, passed, expected in [("pending", None, None), ("failed", None, None),
                                    ("done", False, False)]:
        row.status, row.passed = state, passed
        await db_session.commit()
        reply = await result(second)
        assert reply.status_code == 200
        assert reply.json()["passed"] is expected and reply.json()["status"] == state
        assert "no-store" in reply.headers["cache-control"]


async def test_no_asr_does_not_store_or_accept_audio(client, db_session, speech_dir, monkeypatch):
    stu, _, _, u, s, _ = await _setup(db_session)
    monkeypatch.setattr(ss, "is_available", lambda: False)
    r = await _upload(client, _make_token(stu.id), s.id, u.id)
    assert r.status_code == 503
    assert not list(speech_dir.iterdir())
    assert (await db_session.execute(select(SentenceSpeech))).scalars().all() == []


async def test_teacher_sees_only_own_class_student(client, db_session, speech_dir):
    stu, tch, other, u, s, _ = await _setup(db_session)
    db_session.add(SentenceSpeech(user_id=stu.id, sentence_id=s.id, unit_id=u.id, status="done",
                                  transcript="I like", missed_words="apples", hit_ratio=0.67, passed=False))
    await db_session.commit()
    r = await client.get(f"/api/v1/teacher/students/{stu.id}/sentence-speech",
                         headers={"Authorization": f"Bearer {_make_token(tch.id)}"})
    assert r.status_code == 200
    body = r.json()
    assert body["items"][0]["missed_words"] == ["apples"] and body["summary"]["passed"] == 0
    r = await client.get(f"/api/v1/teacher/students/{stu.id}/sentence-speech",
                         headers={"Authorization": f"Bearer {_make_token(other.id)}"})
    assert r.status_code == 403


async def test_process_one_writes_result_and_deletes_audio(db_session, speech_dir, monkeypatch):
    stu, _, _, u, s, _ = await _setup(db_session)
    name = "x.webm"
    (speech_dir / name).write_bytes(AUDIO)
    row = SentenceSpeech(user_id=stu.id, sentence_id=s.id, unit_id=u.id, status="pending", file_path=name)
    db_session.add(row); await db_session.commit()

    class _Pool:
        pass
    import asyncio
    loop = asyncio.get_running_loop()
    monkeypatch.setattr(ss, "_get_pool", lambda: None)
    monkeypatch.setattr(loop, "run_in_executor", lambda _p, _f, _a: _done("I like apple"))
    # 写库走 AsyncSessionLocal: 换成测试会话的同一个引擎
    from sqlalchemy.ext.asyncio import async_sessionmaker, AsyncSession
    import app.core.database as dbmod
    monkeypatch.setattr(dbmod, "AsyncSessionLocal",
                        async_sessionmaker(db_session.bind, expire_on_commit=False, class_=AsyncSession))
    await ss._process_one(row.id, name, s.english)
    await db_session.refresh(row)
    assert row.status == "done" and row.passed is True and row.file_path is None
    assert not (speech_dir / name).exists()


def _done(v):
    import asyncio
    f = asyncio.get_running_loop().create_future()
    f.set_result(v)
    return f


# ---------- App 传的 wav(student-app 录音是 wav,类型各端写法不一) ----------

def _wav(n=4000):
    import struct
    body = b"\x00\x00" * n
    return b"RIFF" + struct.pack("<I", 36 + len(body)) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, 16000, 32000, 2, 16) \
        + b"data" + struct.pack("<I", len(body)) + body


def test_audio_ext_recognises_app_wav_by_header():
    from app.services.audio_format import audio_ext, audio_mime
    w = _wav(100)
    assert audio_ext("audio/wav", w) == ".wav"
    assert audio_ext("audio/x-wav", w) == ".wav"
    assert audio_ext("application/octet-stream", w) == ".wav"   # 安卓 / iOS 有的端这么写
    assert audio_ext(None, w) == ".wav"
    assert audio_ext("audio/webm;codecs=opus", b"\x1aE\xdf\xa3") == ".webm"
    assert audio_ext("application/octet-stream", b"not audio at all") is None
    assert audio_mime("application/octet-stream", w) == "audio/wav"


async def test_upload_accepts_app_wav_even_as_octet_stream(client, db_session, speech_dir):
    stu, _, _, u, s, _ = await _setup(db_session)
    tok = _make_token(stu.id)
    for name, ctype in (("a.wav", "audio/wav"), ("a.wav", "application/octet-stream")):
        r = await client.post("/api/v1/student/sentences/speech",
                              headers={"Authorization": f"Bearer {tok}"},
                              data={"sentence_id": str(s.id), "unit_id": str(u.id)},
                              files={"audio": (name, _wav(), ctype)})
        assert r.status_code == 200, r.text
    rows = (await db_session.execute(select(SentenceSpeech))).scalars().all()
    assert len(rows) == 2 and all(r.file_path.endswith(".wav") for r in rows)
    # 认不出来的照旧拒收
    r = await client.post("/api/v1/student/sentences/speech",
                          headers={"Authorization": f"Bearer {tok}"},
                          data={"sentence_id": str(s.id), "unit_id": str(u.id)},
                          files={"audio": ("a.bin", b"x" * 3000, "application/octet-stream")})
    assert r.status_code == 400
