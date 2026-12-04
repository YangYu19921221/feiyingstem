/**
 * 宠物对战 · 闯关地图(2026-11-12)
 *
 * 为什么要有: 以前每一场都是随手配的对手,打完没有「下一步」。现在一关一关往前走 ——
 * 8 个区域、每个区域 5 关,第 5 关是守关的大家伙;每关按答题表现记 1–3 颗星。
 * 规则(对手是谁、多强、怎么算星)全在后端 services/pet_trial,这里只管画和点。
 *
 * 场数照旧: 打一关吃一场对战场数(先做作业、做今日复习、学新词才有),这张图不绕开它 ——
 * 没场数时按钮上直接写原因。
 *
 * 2026-12 换成新设计(原型 screens/play/battle-hall.html 的 .mapcard): 一张图只画一个区域的 5 关,
 * 上面一排区域按钮切换;点一关先看它是谁、几颗星,再点「开打」(以前点圆点直接开打,手一抖就吃掉一场)。
 */
import { useEffect, useRef, useState } from 'react';
import type { TrialOverview, TrialStage } from '../../api/petBattle';
import { getPetImage } from '../../config/petSpecies';

interface Props {
  data: TrialOverview;
  /** 正在开哪一关(按钮转圈);没有是 null */
  starting: number | null;
  /** 今天没场数了 / 宠物受伤了: 按钮上写的那句话;能打是 null */
  blockReason: string | null;
  error?: string;
  onStart: (stage: number) => void;
}

function Stars({ n }: { n: number }) {
  return (
    <span className="eh-pt-stars" aria-label={`${n} 颗星`}>
      {[1, 2, 3].map((i) => <span key={i} className={i <= n ? undefined : 'eh-pt-off'} aria-hidden="true">★</span>)}
    </span>
  );
}

export default function TrialMap({ data, starting, blockReason, error, onStart }: Props) {
  const all = data.areas.flatMap((a) => a.stages);
  const next = all.find((s) => s.stage === data.next_stage) ?? null;
  const nextArea = data.areas.find((a) => a.stages.some((s) => s.stage === data.next_stage)) ?? data.areas[0];
  const maxStars = all.length * 3;
  const busy = starting !== null;

  // 看的是哪个区域、选的是哪一关(默认: 现在打到的那一关)
  const [areaIdx, setAreaIdx] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const area = data.areas.find((a) => a.index === areaIdx) ?? nextArea;
  const sel: TrialStage | null = all.find((s) => s.stage === picked && s.unlocked) ?? next;
  const selArea = data.areas.find((a) => a.stages.some((s) => s.stage === sel?.stage)) ?? nextArea;

  // 进来时把「现在打到的那个区域」的按钮滚进视野(手机上一排放不下 8 个)
  const regionsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = regionsRef.current?.querySelector<HTMLElement>('.eh-pt-now');
    if (el && regionsRef.current) regionsRef.current.scrollLeft = el.offsetLeft - 12;
  }, [nextArea?.index]);

  if (!area) return null;

  const pickArea = (idx: number) => {
    setAreaIdx(idx);
    const a = data.areas.find((x) => x.index === idx);
    // 切到别的区域: 选它里面最靠后的一个开了的关(没开放的区域不选,底下照旧写现在这一关)
    const open = a?.stages.filter((s) => s.unlocked) ?? [];
    if (open.length) setPicked(open[open.length - 1].stage);
  };

  return (
    <section
      className="eh-pt-map"
      aria-label="闯关地图"
      style={{ backgroundImage: `url(/battle-arena/${area.arena}.jpg)` }}
    >
      <div className="eh-pt-map-head">
        <span className="eh-pt-tagw"><b>闯关</b></span>
        <span className="eh-pt-tagw">已通过 <b>{data.cleared}</b> 关</span>
        <span className="eh-pt-tagw">★ <b>{data.total_stars}</b> / {maxStars}</span>
        {data.lap > 0 && <span className="eh-pt-tagw">第 {data.lap + 1} 圈 · 对手更强了</span>}
      </div>

      <div className="eh-pt-regions" ref={regionsRef} role="tablist" aria-label="区域">
        {data.areas.map((a) => {
          const open = a.stages.some((s) => s.unlocked);
          const done = a.stages.every((s) => s.cleared);
          const isNow = a.index === nextArea?.index;
          const on = a.index === area.index;
          const cls = [done ? 'eh-pt-done' : isNow ? 'eh-pt-now' : open ? '' : 'eh-pt-lock', on ? 'eh-on' : ''].filter(Boolean).join(' ');
          return (
            <button
              key={a.index}
              type="button"
              role="tab"
              aria-selected={on}
              className={cls}
              onClick={() => pickArea(a.index)}
              aria-label={`${a.name}${done ? ',全部通过' : open ? '' : ',还没开放'}`}
            >
              {a.index + 1} {a.name}{done ? ' ✓' : ''}
            </button>
          );
        })}
      </div>

      <div className="eh-pt-trail">
        {area.stages.map((s) => {
          const isNext = s.stage === data.next_stage;
          const isSel = s.stage === sel?.stage;
          const cls = [
            'eh-pt-stop',
            s.cleared ? 'eh-pt-done' : '',
            isNext ? 'eh-pt-now' : s.unlocked && !s.cleared ? 'eh-pt-open' : '',
            s.boss ? 'eh-pt-boss' : '',
            !s.unlocked ? 'eh-pt-lockd' : '',
            isSel ? 'eh-pt-sel' : '',
          ].filter(Boolean).join(' ');
          const label = !s.unlocked
            ? `第 ${s.stage} 关${s.boss ? ',守关' : ''},还没开放`
            : `第 ${s.stage} 关${s.boss ? ',守关' : ''},对手 ${s.pet_name}${s.cleared ? `,已通过,${s.stars} 颗星` : ''}`;
          return (
            <div key={s.stage} className={cls}>
              <button
                type="button"
                className="eh-pt-dot"
                disabled={!s.unlocked}
                aria-pressed={isSel}
                aria-label={label}
                title={s.unlocked ? s.pet_name : '先通过前一关'}
                onClick={() => setPicked(s.stage)}
              >
                {starting === s.stage ? <span className="eh-pt-spin" aria-hidden="true" /> : s.stage}
              </button>
              {s.cleared ? (
                <Stars n={s.stars} />
              ) : isNext ? (
                <span className="eh-pt-lab">{s.boss ? '守关' : '下一关'}</span>
              ) : s.boss ? (
                <span className="eh-pt-lab">守关</span>
              ) : (
                <span className="eh-pt-stars" aria-hidden="true" />
              )}
            </div>
          );
        })}
      </div>
      {!area.stages.some((s) => s.unlocked) && (
        <p className="eh-pt-maplock">打赢上一个区域的守关,这里才开放</p>
      )}

      <div className="eh-pt-mapfoot">
        {sel ? (
          <>
            <img src={getPetImage(sel.species, sel.evolution_stage ?? 1)} alt="" draggable={false} />
            <div className="eh-pt-foot-t">
              <div className="eh-h3">{selArea?.name} · 第 {sel.stage} 关{sel.boss ? ' · 守关' : ''}</div>
              <div className="eh-t-sm eh-muted">
                对手 {sel.pet_name}{sel.level ? ` Lv.${sel.level}` : ''}
                {sel.cleared ? <> · 已通过 <Stars n={sel.stars} /></> : sel.boss ? ' · 打赢它开下一个区域' : ''}
              </div>
              {sel.stage === data.next_stage && (sel.attempts ?? 0) >= 2 && (
                <div className="eh-t-xs eh-muted eh-mt-4">
                  这一关试过 {sel.attempts} 次了。答得快(3 秒内)伤害更高,连对 3 题能放大招
                </div>
              )}
              {blockReason && <div className="eh-t-sm eh-pt-block-why eh-mt-4">{blockReason}</div>}
              {error && <p role="alert" className="eh-pt-err eh-mt-4">{error}</p>}
            </div>
            <button
              type="button"
              className="eh-btn eh-btn-primary"
              onClick={() => onStart(sel.stage)}
              disabled={busy || !!blockReason}
            >
              {starting === sel.stage ? '正在进场…' : blockReason ? '现在还不能打' : sel.cleared ? '再打一次' : '开打'}
            </button>
          </>
        ) : (
          <div className="eh-pt-foot-t">
            <div className="eh-h3">这一圈全部通过了</div>
            {error && <p role="alert" className="eh-pt-err eh-mt-4">{error}</p>}
          </div>
        )}
      </div>
    </section>
  );
}
