"""学生首页「今天的闯关地图」怎么排格子(2026-12-04,用户选了方案 B)

规则在前端 frontend/src/components/home/questModel.ts(纯函数),这里用前端自带的 esbuild 打成小脚本丢给 node 跑。
没有 node / esbuild 的机器自动跳过。

锁住的几件事:
1. 签到永远是第一格;没签到时「现在该做的」一定是签到那一格(签到才能做作业)
2. 小鹰老师的加练(extra_items)不进路,放宝箱后面的「还想多练」—— 它不算今天的任务
3. 明天才开放的(is_locked / content locked)不进路,只进 later;过期的(overdue)哪都不放
4. 今天做完的按完成时间排在前面,没做的按小鹰老师排的顺序在后面;今天次数用完的算走过了(failed)
5. 老师没布置成作业的今日复习也上路;布置了的(content daily_review)不重复放
6. 路上都做完了才开宝箱(allDone);今天没任务时 hasTasks=false、不出宝箱
7. 格子比地图上的空地多时沿小路插,不会挤到一处、也不会跑出地图
"""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

FRONT = Path(__file__).resolve().parents[2] / "frontend"
ESBUILD = FRONT / "node_modules" / ".bin" / "esbuild"

SCRIPT = r"""
import { buildQuest, layoutSlots, SLOTS_TALL, CHEST_TALL, SLOTS_WIDE, CHEST_WIDE } from '__F__/src/components/home/questModel';

const now = new Date(2026, 11, 4, 15, 0, 0);          // 本地 12-04 15:00
const utc = (h: number) => new Date(2026, 11, 4, h, 0, 0).toISOString().replace('Z', '');   // 后端那种不带 Z 的 UTC
const hw = (id: number, over: Record<string, unknown> = {}) => ({
  id, homework_id: id, title: 't', unit_id: 1, unit_name: `U${id}`, book_name: '人教版七年级上册(含短语)',
  learning_mode: 'classify', target_score: 80, max_attempts: 3, assigned_at: utc(8), status: 'pending',
  attempts_count: 0, best_score: 0, total_time_spent: 0, teacher_name: '王老师', is_locked: false,
  available_from: null, group_index: null, location_type: 'classroom', ...over,
});
const ct = (id: number, kind: string, over: Record<string, unknown> = {}) => ({
  id, homework_id: id, kind, kind_label: kind, title: 't', description: null, target_name: `T${id}`, target_id: 1,
  status: 'pending', route: '/r', available_from: '2026-12-04T00:00:00', deadline: null, completed_at: null, teacher_name: '王老师', ...over,
});
const ap = {
  active: true, checked_in: true, pass_line: 85, pass_line_reason: '',
  items: [
    { kind: 'round', unit_id: 1, unit_name: 'U2', groups: [1], round: 2, words: 10, done: false, batch: 0, assignment_id: 2, is_content: false },
    { kind: 'new', unit_id: 1, unit_name: 'U1', groups: [2], round: 1, words: 10, done: false, batch: 0, assignment_id: 1, is_content: false },
  ],
  extra_items: [{ kind: 'new', unit_id: 1, unit_name: 'U9', groups: [3], round: 1, words: 10, done: false, batch: 1, assignment_id: 9, is_content: false }],
  extra_open: false, extra_left: 3,
};
const dr = { date: '2026-12-04', total: 20, done: 5, remaining: 15, backlog: 40, completed: false, size: 20 };

const full = buildQuest({
  checkin: { checked_in: true, checkin_time: '08:10' },
  homework: [
    hw(1), hw(2),
    hw(3, { status: 'completed', best_score: 95, completed_at: utc(10) }),
    hw(4, { status: 'completed', best_score: 90, completed_at: utc(9) }),
    hw(5, { is_locked: true, available_from: '2026-12-05T00:00:00' }),
    hw(6, { status: 'overdue' }),
    hw(7, { status: 'failed', started_at: utc(11) }),
    hw(8, { status: 'completed', best_score: 99, completed_at: new Date(2026, 11, 2, 10).toISOString().replace('Z', '') }),
    hw(9),
  ] as any,
  content: [ct(11, 'sentence'), ct(12, 'phonetic_video', { status: 'locked', available_from: '2026-12-06T00:00:00' })] as any,
  autopilot: ap as any, dailyReview: dr as any, quiz: { enabled: true, reason: '', today: null } as any, now,
});
const keys = (v: any) => v.road.map((n: any) => n.key);

const notIn = buildQuest({
  checkin: { checked_in: false, checkin_time: null }, homework: [hw(1)] as any, content: [] as any,
  autopilot: null, dailyReview: null, quiz: null, now,
});
const assignedReview = buildQuest({
  checkin: { checked_in: true, checkin_time: '08:00' }, homework: [] as any,
  content: [ct(21, 'daily_review')] as any, autopilot: null, dailyReview: dr as any, quiz: null, now,
});
const allDone = buildQuest({
  checkin: { checked_in: true, checkin_time: '08:00' },
  homework: [hw(1, { status: 'completed', best_score: 90, completed_at: utc(9) })] as any, content: [] as any,
  autopilot: null, dailyReview: { ...dr, done: 20, remaining: 0, completed: true } as any, quiz: null, now,
});
const empty = buildQuest({
  checkin: { checked_in: true, checkin_time: '08:00' }, homework: [] as any, content: [] as any,
  autopilot: null, dailyReview: null, quiz: null, resumeBook: { id: 13, name: '人教版七年级上册' }, now,
});
const waiting = buildQuest({
  checkin: { checked_in: false, checkin_time: null }, homework: [] as any, content: [] as any,
  autopilot: { active: false, waiting_checkin: true, checked_in: false, pass_line: 80, pass_line_reason: '' } as any,
  dailyReview: null, quiz: null, now,
});

const spread = (pts: number[][], aspect: number) => {
  let min = Infinity;
  for (let i = 1; i < pts.length; i++) min = Math.min(min, Math.hypot((pts[i][0] - pts[i - 1][0]) * aspect, pts[i][1] - pts[i - 1][1]));
  return { min, inside: pts.every(([x, y]) => x > 0 && x < 100 && y > 0 && y < 100), n: pts.length };
};

console.log(JSON.stringify({
  full: { road: keys(full), bonus: full.bonus.map((n: any) => n.key), later: full.later.length, nowIndex: full.nowIndex,
    failed: full.road.find((n: any) => n.key === 'w7')?.failed, allDone: full.allDone, left: full.left,
    firstTodoChips: full.road.find((n: any) => n.key === 'w2')?.chips },
  notIn: { road: keys(notIn), nowIndex: notIn.nowIndex },
  assignedReview: keys(assignedReview),
  allDone: { allDone: allDone.allDone, left: allDone.left, hasTasks: allDone.hasTasks },
  empty: { hasTasks: empty.hasTasks, allDone: empty.allDone, bonus: empty.bonus.map((n: any) => n.key) },
  waiting: { road: keys(waiting), waiting: waiting.waitingCheckin, nowIndex: waiting.nowIndex },
  layout: {
    tall12: spread(layoutSlots(12, SLOTS_TALL, CHEST_TALL, 2 / 3), 2 / 3),
    wide10: spread(layoutSlots(10, SLOTS_WIDE, CHEST_WIDE, 1.5), 1.5),
    wide4: layoutSlots(4, SLOTS_WIDE, CHEST_WIDE, 1.5),
  },
}));
"""


@pytest.fixture(scope="module")
def result(tmp_path_factory):
    if not shutil.which("node") or not ESBUILD.exists():
        pytest.skip("没有 node 或前端 esbuild")
    d = tmp_path_factory.mktemp("homequest")
    src = d / "t.ts"
    src.write_text(SCRIPT.replace("__F__", str(FRONT)), encoding="utf-8")
    out = d / "t.cjs"
    subprocess.run([str(ESBUILD), str(src), "--bundle", "--platform=node", f"--outfile={out}", "--log-level=error"],
                   check=True, cwd=FRONT, timeout=120)
    run = subprocess.run(["node", str(out)], check=True, capture_output=True, text=True, timeout=60,
                         env={"TZ": "Asia/Shanghai", "PATH": shutil.which("node").rsplit("/", 1)[0]})
    return json.loads(run.stdout)


def test_road_order_and_what_stays_off_the_road(result):
    f = result["full"]
    # 签到 → 今天做完的(按完成时间: w4 9 点、w3 10 点、w7 次数用完 11 点)→ 没做的按小鹰老师排的顺序(w2 再 w1)
    # → 老师布置的句子 c11 → 今日复习;w5 明天开放、w6 过期、w8 前天做完的、w9 加练都不在路上
    assert f["road"] == ["checkin", "w4", "w3", "w7", "w2", "w1", "c11", "review"]
    assert f["bonus"] == ["x9", "quiz"]
    assert f["later"] == 2           # w5 + 视频 c12
    assert f["failed"] is True
    assert f["nowIndex"] == 4        # 第一个没做的 = w2
    assert f["left"] == 4 and f["allDone"] is False
    assert "过关线 85" in f["firstTodoChips"] and "第 2 轮" in f["firstTodoChips"]


def test_not_checked_in_points_at_checkin(result):
    assert result["notIn"] == {"road": ["checkin", "w1"], "nowIndex": 0}
    # 自动班没签到: 路上放一格「等你签到」,签到那一刻小鹰老师才排
    assert result["waiting"] == {"road": ["checkin", "wait"], "waiting": True, "nowIndex": 0}


def test_daily_review_not_doubled_when_assigned(result):
    assert result["assignedReview"] == ["checkin", "c21"]


def test_chest_opens_only_when_road_is_done(result):
    assert result["allDone"] == {"allDone": True, "left": 0, "hasTasks": True}
    e = result["empty"]
    assert e["hasTasks"] is False and e["allDone"] is False
    assert e["bonus"] == ["book"]    # 今天没任务: 给「接着学」


def test_layout_spreads_along_the_road(result):
    lay = result["layout"]
    for k in ("tall12", "wide10"):
        assert lay[k]["inside"], k
        assert lay[k]["min"] > 5, (k, lay[k]["min"])     # 相邻两格至少隔开一个格子的宽度
    # 4 格时挑均匀散开的空地,第一块和最后一块都用上
    assert lay["wide4"][0] == [6.9, 82.2] and lay["wide4"][-1] == [85.4, 52.8]
