"""分类记忆「连连看」的规则(2026-12-08,用户「在分类加个中英文连连看」)

规则在前端 frontend/src/components/classify/matchModel.ts(纯函数),这里用前端自带的 esbuild 打成小脚本丢给 node 跑。
没有 node / esbuild 的机器自动跳过。

锁住的几件事:
1. 一版最多 6 对,一组按词数平均分版(10 = 5+5、20 = 5×4、12 = 6+6、13 = 5+4+4),每个词正好出现一次,第一版是这一组前面的词
2. 拼写一样 / 中文一样的两个词能分开就不放同一版
3. 右边中文打乱后不和左边同一行对着
4. 连对的判定: 同一个词算对、别的词算错;同一版真有两个「大的」时连哪个都算对,而且都能连完
5. 连错两次的提示先指它自己那个词
6. 一组不到 3 个词不玩;连错过的词按先后去重
7. 连连看不记分: 组件里不调任何写学习记录 / 交作业的接口;分类页从分类进连连看、从连连看进听写,刷新能接着回到连连看
"""
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

FRONT = Path(__file__).resolve().parents[2] / "frontend"
ESBUILD = FRONT / "node_modules" / ".bin" / "esbuild"

SCRIPT = r"""
import {
  planBoards, buildBoards, judgePair, partnerOf, confusedIds, shouldPlayMatch, bestLine, formatClock, MAX_PER_BOARD,
} from '__F__/src/components/classify/matchModel';

// 固定种子的随机数,结果可重现
function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1, word: `w${i + 1}`, meaning: `意思${i + 1}`, part_of_speech: 'n.' }));

const sizes: Record<string, number[]> = {};
const firstBoardIds: Record<string, number[]> = {};
const everyOnce: Record<string, boolean> = {};
for (const n of [1, 2, 3, 5, 6, 7, 10, 12, 13, 18, 20, 23]) {
  const b = planBoards(mk(n));
  sizes[n] = b.map(x => x.length);
  firstBoardIds[n] = b[0].map(w => w.id);
  const ids = b.flat().map(w => w.id).sort((a, c) => a - c);
  everyOnce[n] = ids.length === n && ids.every((id, i) => id === i + 1);
}

// 拼写一样 / 中文一样的分开放
const clashWords = mk(10);
clashWords[1].meaning = '意思1';                 // w2 和 w1 中文一样
clashWords[3].word = 'w1';                       // w4 和 w1 拼写一样
const clashBoards = planBoards(clashWords).map(b => b.map(w => w.id));

// 右边不和左边同一行对着(很多个种子都试)
let aligned = 0;
let boardsChecked = 0;
for (let seed = 1; seed <= 300; seed++) {
  for (const b of buildBoards(mk(10), rng(seed))) {
    boardsChecked++;
    b.right.forEach((r, i) => { if (r.id === b.left[i].id) aligned++; });
  }
}

// 判对错
const big = { id: 1, word: 'big', meaning: '大的', part_of_speech: 'adj.' };
const large = { id: 2, word: 'large', meaning: '大的', part_of_speech: 'adj.' };
const cat = { id: 3, word: 'cat', meaning: '猫', part_of_speech: 'n.' };
const board = { left: [big, large, cat], right: [cat, large, big] };
const none = new Set<number>();
const judge = {
  same: judgePair(board, none, none, 3, 3),
  wrong: judgePair(board, none, none, 1, 3),
  synonymCross: judgePair(board, none, none, 1, 2),
  // big 连了 large 的「大的」以后,large 连 big 的「大的」也算对,cat 照样连得上
  synonymRest: judgePair(board, new Set([1]), new Set([2]), 2, 1),
  catAfter: judgePair(board, new Set([1, 2]), new Set([1, 2]), 3, 3),
  alreadyUsed: judgePair(board, new Set([1]), new Set([1]), 1, 1),
  // 「n. 苹果」和「n.苹果」算同一个中文
  spacing: judgePair(
    { left: [{ id: 7, word: 'apple', meaning: '苹果', part_of_speech: 'n.' }, { id: 8, word: 'apples', meaning: 'n.苹果' }],
      right: [{ id: 8, word: 'apples', meaning: 'n.苹果' }, { id: 7, word: 'apple', meaning: '苹果', part_of_speech: 'n.' }] },
    none, none, 7, 8),
};
const partner = {
  own: partnerOf(board, none, none, 'L', 1),
  ownR: partnerOf(board, none, none, 'R', 3),
  afterOwnUsed: partnerOf(board, new Set([2]), new Set([1]), 'L', 1),
};

console.log(JSON.stringify({
  max: MAX_PER_BOARD, sizes, firstBoardIds, everyOnce, clashBoards, aligned, boardsChecked, judge, partner,
  confused: confusedIds([[1, 2], [3, 2], [1, 4]]),
  play: [shouldPlayMatch(1), shouldPlayMatch(2), shouldPlayMatch(3), shouldPlayMatch(20)],
  clock: [formatClock(0), formatClock(59.9), formatClock(61), formatClock(600)],
  best: [bestLine(null, 40), bestLine(50, 42), bestLine(42, 42), bestLine(30, 42)],
}));
"""


@pytest.fixture(scope="module")
def result(tmp_path_factory):
    if not shutil.which("node") or not ESBUILD.exists():
        pytest.skip("没有 node 或前端 esbuild")
    d = tmp_path_factory.mktemp("classifymatch")
    src = d / "t.ts"
    src.write_text(SCRIPT.replace("__F__", str(FRONT)), encoding="utf-8")
    out = d / "t.cjs"
    subprocess.run([str(ESBUILD), str(src), "--bundle", "--platform=node", f"--outfile={out}", "--log-level=error"],
                   check=True, cwd=FRONT, timeout=120)
    run = subprocess.run(["node", str(out)], check=True, capture_output=True, text=True, timeout=60,
                         env={"TZ": "Asia/Shanghai", "PATH": shutil.which("node").rsplit("/", 1)[0]})
    return json.loads(run.stdout)


def test_boards_split_evenly_and_keep_order(result):
    assert result["max"] == 6
    s = result["sizes"]
    assert s["10"] == [5, 5]
    assert s["20"] == [5, 5, 5, 5]
    assert s["12"] == [6, 6]
    assert s["13"] == [5, 4, 4]
    assert s["7"] == [4, 3]
    assert s["23"] == [6, 6, 6, 5]
    assert all(max(v) <= 6 for v in s.values())
    assert all(result["everyOnce"].values())
    # 第一版就是这一组前面那几个词(连完先认的是分类时先见到的)
    assert result["firstBoardIds"]["10"] == [1, 2, 3, 4, 5]


def test_same_spelling_or_meaning_go_to_different_boards(result):
    boards = result["clashBoards"]
    where = {i: bi for bi, b in enumerate(boards) for i in b}
    assert where[1] != where[2]      # 中文一样
    assert where[1] != where[4]      # 拼写一样
    assert sorted(len(b) for b in boards) == [5, 5]


def test_right_column_never_lines_up_with_left(result):
    assert result["boardsChecked"] == 600
    assert result["aligned"] == 0


def test_judge_pairs(result):
    j = result["judge"]
    assert j["same"] is True
    assert j["wrong"] is False
    assert j["synonymCross"] is True
    assert j["synonymRest"] is True
    assert j["catAfter"] is True
    assert j["alreadyUsed"] is False
    assert j["spacing"] is True


def test_hint_points_at_own_word_first(result):
    p = result["partner"]
    assert p["own"] == 1
    assert p["ownR"] == 3
    # 自己那个「大的」已经被 large 连走了: 指另一个「大的」
    assert p["afterOwnUsed"] == 2


def test_small_groups_skip_and_summary_helpers(result):
    assert result["play"] == [False, False, True, True]
    assert result["confused"] == [1, 2, 3, 4]
    assert result["clock"] == ["0:00", "0:59", "1:01", "10:00"]
    first, faster, same, slower = result["best"]
    assert "第一次" in first
    assert "8 秒" in faster
    assert "一样" in same
    assert "0:30" in slower


def test_match_phase_writes_no_records_and_is_wired_into_classify():
    comp = (FRONT / "src/components/classify/MatchPhase.tsx").read_text(encoding="utf-8")
    # 不记分: 不碰学习记录 / 作业 / 复习记录这些接口
    for banned in ("createLearningRecords", "submitHomeworkAttempt", "submitReviewRecords", "api/learningRecords", "api/homework", "apiClient"):
        assert banned not in comp, banned
    page = (FRONT / "src/pages/WordClassifyLearning.tsx").read_text(encoding="utf-8")
    assert re.search(r"type Phase = [^;]*'match'", page)
    # 分类完先连连看(一组不到 3 个词直接听写),连完去听写
    assert "setPhase(shouldPlayMatch(currentGroupWords.length) ? 'match' : 'dictation')" in page
    assert re.search(r"handleMatchComplete = useCallback\(\(\) => \{\s*setPhase\('dictation'\)", page)
    # 刷新以后能回到连连看(存档恢复认这个阶段)
    assert re.search(r"validPhases: Phase\[\] = \[[^\]]*'match'", page)
