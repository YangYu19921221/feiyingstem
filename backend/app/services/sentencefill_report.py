"""填句学情(2026-11-29,唯一真源)

用户原话:「增加个填句的完成度数据分析之类的 我们教师端需要看到孩子薄弱你看看能加的数据你都加上」。
学生详情页那一块和全班那一页**都从这里出数**,前端不另算。

## 数据从哪来
- learning_records(mode='sentencefill'): 每个词第一轮的**第一次作答**(10-23 起才有;重试、后面几轮、
  「错的再练一遍」都不记)。写错时 user_answer 是孩子写的,直接点「看答案」时为空
- sentencefill_retries(11-29 起才有): 第一次写错之后,看了提示**自己改对了**还是**看了答案**
- learning_progress(mode='sentencefill'): 哪几个单元的填句做完了(is_completed)
- word_mastery + unit_words: 孩子学过哪些单元(算完成度的分母)
- 例句按 /units/{id}/start 同一个口径取(primary 释义优先,没有取第一条),空里该填什么用
  utils/blank_sentence(和前端挖空同一套)。⚠️ 例句后来被老师改了,分析按**现在**的例句算

## 口径(改这里,两个页面跟着变)
1. 正确率只认**第一次作答**(看过提示 / 答案再写对不算会了)。答满 MIN_ANSWERS(10)题才下结论
2. **完成度** = 这段时间在学的单元里,填句做完了几个。「在学的单元」= 这个单元的词他至少学过
   COVER_RATE(八成)、**最后一个新词是这段时间学的**(看 word_mastery.created_at 不看 last_practiced_at:
   每日复习碰到一个老单元的词,不该把几个月前学完的整个单元算进来,生产库副本上分母会从 389 涨到 923)、
   而且单元里有例句(没例句的单元出不了填句,不算)。做过填句的单元不管学过几成都算。
   「全部」从 FILL_START(10-23 填句改版、开始记录)算起,那之前学完的单元当时没有填句可做
3. 写错分五种(classify_wrong,判的是第一次写的):
   blank 没写出来(直接看答案 / 只敲了一两个字母)· form 词形没变对(要 chores 写了 chore)·
   spelling 拼错几个字母 · other_word 填成了别的词(句子没读懂)· far 拼得差很远(没记住怎么拼)
4. 「后来写对了」= 之后(范围内)某一次填句里这个词第一次就写对了
5. 要关注 = 第一次写对率 < WEAK_RATE(70%)且答满 10 题,或者直接看答案的占写错的三成以上(≥3 次)
6. 建议是**规则写的**,不调 AI;不排名、不和别的孩子比
"""
from __future__ import annotations

import difflib
import re
import unicodedata
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from typing import Iterable, Optional

from sqlalchemy import bindparam, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.learning import LearningProgress, LearningRecord, WordMastery
from app.models.sentencefill import SentenceFillRetry
from app.models.word import Unit, UnitWord, Word, WordBook, WordDefinition
from app.utils.blank_sentence import _IRREGULAR, _TOKEN_RE, _stem, find_blank_span
from app.utils.spelling_diff import first_diff_chunk

MODE = "sentencefill"
DAYS = 30
MIN_ANSWERS = 10
WEAK_RATE = 0.7
GIVE_UP_SHARE = 0.3
GIVE_UP_MIN = 3
COVER_RATE = 0.8
CAP_MS = 120_000          # 一题最多算 2 分钟: 开着页面走开不算学
PATTERN_MIN = 2           # 同一种拼错(ie 写成 ei)出现 2 次才列
TOP_WORDS = 40
TOP_CLASS_WORDS = 15
CHUNK = 500
BIG_ROSTER = 20          # 超过这么多人走 _COVER_SQL
BJ = timedelta(hours=8)
FILL_START = datetime(2026, 10, 23)     # 填句改版、开始记首答的那天(UTC 0 点,差几小时无所谓)

ERROR_TYPES: dict[str, dict] = {
    "form": {
        "label": "词形没变对",
        "desc": "单词会写,放进句子没变形(句子要 chores 他写了 chore)",
        "how": "单词本身会了,差的是语法: 先让他读整句,问「主语是谁?是一个还是好几个?在做还是已经做完?」,再决定加 s / es、ing、ed",
    },
    "spelling": {
        "label": "拼错几个字母",
        "desc": "知道是哪个词,拼写差一两个字母",
        "how": "听写这几个词,错的字母圈出来抄三遍;常错的字母组合单独练",
    },
    "other_word": {
        "label": "填成了别的词",
        "desc": "写了另一个词(常是从句子里抄的),多半是句子没读懂、不知道空里该是什么意思",
        "how": "先看中文翻译把句子意思说一遍,再问「空里缺的是什么意思」,对上单词再写",
    },
    "far": {
        "label": "拼得差很远",
        "desc": "写了,但和正确答案差得多,没记住怎么拼",
        "how": "这些词回到分类记忆重新背一遍,拆音节记(fac-to-ry),背完再做填句",
    },
    "blank": {
        "label": "没写出来",
        "desc": "直接点了「看答案」,或只敲了一两个字母",
        "how": "不会也先写首字母试试;总是直接看答案的话,课上当面做几题,看是不会还是图快",
    },
}
ERROR_ORDER = ("form", "spelling", "other_word", "far", "blank")

FORM_KINDS = {
    "plural": "名词变复数(加 s / es)",
    "third": "三单(动词加 s / es)",
    "ing": "动词加 ing",
    "past": "过去式 / 过去分词",
    "be": "be 动词(am / is / are / was / were)",
    "extra": "不该变的变了(句子要原形)",
    "other": "别的变形",
}
_PAST_IRREGULAR = {k for k, v in _IRREGULAR.items()
                   if k != v and not k.endswith(("s", "ing")) and v not in ("child", "man", "woman", "foot", "tooth", "mouse", "be")}
_PLURAL_IRREGULAR = {"children", "men", "women", "feet", "teeth", "mice"}
_BE = {"am", "is", "are", "was", "were", "be", "been", "being"}
_INVISIBLE = re.compile("[​-‍﻿]")


# ------------------------------------------------------------------ 判一个错答
def norm(s: Optional[str]) -> str:
    """和前端 utils/sentenceFill 的 norm 同口径: 规范空白、小写、去掉首尾非字母"""
    s = unicodedata.normalize("NFC", s or "")
    s = _INVISIBLE.sub("", s).replace(" ", " ").replace("　", " ")
    s = re.sub(r"\s+", " ", s.strip()).lower()
    return re.sub(r"^[^a-z]+|[^a-z]+$", "", s)


def expected_form(sentence: Optional[str], word: str) -> str:
    """句子里那个空该填的原文;挖不出来就用单词本身"""
    if sentence:
        span = find_blank_span(sentence, word)
        if span:
            return sentence[span[0]:span[1]]
    return word


def blank_sentence(sentence: Optional[str], word: str) -> Optional[str]:
    if not sentence:
        return None
    span = find_blank_span(sentence, word)
    if not span:
        return None
    return sentence[:span[0]] + "____" + sentence[span[1]:]


def _letters(s: str) -> int:
    return len(re.sub(r"[^a-z]", "", s))


def _inflections(t: str) -> set[str]:
    """一个词规则变形的几种写法(只用来认「孩子写的是不是这个词的某个变形」)"""
    out = {t + "s", t + "es", t + "ing", t + "ed", t + "d"}
    if len(t) > 2:
        out |= {t[:-1] + "ing", t[:-1] + "ies", t[:-1] + "ied", t + t[-1] + "ing", t + t[-1] + "ed"}
    base = _IRREGULAR.get(t, t)
    out |= {k for k, v in _IRREGULAR.items() if v == base and k != t}
    return out


def _is_inflected(answer_toks: list[str], word_toks: list[str]) -> bool:
    """孩子写的是不是这个词(短语)的某个变形,至少一个词变了、没变的原样"""
    changed = False
    for a, w in zip(answer_toks, word_toks):
        if a == w:
            continue
        if a not in _inflections(w):
            return False
        changed = True
    return changed


def form_kind(expected: str, word: str, pos: Optional[str]) -> str:
    """句子要的是哪一种变形(只在 form 类错里用)"""
    e_toks, w_toks = norm(expected).split(), norm(word).split()
    tok = next((e for e, w in zip(e_toks, w_toks) if e != w), e_toks[0] if e_toks else "")
    p = (pos or "").strip().lower()
    if tok in _BE:
        return "be"
    if tok.endswith("ing"):
        return "ing"
    if tok in _PLURAL_IRREGULAR:
        return "plural"
    if tok.endswith("ed") or tok in _PAST_IRREGULAR:
        return "past"
    if tok.endswith("s"):
        if p.startswith("n"):
            return "plural"
        if p.startswith("v") or len(w_toks) > 1:     # 短语(look after)几乎都是动词短语
            return "third"
        return "plural" if not p else "other"
    return "other"


def classify_wrong(word: str, sentence: Optional[str], answer: Optional[str],
                   known_words: set[str], pos: Optional[str] = None) -> dict:
    """一个写错的第一次作答属于哪一类。返回 {code, expected, form_kind?, pattern?}

    known_words: 词库里有的拼写(小写),用来分「填成了别的词」和「拼得差很远」"""
    expected = expected_form(sentence, word)
    a, e, w = norm(answer), norm(expected), norm(word)
    out: dict = {"expected": expected}
    if not a or (_letters(a) <= 2 and _letters(e) > 2 and a != e):
        out["code"] = "blank"
        return out
    if a == e:
        # 现在看是对的(多半是例句后来改了),归到拼写里,不单列
        out["code"] = "spelling"
        return out
    at, et = a.split(), e.split()
    if len(at) == len(et) and all(_stem(x) == _stem(y) for x, y in zip(at, et)):
        if e != w:
            # 句子要变形: 写原形、或变错了形(runing / teachs)都算词形没变对
            out["code"] = "form"
            out["form_kind"] = form_kind(expected, word, pos)
            out["base"] = a == w
            return out
        if _is_inflected(at, w.split()):
            # 句子要原形,他加了 s / ing(toilet 写成 toilets)
            out["code"] = "form"
            out["form_kind"] = "extra"
            out["base"] = False
            return out
        # 句子要原形,词干一样但不是变形(sometimes 写成 sometims): 是拼错,往下走
    ratio = difflib.SequenceMatcher(None, a, e).ratio()
    if ratio >= 0.6:
        out["code"] = "spelling"
        chunk = first_diff_chunk(e, a)
        if chunk and chunk[0] != " " and chunk[1] != " ":
            out["pattern"] = chunk
        return out
    toks = {t.lower() for t in _TOKEN_RE.findall(sentence or "")}
    if a in known_words or a in toks:
        out["code"] = "other_word"
        return out
    out["code"] = "spelling" if ratio >= 0.45 else "far"
    return out


# ------------------------------------------------------------------ 取数
_COVER_SQL = text("""
WITH wm AS MATERIALIZED (
    SELECT user_id, word_id, created_at FROM word_mastery WHERE user_id IN :ids
)
SELECT wm.user_id, uw.unit_id, COUNT(*), MAX(wm.created_at)
FROM unit_words uw JOIN wm ON wm.word_id = uw.word_id
GROUP BY wm.user_id, uw.unit_id
""").bindparams(bindparam("ids", expanding=True))


def _dt(v) -> Optional[datetime]:
    """原生 SQL 取出来的时间是字符串(有的带微秒有的不带)"""
    if v is None or isinstance(v, datetime):
        return v
    try:
        return datetime.fromisoformat(str(v))
    except ValueError:
        return None


def _since(days: int) -> Optional[datetime]:
    return None if not days else datetime.utcnow() - timedelta(days=days)


def _iso(dt: Optional[datetime]) -> Optional[str]:
    return dt.isoformat() + "Z" if dt else None


def _day(dt: datetime) -> str:
    return (dt + BJ).date().isoformat()


def _chunks(seq: Iterable, n: int = CHUNK):
    seq = list(seq)
    for i in range(0, len(seq), n):
        yield seq[i:i + n]


async def _word_info(db: AsyncSession, word_ids: set[int]) -> dict[int, dict]:
    """词 → 拼写、例句(primary 优先)、翻译、释义、词性、单元、书"""
    info: dict[int, dict] = {}
    for part in _chunks(word_ids):
        for wid, word in (await db.execute(select(Word.id, Word.word).where(Word.id.in_(part)))).all():
            info[wid] = {"word": word, "sentence": None, "translation": None, "meaning": None, "pos": None,
                         "unit_id": None, "unit": None, "book": None, "_primary": False}
        rows = (await db.execute(
            select(WordDefinition.word_id, WordDefinition.is_primary, WordDefinition.example_sentence,
                   WordDefinition.example_translation, WordDefinition.meaning, WordDefinition.part_of_speech)
            .where(WordDefinition.word_id.in_(part)).order_by(WordDefinition.id))).all()
        for wid, primary, sent, trans, meaning, pos in rows:
            d = info.get(wid)
            if d is None:
                continue
            # 和 /units/{id}/start 一样: 有 primary 用 primary,没有用第一条
            if (primary and not d["_primary"]) or (d["meaning"] is None and not d["_primary"]):
                d.update(sentence=sent, translation=trans, meaning=meaning, pos=pos, _primary=bool(primary))
        rows = (await db.execute(
            select(UnitWord.word_id, Unit.id, Unit.name, WordBook.name)
            .join(Unit, Unit.id == UnitWord.unit_id).join(WordBook, WordBook.id == Unit.book_id)
            .where(UnitWord.word_id.in_(part)).order_by(UnitWord.unit_id))).all()
        for wid, uid, uname, bname in rows:
            d = info.get(wid)
            if d is not None and d["unit_id"] is None:
                d.update(unit_id=uid, unit=uname, book=bname)
    return info


async def _known_words(db: AsyncSession, answers: set[str]) -> set[str]:
    """孩子写的这些里,哪些是词库里有的词"""
    answers = {a for a in answers if a}
    found: set[str] = set()
    for part in _chunks(answers, 400):
        found |= {w for (w,) in (await db.execute(
            select(func.lower(func.trim(Word.word))).where(func.lower(func.trim(Word.word)).in_(part)).distinct()
        )).all()}
    return found


async def _studied_units(db: AsyncSession, student_ids: list[int], since: Optional[datetime]) -> dict[int, set[int]]:
    """每个孩子「在学的单元」(口径 2,不含有没有例句那一条)

    ⚠️ 不写成 word_mastery JOIN unit_words: unit_words 只有 (unit_id, word_id) 的索引,按 word_id 连接时
    SQLite 每一行 word_mastery 都把整张 unit_words(14 万行)扫一遍,生产库副本一个孩子就要 1.9 秒。
    一个孩子: 先取词再用 IN 一批批查;全班: 见 _COVER_SQL"""
    out: dict[int, set[int]] = defaultdict(set)
    if not student_ids:
        return out
    cover: dict[tuple[int, int], list] = {}
    if len(student_ids) > BIG_ROSTER:
        # 全班: 先把这些孩子的 word_mastery 物化,unit_words 只扫一遍、按词去临时索引里找(290 人约 0.6 秒)
        for part in _chunks(student_ids, 300):
            for uid, unit_id, n, last in (await db.execute(_COVER_SQL, {"ids": list(part)})).all():
                cover[(uid, unit_id)] = [n, _dt(last)]
    else:
        learned = []
        for part in _chunks(student_ids, 200):
            learned += (await db.execute(
                select(WordMastery.user_id, WordMastery.word_id, WordMastery.created_at)
                .where(WordMastery.user_id.in_(part)))).all()
        word_units: dict[int, list[int]] = defaultdict(list)
        for part in _chunks({w for _, w, _ in learned}, 900):
            for wid, unit_id in (await db.execute(
                    select(UnitWord.word_id, UnitWord.unit_id).where(UnitWord.word_id.in_(part)))).all():
                word_units[wid].append(unit_id)
        for uid, wid, last in learned:
            for unit_id in word_units.get(wid, ()):
                c = cover.setdefault((uid, unit_id), [0, None])
                c[0] += 1
                if last and (c[1] is None or last > c[1]):
                    c[1] = last
    sizes: dict[int, int] = {}
    for part in _chunks({u for _, u in cover}, 900):
        sizes.update({u: n for u, n in (await db.execute(
            select(UnitWord.unit_id, func.count()).where(UnitWord.unit_id.in_(part)).group_by(UnitWord.unit_id))).all()})
    since = since or FILL_START
    for (uid, unit_id), (n, last) in cover.items():
        size = sizes.get(unit_id) or 0
        if not size or n < size * COVER_RATE:
            continue
        if last is None or last < since:
            continue
        out[uid].add(unit_id)
    return out


async def _unit_meta(db: AsyncSession, unit_ids: set[int]) -> dict[int, dict]:
    """单元名、书名、有没有例句;书已经删了的单元不要(学生进不去)"""
    meta: dict[int, dict] = {}
    for part in _chunks(unit_ids):
        for uid, name, num, bname, bid in (await db.execute(
            select(Unit.id, Unit.name, Unit.unit_number, WordBook.name, WordBook.id)
            .join(WordBook, WordBook.id == Unit.book_id).where(Unit.id.in_(part)))).all():
            meta[uid] = {"unit_id": uid, "unit": name, "unit_number": num, "book": bname, "book_id": bid,
                         "has_examples": False}
        with_ex = (await db.execute(
            select(UnitWord.unit_id).join(WordDefinition, WordDefinition.word_id == UnitWord.word_id)
            .where(UnitWord.unit_id.in_(part), WordDefinition.example_sentence.is_not(None),
                   func.trim(WordDefinition.example_sentence) != "").distinct())).scalars().all()
        for uid in with_ex:
            if uid in meta:
                meta[uid]["has_examples"] = True
    return meta


async def _load(db: AsyncSession, student_ids: list[int], days: int) -> dict:
    since = _since(days)
    recs: dict[int, list] = defaultdict(list)
    for part in _chunks(student_ids, 300):
        # 只取范围内的: 「后来写对了」看的是错了之后的作答,也都在范围内
        q = (select(LearningRecord.user_id, LearningRecord.word_id, LearningRecord.is_correct,
                    LearningRecord.user_answer, LearningRecord.time_spent, LearningRecord.created_at)
             .where(LearningRecord.user_id.in_(part), LearningRecord.learning_mode == MODE))
        if since:
            q = q.where(LearningRecord.created_at >= since)
        for r in (await db.execute(q.order_by(LearningRecord.created_at, LearningRecord.id))).all():
            recs[r[0]].append(r)
    retries: dict[int, list] = defaultdict(list)
    for part in _chunks(student_ids, 300):
        q = select(SentenceFillRetry.user_id, SentenceFillRetry.word_id, SentenceFillRetry.fixed,
                   SentenceFillRetry.second_answer, SentenceFillRetry.created_at
                   ).where(SentenceFillRetry.user_id.in_(part))
        if since:
            q = q.where(SentenceFillRetry.created_at >= since)
        for r in (await db.execute(q)).all():
            retries[r[0]].append(r)
    progress: dict[int, dict[int, dict]] = defaultdict(dict)
    for part in _chunks(student_ids, 300):
        for uid, unit_id, done, completed_at, last in (await db.execute(
            select(LearningProgress.user_id, LearningProgress.unit_id, LearningProgress.is_completed,
                   LearningProgress.completed_at, LearningProgress.last_studied_at)
            .where(LearningProgress.user_id.in_(part), LearningProgress.learning_mode == MODE,
                   LearningProgress.unit_id.is_not(None)))).all():
            p = progress[uid].setdefault(unit_id, {"done": False, "completed_at": None, "last": None})
            p["done"] = p["done"] or bool(done)
            p["completed_at"] = p["completed_at"] or completed_at
            p["last"] = max(filter(None, [p["last"], last]), default=None)

    word_ids = {r[1] for rs in recs.values() for r in rs} | {r[1] for rs in retries.values() for r in rs}
    winfo = await _word_info(db, word_ids)
    wrong_answers = {norm(r[3]) for rs in recs.values() for r in rs if not r[2] and r[3]}
    known = await _known_words(db, wrong_answers)
    studied = await _studied_units(db, student_ids, since)
    unit_ids = {u for s in studied.values() for u in s} | {u for p in progress.values() for u in p} | \
               {d["unit_id"] for d in winfo.values() if d["unit_id"]}
    umeta = await _unit_meta(db, unit_ids)
    return {"since": since, "recs": recs, "retries": retries, "progress": progress, "winfo": winfo,
            "known": known, "studied": studied, "umeta": umeta}


# ------------------------------------------------------------------ 算一个孩子
def _student(sid: int, L: dict, detail: bool) -> dict:
    since = L["since"]
    winfo, umeta, known = L["winfo"], L["umeta"], L["known"]
    all_recs = L["recs"].get(sid, [])
    recs = [r for r in all_recs if not since or (r[5] and r[5] >= since)]

    answers = len(recs)
    right = sum(1 for r in recs if r[2])
    minutes = round(sum(min(max(r[4] or 0, 0), CAP_MS) for r in recs) / 60000)
    days = sorted({_day(r[5]) for r in recs if r[5]})
    last_at = max((r[5] for r in recs if r[5]), default=None)

    # 每个词: 范围内的作答 + 之后有没有第一次就写对过(看全部时间)
    errors: Counter = Counter()
    error_examples: dict[str, list] = defaultdict(list)
    form_kinds: Counter = Counter()
    form_words: dict[str, list] = defaultdict(list)
    base_form = 0
    patterns: Counter = Counter()
    pattern_words: dict[tuple, list] = defaultdict(list)
    words: dict[int, dict] = {}
    by_word_all: dict[int, list] = defaultdict(list)
    for r in all_recs:
        by_word_all[r[1]].append(r)
    unit_ans: dict[int, list[int]] = defaultdict(lambda: [0, 0])
    unit_last: dict[int, datetime] = {}
    daily: dict[str, list[int]] = defaultdict(lambda: [0, 0])
    for _uid, wid, ok, ans, _ms, at in recs:
        info = winfo.get(wid) or {"word": "?", "sentence": None, "unit_id": None}
        if info.get("unit_id"):
            ua = unit_ans[info["unit_id"]]
            ua[0] += 1
            ua[1] += 1 if ok else 0
            if at and (info["unit_id"] not in unit_last or at > unit_last[info["unit_id"]]):
                unit_last[info["unit_id"]] = at
        if at:
            d = daily[_day(at)]
            d[0] += 1
            d[1] += 1 if ok else 0
        w = words.setdefault(wid, {"word_id": wid, "word": info["word"], "tries": 0, "wrong": 0, "last_wrote": None,
                                   "last_code": None, "last_at": None})
        w["tries"] += 1
        if ok:
            continue
        c = classify_wrong(info["word"], info.get("sentence"), ans, known, info.get("pos"))
        code = c["code"]
        errors[code] += 1
        if len(error_examples[code]) < 6 and not any(x["word"] == info["word"] for x in error_examples[code]):
            error_examples[code].append({"word": info["word"], "expected": c["expected"], "wrote": ans or ""})
        if code == "form":
            form_kinds[c["form_kind"]] += 1
            base_form += 1 if c.get("base") else 0
            if info["word"] not in form_words[c["form_kind"]]:
                form_words[c["form_kind"]].append(info["word"])
        if c.get("pattern"):
            patterns[c["pattern"]] += 1
            if info["word"] not in pattern_words[c["pattern"]]:
                pattern_words[c["pattern"]].append(info["word"])
        w["wrong"] += 1
        w["last_wrote"] = ans or ""
        w["last_code"] = code          # 「写成」显示最后一次写的,「哪种错」也跟着最后一次,不然对不上
        w["expected"] = c["expected"]
        w["last_at"] = at

    retries = L["retries"].get(sid, [])
    fixed = sum(1 for r in retries if r[2])
    retry_by_word: dict[int, list[int]] = defaultdict(lambda: [0, 0])
    for r in retries:
        retry_by_word[r[1]][0 if r[2] else 1] += 1

    # 完成度
    prog = L["progress"].get(sid, {})
    studied = {u for u in L["studied"].get(sid, set()) if u in umeta and umeta[u]["has_examples"]}
    touched = {winfo[r[1]]["unit_id"] for r in recs if r[1] in winfo and winfo[r[1]]["unit_id"]}
    eligible = (studied | touched | {u for u, p in prog.items() if p["done"] and
                                     (not since or (p["completed_at"] or p["last"] or datetime.min) >= since)})
    eligible = {u for u in eligible if u in umeta}
    done = {u for u in eligible if prog.get(u, {}).get("done")}
    doing = {u for u in eligible - done if u in touched or u in prog}
    todo = eligible - done - doing

    wrong_words = [w for w in words.values() if w["wrong"]]
    still_wrong = 0
    for w in wrong_words:
        later = [r for r in by_word_all[w["word_id"]] if r[5] and w["last_at"] and r[5] > w["last_at"]]
        w["later_right"] = any(r[2] for r in later)
        still_wrong += 0 if w["later_right"] else 1

    wrong_total = answers - right
    rate = right / answers if answers else None
    reasons = []
    if answers >= MIN_ANSWERS and rate is not None and rate < WEAK_RATE:
        reasons.append(f"第一次写对 {round(rate * 100)}%")
    if errors["blank"] >= GIVE_UP_MIN and wrong_total and errors["blank"] / wrong_total >= GIVE_UP_SHARE:
        reasons.append(f"{errors['blank']} 次没写就看答案")
    top_error = None
    if errors:
        code, n = max(errors.items(), key=lambda kv: (kv[1], -ERROR_ORDER.index(kv[0])))
        top_error = {"code": code, "label": ERROR_TYPES[code]["label"], "times": n}

    row = {
        "id": sid,
        "has_data": answers > 0,
        "answers": answers, "first_right": right, "rate": rate, "enough": answers >= MIN_ANSWERS,
        "gave_up": errors["blank"], "form_errors": errors["form"],
        "active_days": len(days), "minutes": minutes, "last_at": _iso(last_at),
        "units_eligible": len(eligible), "units_done": len(done), "units_doing": len(doing), "units_todo": len(todo),
        "completion": (len(done) / len(eligible)) if eligible else None,
        "wrong_words": len(wrong_words), "still_wrong": still_wrong,
        "retry_fixed": fixed, "retry_revealed": len(retries) - fixed,
        "top_error": top_error,
        "attention": bool(reasons), "reasons": reasons,
    }
    if not detail:
        row["_errors"] = errors
        row["_form_kinds"] = form_kinds
        row["_wrong"] = [(w["word_id"], w["last_wrote"], w["last_code"], w["later_right"]) for w in wrong_words]
        row["_units"] = {"eligible": eligible, "done": done, "doing": doing, "ans": dict(unit_ans)}
        return row

    # ---- 详细版(学生详情页)
    error_types = [{"code": c, **ERROR_TYPES[c], "times": errors[c], "examples": error_examples[c]}
                   for c in ERROR_ORDER if errors[c]]
    error_types.sort(key=lambda e: -e["times"])
    forms = [{"kind": k, "label": FORM_KINDS[k], "times": n, "words": form_words[k][:6]}
             for k, n in form_kinds.most_common()]
    pats = [{"expect": p[0], "got": p[1], "times": n, "words": pattern_words[p][:4]}
            for p, n in patterns.most_common() if n >= PATTERN_MIN]

    wlist = []
    for w in wrong_words:
        info = winfo.get(w["word_id"]) or {}
        code = w["last_code"]
        rf, rr = retry_by_word.get(w["word_id"], [0, 0])
        wlist.append({
            "word_id": w["word_id"], "word": w["word"], "expected": w.get("expected") or w["word"],
            "sentence": blank_sentence(info.get("sentence"), w["word"]) or info.get("sentence"),
            "translation": info.get("translation"), "meaning": info.get("meaning"),
            "unit": info.get("unit"), "book": info.get("book"),
            "tries": w["tries"], "wrong": w["wrong"], "wrote": w["last_wrote"],
            "error_code": code, "error_label": ERROR_TYPES[code]["label"],
            "later_right": w["later_right"], "last_at": _iso(w["last_at"]),
            "retry_fixed": rf, "retry_revealed": rr,
            "_t": w["last_at"].timestamp() if w["last_at"] else 0,
        })
    # 还没写对的在前、错得多的在前、最近错的在前
    wlist.sort(key=lambda x: (x["later_right"], -x["wrong"], -x["_t"]))
    for x in wlist:
        x.pop("_t")

    units = []
    for u in eligible:
        m = umeta[u]
        ans_n, ans_r = unit_ans.get(u, [0, 0])
        p = prog.get(u, {})
        units.append({
            "unit_id": u, "unit": m["unit"], "unit_number": m["unit_number"], "book": m["book"],
            "status": "done" if u in done else "doing" if u in doing else "todo",
            "answers": ans_n, "first_right": ans_r,
            "last_at": _iso(unit_last.get(u) or p.get("last")), "completed_at": _iso(p.get("completed_at")),
        })
    order = {"doing": 0, "todo": 1, "done": 2}
    units.sort(key=lambda x: (order[x["status"]], x["book"] or "", x["unit_number"] or 0))

    return {
        "summary": row,
        "error_types": error_types,
        "form_kinds": forms,
        "base_form": base_form,
        "spelling_patterns": pats,
        "words": wlist[:TOP_WORDS],
        "words_total": len(wlist),
        "units": units,
        "daily": [{"day": d, "n": v[0], "right": v[1]} for d, v in sorted(daily.items())],
        "advice": _advice(row, errors, form_kinds, pats, todo, umeta),
        "has_data": answers > 0 or bool(eligible),
    }


def _advice(row: dict, errors: Counter, form_kinds: Counter, pats: list, todo: set, umeta: dict) -> list[str]:
    out: list[str] = []
    if not row["answers"]:
        if row["units_eligible"]:
            out.append(f"学过 {row['units_eligible']} 个有例句的单元,还没做过填句。让他在单元里点「基础巩固 → 填句」做一个。")
        return out
    wrong = row["answers"] - row["first_right"]
    if wrong:
        code = max(ERROR_ORDER, key=lambda c: (errors[c], -ERROR_ORDER.index(c)))
        if errors[code] >= 2:
            msg = f"写错最多的是「{ERROR_TYPES[code]['label']}」({errors[code]} 次): {ERROR_TYPES[code]['how']}"
            if code == "form" and form_kinds:
                k, n = form_kinds.most_common(1)[0]
                msg += f"。最常漏的是{FORM_KINDS[k]}({n} 次)"
            out.append(msg)
    if pats:
        p = pats[0]
        out.append(f"拼写老毛病: 该写 {p['expect']} 常写成 {p['got']}({p['times']} 次,如 {'、'.join(p['words'][:3])})")
    if errors["blank"] >= GIVE_UP_MIN and wrong and errors["blank"] / wrong >= GIVE_UP_SHARE:
        out.append(f"有 {errors['blank']} 次没写就看了答案,占写错的 {round(errors['blank'] / wrong * 100)}%。")
    if row["retry_fixed"] + row["retry_revealed"] >= 3:
        if row["retry_fixed"] >= row["retry_revealed"]:
            out.append(f"写错后给了提示,{row['retry_fixed']} 次自己改对了: 多半是差一点,多练几遍能记住。")
        else:
            out.append(f"写错后给了提示,{row['retry_revealed']} 次还是要看答案: 这些词是真不会,要回去重新背。")
    if todo:
        names = [f"{umeta[u]['unit']}" for u in list(todo)[:3] if u in umeta]
        out.append(f"还有 {len(todo)} 个学过的单元没做填句(如 {'、'.join(names)})。")
    if row["still_wrong"]:
        out.append(f"{row['still_wrong']} 个写错的词之后还没写对过,下面「写错的词」里排在最前。")
    if not out:
        out.append("填句做得不错,第一次就写对的多,继续保持。")
    return out


# ------------------------------------------------------------------ 对外
async def build(db: AsyncSession, student_id: int, days: int = DAYS) -> dict:
    L = await _load(db, [student_id], days)
    out = _student(student_id, L, detail=True)
    out["days"] = days
    out["since_retry"] = "2026-11-29"
    return out


async def class_overview(db: AsyncSession, student_ids: list[int], names: dict[int, str], days: int = DAYS) -> dict:
    L = await _load(db, student_ids, days)
    rows = [_student(sid, L, detail=False) for sid in student_ids]
    winfo, umeta = L["winfo"], L["umeta"]

    errors: Counter = Counter()
    form_kinds: Counter = Counter()
    hard: dict[int, dict] = {}
    units: dict[int, dict] = {}
    for r in rows:
        r["name"] = names.get(r["id"]) or f"学生 {r['id']}"
        errors.update(r.pop("_errors"))
        form_kinds.update(r.pop("_form_kinds"))
        for wid, wrote, code, later_right in r.pop("_wrong"):
            h = hard.setdefault(wid, {"word_id": wid, "students": [], "codes": Counter(), "wrote": Counter(),
                                      "fixed_later": 0})
            h["students"].append(r["name"])
            h["codes"][code] += 1
            if wrote:
                h["wrote"][wrote.strip().lower()] += 1
            h["fixed_later"] += 1 if later_right else 0
        u = r.pop("_units")
        for uid in u["eligible"]:
            x = units.setdefault(uid, {"studied": 0, "done": 0, "doing": 0, "answers": 0, "right": 0})
            x["studied"] += 1
            x["done"] += 1 if uid in u["done"] else 0
            x["doing"] += 1 if uid in u["doing"] else 0
        for uid, (n, ok) in u["ans"].items():
            x = units.setdefault(uid, {"studied": 0, "done": 0, "doing": 0, "answers": 0, "right": 0})
            x["answers"] += n
            x["right"] += ok

    # 每个词有几个人第一次写过(算「n 人里 m 人错」)
    tried: dict[int, set] = defaultdict(set)
    for sid in student_ids:
        for rec in L["recs"].get(sid, []):
            if not L["since"] or (rec[5] and rec[5] >= L["since"]):
                tried[rec[1]].add(sid)
    hard_words = []
    for wid, h in hard.items():
        info = winfo.get(wid) or {}
        code = max(h["codes"].items(), key=lambda kv: kv[1])[0]
        hard_words.append({
            "word_id": wid, "word": info.get("word", "?"),
            "expected": expected_form(info.get("sentence"), info.get("word", "")),
            "sentence": blank_sentence(info.get("sentence"), info.get("word", "")) or info.get("sentence"),
            "translation": info.get("translation"), "unit": info.get("unit"),
            "students_wrong": len(h["students"]), "students_tried": len(tried.get(wid, ())),
            "names": h["students"][:6], "fixed_later": h["fixed_later"],
            "error_code": code, "error_label": ERROR_TYPES[code]["label"],
            "wrote": [{"wrote": w, "times": n} for w, n in h["wrote"].most_common(3)],
        })
    hard_words.sort(key=lambda x: (-x["students_wrong"], -(x["students_wrong"] / max(x["students_tried"], 1)), x["word"]))

    unit_rows = []
    for uid, x in units.items():
        m = umeta.get(uid)
        if not m or not x["studied"]:
            continue
        unit_rows.append({"unit_id": uid, "unit": m["unit"], "unit_number": m["unit_number"], "book": m["book"],
                          "studied": x["studied"], "done": x["done"], "doing": x["doing"],
                          "answers": x["answers"], "first_right": x["right"]})
    # 学的人多、做完的少的单元排前(老师最该催的)
    unit_rows.sort(key=lambda u: (-(u["studied"] - u["done"]), u["book"] or "", u["unit_number"] or 0))

    tried_rows = [r for r in rows if r["has_data"]]
    answers = sum(r["answers"] for r in rows)
    right = sum(r["first_right"] for r in rows)
    order = lambda r: (0 if r["attention"] else 1 if not r["has_data"] else 2,  # noqa: E731
                       r["rate"] if r["rate"] is not None else 2, -r["units_todo"])
    rows.sort(key=order)
    return {
        "summary": {
            "students": len(rows), "tried": len(tried_rows), "answers": answers, "first_right": right,
            "rate": right / answers if answers else None,
            "attention": sum(1 for r in rows if r["attention"]),
            "units_eligible": sum(r["units_eligible"] for r in rows), "units_done": sum(r["units_done"] for r in rows),
            "retry_fixed": sum(r["retry_fixed"] for r in rows), "retry_revealed": sum(r["retry_revealed"] for r in rows),
            "gave_up": errors["blank"],
        },
        "error_types": [{"code": c, "label": ERROR_TYPES[c]["label"], "desc": ERROR_TYPES[c]["desc"],
                         "how": ERROR_TYPES[c]["how"], "times": errors[c]} for c in ERROR_ORDER if errors[c]],
        "form_kinds": [{"kind": k, "label": FORM_KINDS[k], "times": n} for k, n in form_kinds.most_common()],
        "hard_words": hard_words[:TOP_CLASS_WORDS],
        "units": unit_rows[:30],
        "students": rows,
    }
