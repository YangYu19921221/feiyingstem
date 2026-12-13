"""绘本(2026-12-10,services/picture_book)

锁住: 老师贴的字按「空一行 = 下一页」分页、中文跟在英文下一行或 | 后面;页数 / 句数上限;
每页一张图、图里不让写字、用 2.6;第 1 页先画、后面的页拿第 1 页当参考图(参考图那条路不通退回普通出图);
改了字只重画改了的页、改了角色整本重画;每天次数上限;中转拒了换说法;三轮画不出记 failed;Key 坏了暂停;钱包低了不画;
草稿学生看不到、别的机构的看不到;平台的书机构只读;删了就没了;管理端重画 / 不配图 / 改设置;读一句给声音和每个词的时间。
"""
import base64
import io
import json

import httpx
import pytest
from PIL import Image
from sqlalchemy import select

from app.api.v1.admin.ai_config import encrypt_api_key
from app.core import tenancy
from app.core.shared_store import store
from app.models.organization import Organization
from app.models.picture_book import PictureBook, PictureBookPage
from app.models.system_config import AIProvider
from app.models.user import User
from app.services import picture_book as pb
from tests.conftest import _make_token


def _h(uid):
    return {"Authorization": f"Bearer {_make_token(uid)}"}


def _png(w=1672, h=941) -> bytes:
    img = Image.new("RGB", (w, h), (255, 255, 255))
    img.paste(Image.new("RGB", (400, 400), (250, 120, 30)), (w // 2 - 200, h // 2 - 200))
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()


class FakeImages:
    def __init__(self, statuses=None, edits_status=None):
        self.calls = []                      # (路径, 提示词, 模型)
        self.statuses = list(statuses or [])
        self.edits_status = edits_status     # 参考图那条路固定回这个(None = 正常)

    def handler(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path.endswith("/edits"):
            body = request.content.decode("latin-1")
            prompt = body.split('name="prompt"')[1].split("\r\n\r\n", 1)[1].split("\r\n--", 1)[0]
            model = body.split('name="model"')[1].split("\r\n\r\n", 1)[1].split("\r\n--", 1)[0]
            self.calls.append(("edits", prompt, model))
            if self.edits_status:
                return httpx.Response(self.edits_status, json={"error": {"message": "no edits"}})
        else:
            body = json.loads(request.content)
            self.calls.append(("generations", body["prompt"], body["model"]))
        code = self.statuses.pop(0) if self.statuses else 200
        if code != 200:
            return httpx.Response(code, json={"error": {"message": "upstream"}})
        return httpx.Response(200, json={"data": [{"b64_json": base64.b64encode(_png()).decode()}]})


@pytest.fixture
def env(monkeypatch, tmp_path, db_session):
    def install(statuses=None, edits_status=None):
        fake = FakeImages(statuses, edits_status)
        monkeypatch.setattr(pb, "new_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(fake.handler)))
        return fake

    class _Ctx:
        async def __aenter__(self):
            return db_session

        async def __aexit__(self, *a):
            return False

    monkeypatch.setattr(pb, "session_factory", lambda: _Ctx())
    monkeypatch.setattr(pb.settings, "UPLOAD_DIR", str(tmp_path))
    install()
    yield install


@pytest.fixture
async def people(db_session):
    tenancy._org_cache.clear()
    a = Organization(name="甲机构", code="PBA01", status="active")
    b = Organization(name="乙机构", code="PBB01", status="active")
    db_session.add_all([a, b])
    await db_session.flush()
    t = User(username="pb_t", email="pb_t@e.com", hashed_password="x", role="teacher", is_active=True,
             org_id=a.id, full_name="王老师")
    t2 = User(username="pb_t2", email="pb_t2@e.com", hashed_password="x", role="teacher", is_active=True, org_id=b.id)
    s = User(username="pb_s", email="pb_s@e.com", hashed_password="x", role="student", is_active=True, org_id=a.id)
    s2 = User(username="pb_s2", email="pb_s2@e.com", hashed_password="x", role="student", is_active=True, org_id=b.id)
    adm = User(username="pb_admin", email="pb_admin@e.com", hashed_password="x", role="admin", is_active=True)
    db_session.add_all([t, t2, s, s2, adm])
    # 记忆图那一行配的是 2.5,绘本照样用 2.6
    db_session.add(AIProvider(provider_name="image_tutor", display_name="画图", api_key=encrypt_api_key("sk-test"),
                              base_url="https://relay.test/v1", model_name="gpt-image-2.5-sunburst", enabled=True,
                              is_default=False, extra_config={}))
    await db_session.commit()
    return {"t": t, "t2": t2, "s": s, "s2": s2, "admin": adm}


POLLY = """Polly likes the banana.
波莉喜欢香蕉。

Polly likes the carrot. | 波莉喜欢胡萝卜。

She likes the apple.
She likes the tomato.
她喜欢苹果。
"""


async def _create(client, user, text=POLLY, title="Polly", characters="Polly is a colorful parrot"):
    r = await client.post("/api/v1/teacher/picture-books", json={"title": title, "characters": characters, "text": text},
                          headers=_h(user.id))
    assert r.status_code == 200, r.text
    return r.json()


async def _draw_all(db):
    """画到没有能画的为止(到了每天上限 / 暂停 就停,不然会一直认领同一页)"""
    out = []
    for _ in range(20):
        ids = await pb.claim(db, 10)
        if not ids:
            return out
        got = [await pb.draw(i) for i in ids]
        out += got
        if any(r in ("limit", "paused") for r in got):
            return out
    return out


def test_parse_text_pages_and_translations():
    pages = pb.parse_text(POLLY)
    assert pages == [
        [{"en": "Polly likes the banana.", "zh": "波莉喜欢香蕉。"}],
        [{"en": "Polly likes the carrot.", "zh": "波莉喜欢胡萝卜。"}],
        [{"en": "She likes the apple.", "zh": ""}, {"en": "She likes the tomato.", "zh": "她喜欢苹果。"}],
    ]
    assert pb.parse_text(pb.to_text(pages)) == pages            # 编辑框里改了再存,不丢不变
    with pytest.raises(pb.BookError):
        pb.check_pages([])
    with pytest.raises(pb.BookError):
        pb.check_pages([[{"en": f"Line {i}.", "zh": ""} for i in range(pb.MAX_LINES + 1)]])
    with pytest.raises(pb.BookError):
        pb.check_pages([[{"en": "Hi.", "zh": ""}]] * (pb.MAX_PAGES + 1))


async def test_first_page_first_then_reference_picture(client, db_session, env, people, tmp_path):
    b = await _create(client, people["t"])
    assert [len(p["lines"]) for p in b["pages"]] == [1, 1, 2] and b["drawing"] == 3 and b["status"] == "draft"
    fake = env()
    first = await pb.claim(db_session, 10)
    assert first == [b["pages"][0]["id"]]                     # 第 1 页没画完,别的页不开画
    assert await pb.draw(first[0]) == "ok"
    assert sorted(await _draw_all(db_session)) == ["ok", "ok"]
    kinds = [c[0] for c in fake.calls]
    assert kinds == ["generations", "edits", "edits"]          # 后面两页拿第 1 页当参考图
    assert {c[2] for c in fake.calls} == {"gpt-image-2.6-sunburst"}
    assert all("no text at all" in c[1].lower() and "colorful parrot" in c[1] for c in fake.calls)
    assert "Polly likes the carrot." in fake.calls[1][1] and "same characters" in fake.calls[1][1]
    got = (await client.get(f"/api/v1/teacher/picture-books/{b['id']}", headers=_h(people["t"].id))).json()
    assert all(p["art_state"] == "ok" for p in got["pages"])
    pid = got["pages"][0]["id"]
    assert Image.open(tmp_path / "picture-book" / f"{pid}.jpg").size == (1280, 720)


async def test_reference_route_failing_falls_back(client, db_session, env, people):
    await _create(client, people["t"], text="One.\n\nTwo.")
    fake = env(edits_status=404)
    assert sorted(await _draw_all(db_session)) == ["ok", "ok"]
    assert [c[0] for c in fake.calls] == ["generations", "edits", "generations"]


async def test_edit_redraws_only_changed_pages(client, db_session, env, people):
    b = await _create(client, people["t"])
    await _draw_all(db_session)
    ids = [p["id"] for p in b["pages"]]
    text = POLLY.replace("She likes the tomato.", "She likes the orange.").replace("波莉喜欢香蕉。", "波莉爱吃香蕉。")
    r = await client.put(f"/api/v1/teacher/picture-books/{b['id']}",
                         json={"title": "Polly", "characters": "Polly is a colorful parrot", "text": text},
                         headers=_h(people["t"].id))
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["saved"] == {"kept": 2, "redraw": 1}
    assert [p["art_state"] for p in d["pages"]] == ["ok", "ok", "drawing"]
    assert d["pages"][0]["lines"][0]["zh"] == "波莉爱吃香蕉。"       # 只改中文不重画
    assert [p["id"] for p in d["pages"][:2]] == ids[:2]
    # 改了角色: 整本重画
    r = await client.put(f"/api/v1/teacher/picture-books/{b['id']}",
                         json={"title": "Polly", "characters": "Polly is a small green parrot", "text": text},
                         headers=_h(people["t"].id))
    assert [p["art_state"] for p in r.json()["pages"]] == ["drawing"] * 3


async def test_who_sees_what(client, db_session, env, people):
    b = await _create(client, people["t"])
    s, s2, t2 = people["s"], people["s2"], people["t2"]
    assert (await client.get("/api/v1/student/picture-books", headers=_h(s.id))).json()["items"] == []   # 草稿
    assert (await client.get(f"/api/v1/student/picture-books/{b['id']}", headers=_h(s.id))).status_code == 404
    r = await client.post(f"/api/v1/teacher/picture-books/{b['id']}/publish", json={"published": True}, headers=_h(people["t"].id))
    assert r.json()["status"] == "published"
    items = (await client.get("/api/v1/student/picture-books", headers=_h(s.id))).json()["items"]
    assert [i["title"] for i in items] == ["Polly"] and items[0]["pages"] == 3
    d = (await client.get(f"/api/v1/student/picture-books/{b['id']}", headers=_h(s.id))).json()
    assert d["pages"][1]["lines"][0]["en"] == "Polly likes the carrot." and "text" not in d
    # 别的机构: 学生看不到、老师看不到也改不了
    assert (await client.get(f"/api/v1/student/picture-books/{b['id']}", headers=_h(s2.id))).status_code == 404
    assert (await client.get("/api/v1/teacher/picture-books", headers=_h(t2.id))).json()["items"] == []
    assert (await client.put(f"/api/v1/teacher/picture-books/{b['id']}", json={"title": "x", "text": "Hi."},
                             headers=_h(t2.id))).status_code == 404
    # 平台管理员建的: 每个机构都能看,机构老师只读
    p = await _create(client, people["admin"], text="Hello.", title="平台的")
    await client.post(f"/api/v1/teacher/picture-books/{p['id']}/publish", json={"published": True}, headers=_h(people["admin"].id))
    assert [i["title"] for i in (await client.get("/api/v1/student/picture-books", headers=_h(s2.id))).json()["items"]] == ["平台的"]
    mine = {i["title"]: i["can_edit"] for i in (await client.get("/api/v1/teacher/picture-books", headers=_h(t2.id))).json()["items"]}
    assert mine == {"平台的": False}
    r = await client.put(f"/api/v1/teacher/picture-books/{p['id']}", json={"title": "x", "text": "Hi."}, headers=_h(t2.id))
    assert r.status_code == 403
    # 删了就都看不到
    assert (await client.delete(f"/api/v1/teacher/picture-books/{b['id']}", headers=_h(people["t"].id))).status_code == 200
    assert (await client.get(f"/api/v1/student/picture-books/{b['id']}", headers=_h(s.id))).status_code == 404
    assert [i["title"] for i in (await client.get("/api/v1/student/picture-books", headers=_h(s.id))).json()["items"]] == ["平台的"]
    assert (await client.get("/api/v1/teacher/picture-books", headers=_h(s.id))).status_code == 403


async def test_bad_text_explains(client, db_session, env, people):
    r = await client.post("/api/v1/teacher/picture-books", json={"title": "x", "text": "只有中文"}, headers=_h(people["t"].id))
    assert r.status_code == 400 and "英文" in r.json()["detail"]["message"]
    many = "\n".join(f"Line {i}." for i in range(pb.MAX_LINES + 2))
    r = await client.post("/api/v1/teacher/picture-books", json={"title": "x", "text": many}, headers=_h(people["t"].id))
    assert r.status_code == 400 and "空一行" in r.json()["detail"]["message"]


async def test_daily_limit_and_refusal_and_failure(client, db_session, env, people, monkeypatch):
    await pb.save_settings(db_session, True, 1)
    await db_session.commit()
    await _create(client, people["t"], text="One.\n\nTwo.")
    fake = env()
    assert await _draw_all(db_session) == ["ok", "limit"]
    assert len(fake.calls) == 1                                  # 第二页: 今天的次数用完了,不请求
    await pb.save_settings(db_session, True, 100)
    await db_session.commit()

    # 中转拒了: 换成只给大意
    await _create(client, people["t"], text="People change. | 人会改变。", title="change")
    fake = env([502, 502])
    monkeypatch.setattr(pb, "RETRY_SEC", -1)
    await _draw_all(db_session)
    texts = [c[1] for c in fake.calls if "人会改变" in c[1] or "People change" in c[1]]
    assert "People change." in texts[0] and "People change." not in texts[-1] and "人会改变" in texts[-1]

    # 一直画不出来: 三轮记 failed
    await _create(client, people["t"], text="Bad page.", title="bad")
    env([500] * 30)
    results = []
    for _ in range(pb.MAX_ROUNDS):
        results += await _draw_all(db_session)
    assert results[-1] == "failed"
    p = (await db_session.execute(select(PictureBookPage).where(PictureBookPage.art_status == "failed"))).scalar_one()
    assert p.art_calls == pb.MAX_ROUNDS * pb.CALLS_PER_ROUND and "500" in p.art_reason


async def test_bad_key_pauses_and_low_wallet_waits(client, db_session, env, people):
    from app.services import tutor_relay_health as rh
    await _create(client, people["t"], text="One.")
    env([402])
    assert await _draw_all(db_session) == ["paused"]
    assert await pb.pause_reason()
    await store.delete(pb.STORE_PAUSE)
    await store.set(rh.STORE_KEY, json.dumps({"picture": {"status": "low", "balance": 12.5}}), 600)
    fake = env()
    await pb.tick()
    assert fake.calls == []
    assert "12.5" in (await pb.admin_state(db_session))["stopped"]


async def test_sensitive_page_not_drawn(client, db_session, env, people):
    b = await _create(client, people["t"], text="He sells cocaine.\n\nHe likes apples.")
    assert [p["art_state"] for p in b["pages"]] == ["none", "drawing"]


async def test_switch_off(client, db_session, env, people):
    await pb.save_settings(db_session, False, 100)
    await db_session.commit()
    b = await _create(client, people["t"], text="One.")
    assert b["pages"][0]["art_state"] == "off"
    fake = env()
    await pb.tick()
    assert fake.calls == []


async def test_admin_redo_drop_and_settings(client, db_session, env, people, tmp_path):
    adm = people["admin"]
    b = await _create(client, people["t"], text="One.")
    await _draw_all(db_session)
    assert (await client.get("/api/v1/admin/picture-book", headers=_h(people["t"].id))).status_code == 403
    st = (await client.get("/api/v1/admin/picture-book", headers=_h(adm.id))).json()
    assert st["counts"]["ok"] == 1 and st["books"] == 1 and st["model"] == "gpt-image-2.6-sunburst"
    pid = st["recent"][0]["id"]
    assert (tmp_path / "picture-book" / f"{pid}.jpg").is_file()
    r = await client.post(f"/api/v1/admin/picture-book/pages/{pid}/redo", headers=_h(adm.id))
    assert r.status_code == 200 and r.json()["counts"]["pending"] == 1
    assert not (tmp_path / "picture-book" / f"{pid}.jpg").exists()
    await _draw_all(db_session)
    r = await client.post(f"/api/v1/admin/picture-book/pages/{pid}/drop", headers=_h(adm.id))
    assert r.json()["counts"]["none"] == 1
    got = (await client.get(f"/api/v1/teacher/picture-books/{b['id']}", headers=_h(people["t"].id))).json()
    assert got["pages"][0]["art_state"] == "none"
    r = await client.put("/api/v1/admin/picture-book", json={"enabled": False, "daily_limit": 50}, headers=_h(adm.id))
    assert r.json()["enabled"] is False and r.json()["model"] == "gpt-image-2.6-sunburst"
    for bad in ({"enabled": True, "daily_limit": 99999}, {"enabled": True, "daily_limit": 5, "model": "a b; rm"}):
        assert (await client.put("/api/v1/admin/picture-book", json=bad, headers=_h(adm.id))).status_code == 400


async def test_read_along_returns_audio_and_word_times(client, db_session, monkeypatch, tmp_path, teacher_token):
    """读到哪个词哪个词亮: 一句话的声音和每个词的时间一次给齐,第二次走缓存;要登录"""
    import base64 as b64
    import edge_tts
    from app.services import edge_tts_service

    calls = []

    class FakeCommunicate:
        def __init__(self, text, voice, boundary="SentenceBoundary", **kw):
            calls.append((text, voice, boundary))

        async def stream(self):
            yield {"type": "WordBoundary", "offset": 1_000_000, "duration": 2_500_000, "text": "Polly"}
            yield {"type": "audio", "data": b"ID3fake"}
            yield {"type": "WordBoundary", "offset": 4_000_000, "duration": 3_000_000, "text": "likes"}

    monkeypatch.setattr(edge_tts, "Communicate", FakeCommunicate)
    monkeypatch.setattr(edge_tts_service, "CACHE_DIR", tmp_path)
    assert (await client.get("/api/v1/pronunciation/read-along", params={"text": "Polly likes"})).status_code in (401, 403)
    h = {"Authorization": f"Bearer {teacher_token}"}
    for _ in range(2):
        r = await client.get("/api/v1/pronunciation/read-along", params={"text": "Polly likes"}, headers=h)
        assert r.status_code == 200, r.text
        d = r.json()
        assert b64.b64decode(d["audio"]) == b"ID3fake"
        assert d["marks"] == [{"t": 0.1, "d": 0.25, "w": "Polly"}, {"t": 0.4, "d": 0.3, "w": "likes"}]
    assert calls == [("Polly likes.", edge_tts_service.VOICE, "WordBoundary")]     # 补了句号;第二次走缓存


async def test_cover_redraw_and_reorder_invalidate_reference(client, db_session, env, people):
    b = await _create(client, people["t"], text="One.\n\nTwo.\n\nThree.")
    await _draw_all(db_session)
    path = f"/api/v1/teacher/picture-books/{b['id']}"
    h = _h(people["t"].id)
    r = await client.post(f"{path}/pages/{b['pages'][0]['id']}/redo", headers=h)
    assert r.json()["drawing"] == 3
    assert await _draw_all(db_session) == ["ok"] * 3
    r = await client.put(path, json={"title": "New order", "text": "Two.\n\nOne.\n\nThree.",
                                    "characters": "Polly is a colorful parrot"}, headers=h)
    assert r.json()["saved"] == {"kept": 1, "redraw": 2}
    assert [p["art_state"] for p in r.json()["pages"]] == ["ok", "drawing", "drawing"]


async def test_late_result_cannot_overwrite_new_claim(client, db_session, env, people, monkeypatch):
    from datetime import timedelta
    b = await _create(client, people["t"], text="One.")
    pid = b["pages"][0]["id"]
    assert await pb.claim(db_session, 1) == [pid]

    async def superseded(*args):
        p = await db_session.get(PictureBookPage, pid)
        p.claimed_at += timedelta(seconds=1)
        await db_session.commit()
        return _png()

    monkeypatch.setattr(pb, "request_image", superseded)
    assert await pb.draw(pid) == "gone"
    page = await db_session.get(PictureBookPage, pid)
    assert page.art_status == "drawing" and page.art_url is None


async def test_paused_queue_not_reported_as_active(client, db_session, env, people):
    b = await _create(client, people["t"], text="One.")
    ids = await pb.claim(db_session, 1)
    fake = env()
    await pb.save_settings(db_session, False, 100)
    await db_session.commit()
    assert await pb.draw(ids[0]) == "paused" and not fake.calls
    h = _h(people["t"].id)
    assert (await client.get("/api/v1/teacher/picture-books", headers=h)).json()["items"][0]["drawing"] == 0
    path = f"/api/v1/teacher/picture-books/{b['id']}"
    assert (await client.get(path, headers=h)).json()["pages"][0]["art_state"] == "off"
    await pb.save_settings(db_session, True, 0)
    await db_session.commit()
    assert (await client.get(path, headers=h)).json()["drawing"] == 0


async def test_withdraw_while_drawing(client, db_session, env, people):
    b = await _create(client, people["t"], text="One.")
    path = f"/api/v1/teacher/picture-books/{b['id']}/publish"
    student = f"/api/v1/student/picture-books/{b['id']}"
    for published, code in [(True, 200), (False, 404)]:
        r = await client.post(path, json={"published": published}, headers=_h(people["t"].id))
        assert r.status_code == 200
        assert (await client.get(student, headers=_h(people["s"].id))).status_code == code


async def test_character_edit_keeps_admin_drop_but_rechecks_content(client, db_session, env, people):
    b = await _create(client, people["t"], text="One.\n\nTwo.", characters="cocaine")
    pid = b["pages"][1]["id"]
    await client.post(f"/api/v1/admin/picture-book/pages/{pid}/drop", headers=_h(people["admin"].id))
    r = await client.put(f"/api/v1/teacher/picture-books/{b['id']}", headers=_h(people["t"].id),
                         json={"title": "Edited", "text": "One.\n\nTwo.", "characters": "A bird"})
    assert [p["art_state"] for p in r.json()["pages"]] == ["drawing", "none"]
