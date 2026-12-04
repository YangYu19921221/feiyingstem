/**
 * 首页「到了一个里程碑」小卡片: 连着学 7 / 30 / 100 天、背过 100 / 500 / 1000 / 3000 / 5000 个不同的词。
 * 一次只出一张(挑最大的那个没看过的);点「收下」把现在已经到了的都记成看过,以后到下一个才再出。
 * 看过的记在这台设备上(eh_ms_seen_{uid});换设备会再看到一次最近那张,不碍事。
 * 词数用 /student/stats 的 unique_words(学习记录里出现过的不同词条),没有这个字段的老后端就只看天数。
 */
import { useState } from 'react';

interface Milestone { key: string; art: string; title: string; desc: string }

const STREAK = [7, 30, 100];
const WORDS = [100, 500, 1000, 3000, 5000];

function reached(streakDays: number, uniqueWords: number | null): Milestone[] {
  const out: Milestone[] = [];
  for (const n of STREAK) {
    if (streakDays >= n) {
      out.push({
        key: `streak${n}`,
        art: `ms-streak${n}`,
        title: `连着学了 ${n} 天!`,
        desc: n >= 100 ? '一百天一天没落下,这份坚持比什么都厉害。' : n >= 30 ? '一个月天天都来,记住的词会越来越牢。' : '一周天天都来了,保持住,明天见。',
      });
    }
  }
  if (uniqueWords !== null) {
    for (const n of WORDS) {
      if (uniqueWords >= n) {
        out.push({
          key: `words${n}`,
          art: `ms-words${n}`,
          title: `背过 ${n} 个词了!`,
          desc: n >= 3000 ? '这么多词,读英语文章会越来越轻松。' : n >= 1000 ? '一千个词了,课本里的大部分词你都见过了。' : '一个一个攒起来的,接着往下背。',
        });
      }
    }
  }
  return out;
}

function readSeen(uid: number): string[] {
  try { return JSON.parse(localStorage.getItem(`eh_ms_seen_${uid}`) || '[]'); } catch { return []; }
}

export default function MilestoneCard({ userId, streakDays, uniqueWords }: {
  userId: number | null;
  streakDays: number;
  uniqueWords: number | null;
}) {
  const [seen, setSeen] = useState<string[]>(() => (userId ? readSeen(userId) : []));
  if (!userId) return null;
  const all = reached(streakDays, uniqueWords);
  const fresh = all.filter((m) => !seen.includes(m.key));
  if (fresh.length === 0) return null;
  // 词数的里程碑比天数的难得,先给词数;同一种里挑最大的
  const pick = fresh.filter((m) => m.key.startsWith('words')).pop() ?? fresh.pop()!;
  const take = () => {
    const next = Array.from(new Set([...seen, ...all.map((m) => m.key)]));
    try { localStorage.setItem(`eh_ms_seen_${userId}`, JSON.stringify(next)); } catch { /* 存不了就只在这次页面里收起 */ }
    setSeen(next);
  };
  return (
    <section className="eh-card eh-home-ms" aria-label="里程碑">
      <img src={`/eh/art/${pick.art}.webp`} alt="" className="eh-home-msart" />
      <div className="eh-grow">
        <div className="eh-h3">{pick.title}</div>
        <div className="eh-t-sm eh-muted">{pick.desc}</div>
      </div>
      <button type="button" className="eh-btn eh-btn-primary eh-sm" onClick={take}>收下</button>
    </section>
  );
}
