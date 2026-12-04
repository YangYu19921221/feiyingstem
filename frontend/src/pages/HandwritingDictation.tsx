/**
 * 纸笔听写:App 报词 → 学生在纸上手写 → 拍照 → AI 批改 → 确认保存成绩
 *
 * 判分是服务端「盲转写 + 代码比对」,前端只展示结果;
 * 保存走 submitReliably 的 /student/records(mode='handwriting'),
 * 掌握度/日历/成就与其他模式同源。
 *
 * 2026-12 改版(折纸课桌,原型 .impeccable/mocks/student-redesign/screens/learn/handwriting-dictate.html):
 * 套学习舞台(components/practice/PracticeStage),顶上一直是「报词 → 拍照 → 批改 → 保存」四步;✕ / Esc 先问一句;
 * 开始前能选组(原来只能一组接一组);报词时能回上一题、空格再听一遍、回车下一题;换题 350ms 内的点击不算。
 * 报词、批改、保存的逻辑和原来同一份。样式在 styles/pages/handwriting.css(eh-hw-)。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import useAccidentalTapGuard from '../hooks/useAccidentalTapGuard';
import PracticeStage from '../components/practice/PracticeStage';
import PracticeStatus from '../components/practice/PracticeStatus';
import PracticeLoadError from '../components/practice/PracticeLoadError';
import { Kbd, SideKeysCard } from '../components/practice/SideCards';
import EhIcon from '../components/eh/EhIcon';
import '../styles/pages/handwriting.css';
import { startLearning } from '../api/progress';
import type { StartLearningResponse } from '../api/progress';
import { updateProgress } from '../api/progress';
import { createLearningRecords } from '../api/learningRecords';
import { gradeHandwriting } from '../api/handwriting';
import type { HandwritingGradeResponse } from '../api/handwriting';
import { useAudio } from '../hooks/useAudio';
import { toast } from '../components/Toast';
import { getErrorMessage } from '../utils/errorMessage';
import { getGroupSize, splitIntoGroups } from '../utils/groupSize';
import { compressImage } from '../utils/compressImage';

type Phase = 'intro' | 'dictate' | 'photo' | 'grading' | 'result' | 'saved';

const EMPTY_UNIT = '该单元暂时没有单词';

// 单题作答计时封顶(与后端 time_spent 脏值封顶口径一致)
const PER_WORD_MS_CAP = 120_000;

export default function HandwritingDictation() {
  const { unitId } = useParams<{ unitId: string }>();
  const navigate = useNavigate();
  const goBack = useGoBack('/student/dashboard');
  const { playAudio } = useAudio();

  const [learningData, setLearningData] = useState<StartLearningResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [phase, setPhase] = useState<Phase>('intro');
  const [groupIndex, setGroupIndex] = useState(0);
  const [index, setIndex] = useState(0);
  const [photoBlob, setPhotoBlob] = useState<Blob | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [gradeResp, setGradeResp] = useState<HandwritingGradeResponse | null>(null);
  const [saving, setSaving] = useState(false);
  /** 保存时没联网: 成绩在本机排队,联网后自动补交(原来只弹一下提示,这里在成绩下面一直写着) */
  const [savedOffline, setSavedOffline] = useState(false);
  /** 批改结果里写对的那些先收起来,错的排前面 */
  const [showAllRight, setShowAllRight] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const { markShown, isAccidentalTap } = useAccidentalTapGuard();

  const fileInputRef = useRef<HTMLInputElement>(null);
  // 逐题作答毫秒数(word_id → ms),报下一题时结算
  const timesRef = useRef<Record<number, number>>({});
  const wordStartRef = useRef<number>(0);

  useEffect(() => {
    if (!unitId) return;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const data = await startLearning({ unit_id: parseInt(unitId), learning_mode: 'handwriting' });
        if (!data.words.length) {
          setError(data.message || EMPTY_UNIT);
        } else {
          setLearningData(data);
        }
      } catch (e: unknown) {
        setError(getErrorMessage(e, '加载失败'));
      } finally {
        setLoading(false);
      }
    })();
  }, [unitId, reloadKey]);

  // 预览图 URL 生命周期
  useEffect(() => {
    return () => {
      if (photoUrl) URL.revokeObjectURL(photoUrl);
    };
  }, [photoUrl]);

  // 必须分组:生产单元词数中位数 51-100、最大 147,一次听写整单元没有孩子做得完,
  // 而且后端单次批改上限 100 题(>100 词的单元会直接 422)。分组规则与分类学习同源。
  const groups = useMemo(() => {
    const all = learningData?.words ?? [];
    if (!all.length) return [];
    const size = getGroupSize(learningData?.unit_info.grade_level, learningData?.unit_info.group_size);
    return splitIntoGroups(all, size);
  }, [learningData]);

  const words = groups[groupIndex] ?? [];
  const current = words[index];
  // 本组第一题在整单元里的序号(打印纸与报词页共用同一套题号)
  const groupStartNo = useMemo(
    () => groups.slice(0, groupIndex).reduce((n, g) => n + g.length, 0),
    [groups, groupIndex],
  );

  const playCurrent = (rate = 1.0) => {
    if (current) playAudio(current.word, rate, current.id);
  };

  // 进入新题:自动报一遍 + 起计时
  useEffect(() => {
    if (phase !== 'dictate' || !current) return;
    wordStartRef.current = Date.now();
    playAudio(current.word, 1.0, current.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, index]);

  // 换题 / 换阶段那一刻起 350ms 内的点击不算(「下一题」和别的主按钮在同一个位置)
  useEffect(() => { markShown(); }, [phase, index, groupIndex, markShown]);

  const settleCurrentTime = () => {
    if (!current) return;
    const ms = Math.min(Date.now() - wordStartRef.current, PER_WORD_MS_CAP);
    timesRef.current[current.id] = ms;
  };

  const handleNextWord = () => {
    // 刚换题 350ms 内的点击 / 回车不算: 孩子连点两下会跳过一题,而那一题的词屏幕上看不到,跳过就听不到了
    if (isAccidentalTap()) return;
    settleCurrentTime();
    if (index < words.length - 1) {
      setIndex(index + 1);
    } else {
      setPhase('photo');
    }
  };

  /** 上一题: 刚才那题没听清、写漏了,回去再听一遍 */
  const handlePrevWord = () => {
    if (index === 0 || isAccidentalTap()) return;
    settleCurrentTime();
    setIndex(index - 1);
  };

  /** 开始前换一组(第 2 组没写完、想先写第 3 组也行) */
  const chooseGroup = (g: number) => {
    if (g === groupIndex) return;
    setGroupIndex(g);
    setIndex(0);
    setGradeResp(null);
    clearPhoto();
  };

  const handlePickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // 允许重选同一张
    if (!file) return;
    try {
      const blob = await compressImage(file);
      if (photoUrl) URL.revokeObjectURL(photoUrl);
      setPhotoBlob(blob);
      setPhotoUrl(URL.createObjectURL(blob));
    } catch {
      toast.error('照片处理失败,请重新拍一张');
    }
  };

  const handleGrade = async () => {
    if (!photoBlob) return;
    setPhase('grading');
    try {
      const resp = await gradeHandwriting(words.map((w) => w.id), photoBlob);
      setGradeResp(resp);
      setShowAllRight(false);
      setPhase('result');
    } catch (e: unknown) {
      toast.error(getErrorMessage(e, 'AI 批改失败,请重试'));
      setPhase('photo');
    }
  };

  // 确认成绩后才落库(重拍重批不会产生重复记录)
  const handleSave = async () => {
    if (!gradeResp || !unitId || saving) return;
    setSaving(true);
    setSavedOffline(false);
    try {
      const records = gradeResp.results.map((r) => ({
        word_id: r.word_id,
        is_correct: r.is_correct,
        time_spent: timesRef.current[r.word_id] ?? 5000,
        learning_mode: 'handwriting',
        user_answer: r.is_correct ? undefined : (r.written.slice(0, 80) || undefined),
      }));
      // 只累计本组耗时:timesRef 跨组累积,直接求和会把前几组的时间重复计入日历
      const sessionSeconds = Math.round(
        words.reduce((sum, w) => sum + (timesRef.current[w.id] ?? 0), 0) / 1000
      );
      await createLearningRecords({
        unit_id: parseInt(unitId),
        learning_mode: 'handwriting',
        records,
        session_seconds: sessionSeconds,
      });
      // 游标必须是整单元的全局下标(不是组内下标),否则断点续学永远回到第一组。
      // is_completed 只在最后一组交卷时才置 true。
      const isLastGroup = groupIndex >= groups.length - 1;
      updateProgress({
        unit_id: parseInt(unitId),
        learning_mode: 'handwriting',
        current_word_index: groupStartNo + words.length - 1,
        is_completed: isLastGroup,
      }).catch(() => {});
      setPhase('saved');
    } catch (e: unknown) {
      // 和 submitReliably 的 isRetryable 同口径: 没有状态码(断网)/ 401 / 408 / 429 / 5xx 已留在本机队列里,联网后自动补交;
      // 别的 4xx 是服务器不收(队列已经扔掉了),成绩没记下,不能说「记下了」—— 留在批改结果页,写明原因,可以再点保存
      const st = (e as { response?: { status?: number } })?.response?.status;
      const queued = st === undefined || st === 401 || st === 408 || st === 429 || st >= 500;
      if (queued) {
        toast.warning('网络不太稳,成绩先存在这台设备上了,联网后自动上传');
        setSavedOffline(true);
        setPhase('saved');
      } else {
        toast.error(`成绩没保存上: ${getErrorMessage(e, '服务器没收下这次成绩')}。可以再点一次保存,还不行就告诉老师`);
      }
    } finally {
      setSaving(false);
    }
  };

  const clearPhoto = () => {
    setPhotoBlob(null);
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    setPhotoUrl(null);
  };

  /** 重听本组 */
  const restart = () => {
    setSavedOffline(false);
    setShowAllRight(false);
    setIndex(0);
    setGradeResp(null);
    clearPhoto();
    setPhase('dictate');
  };

  /** 进入下一组(交完卷才可用) */
  const nextGroup = () => {
    setSavedOffline(false);
    setShowAllRight(false);
    setGroupIndex((g) => Math.min(g + 1, groups.length - 1));
    setIndex(0);
    setGradeResp(null);
    clearPhoto();
    setPhase('intro');
  };

  const where = learningData ? `${learningData.unit_info.name} · 手写听写` : '手写听写';

  if (loading) {
    return <PracticeStatus kind="loading" where={where} loadingText="正在准备这一单元的词…" />;
  }

  if (error || !learningData) {
    // 单元里本来就没词是「空」;别的(没取到、今天没签到 —— 后端在 message 里说)走出错那一屏:
    // 写原因 + 再试一次,没签到会换成签到那一屏,签上了自动重取
    if (error === EMPTY_UNIT) {
      return <PracticeStatus kind="empty" where={where} title="这个单元还没有词" message={error} />;
    }
    return <PracticeLoadError where={where} message={error || '加载失败'} onRetry={() => setReloadKey((k) => k + 1)} />;
  }

  const accuracy = gradeResp && gradeResp.total > 0
    ? Math.round((gradeResp.correct_count / gradeResp.total) * 100)
    : 0;
  const wrongResults = gradeResp?.results.filter((r) => !r.is_correct) ?? [];
  const firstNo = groupStartNo + 1;
  const lastNo = groupStartNo + words.length;
  const range = words.length > 1 ? `第 ${firstNo}–${lastNo} 题` : `第 ${firstNo} 题`;
  const allCount = learningData.words.length;

  // 顶上四步: 报词 → 拍照 → 批改 → 保存
  const stepNo = phase === 'intro' || phase === 'dictate' ? 0 : phase === 'photo' ? 1 : phase === 'grading' ? 2 : phase === 'result' ? 3 : 4;
  const stepPct = phase === 'dictate' ? (index + 1) / Math.max(1, words.length) : phase === 'photo' ? (photoUrl ? 0.6 : 0.2) : 0.5;
  const steps = (
    <div className="eh-steps" role="img" aria-label={`一共四步: 报词、拍照、批改、保存,现在是${['报词', '拍照', '批改', '保存', '保存'][stepNo]}`}>
      {['报词', '拍照', '批改', '保存'].map((label, i) => (
        <div key={label} className={`eh-s ${i < stepNo ? 'eh-done' : i === stepNo ? 'eh-now' : ''}`}>
          <i><b style={i === stepNo && phase !== 'intro' ? { width: `${Math.round(stepPct * 100)}%` } : undefined} /></i>
          <span>{label}</span>
        </div>
      ))}
    </div>
  );

  const count = phase === 'intro' ? `${words.length} 词`
    : phase === 'dictate' ? `${index + 1}/${words.length}`
      : gradeResp ? `${gradeResp.correct_count}/${gradeResp.total}` : `${words.length}/${words.length}`;

  const exitText = phase === 'dictate' || phase === 'photo' || phase === 'grading'
    ? `纸上写的还在。这组还没拍照批改,不算成绩,下次从第 ${firstNo} 题重新报。`
    : phase === 'result' ? '批改结果还没保存,现在退出这一组不算成绩。' : undefined;

  const openSheet = () => navigate(`/student/units/${unitId}/handwriting-sheet`);
  // 鼠标点按钮不让它拿走焦点(用 Tab 走过来的照常能拿): 焦点停在按钮上时,回车 / 空格是浏览器替它再按一下 ——
  // 点完「写好了,下一题」按空格想再听一遍,会变成又跳一题(那一题的词屏幕上没有,跳过就听不到了);
  // 点完「全部展开」按回车想确认保存,会变成又收起来
  const noMouseFocus = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) e.preventDefault();
  };

  // 右边(电脑): 这一组的题号格 + 键盘 + 要纸
  const resultOf = new Map((gradeResp?.results ?? []).map((r) => [r.word_id, r.is_correct]));
  const cellOf = (i: number) => {
    const r = resultOf.get(words[i].id);
    if (r === true) return 'eh-ok';
    if (r === false) return 'eh-no';
    if (phase === 'dictate') return i < index ? 'eh-a' : i === index ? 'eh-cur' : '';
    if (phase === 'photo' || phase === 'grading') return 'eh-a';
    return '';
  };
  const side = (
    <>
      <div className={`eh-side-card${words.length > 30 ? ' eh-pr-densemap' : ''}`}>
        <h3>
          {groups.length > 1 ? `第 ${groupIndex + 1} 组 · ${range}` : range}
          <small>{phase === 'intro' ? '还没开始' : phase === 'dictate' ? `报到第 ${groupStartNo + index + 1} 题` : gradeResp ? `写对 ${gradeResp.correct_count} 个` : '报完了'}</small>
        </h3>
        <div className="eh-wordmap" aria-hidden="true">
          {words.map((w, i) => <span key={w.id} className={cellOf(i) || undefined}>{groupStartNo + i + 1}</span>)}
        </div>
        <p className="eh-t-xs eh-muted" style={{ margin: '10px 0 0' }}>格子里是纸上的题号,屏幕上不出现单词</p>
      </div>
      {(phase === 'intro' || phase === 'dictate') && (
        <SideKeysCard rows={[
          <><Kbd>空格</Kbd> 再听一遍</>,
          <><Kbd>↵</Kbd> 写好了,下一题</>,
          <><Kbd>Esc</Kbd> 先退出(会先问一句)</>,
        ]} />
      )}
      {phase === 'intro' && (
        <div className="eh-side-card">
          <h3>要纸?</h3>
          <p className="eh-t-sm" style={{ margin: '0 0 10px' }}>打印默写纸,题号和 App 报的一样。</p>
          <button type="button" className="eh-btn eh-btn-ghost eh-block" onClick={openSheet}>打印默写纸</button>
        </div>
      )}
    </>
  );

  let body: React.ReactNode = null;
  let dock: React.ReactNode = null;

  if (phase === 'intro') {
    body = (
      <article className="eh-qcard eh-hw-card">
        {groups.length > 1 ? (
          <>
            <div className="eh-row eh-between">
              <h2 className="eh-h2">选一组来听写</h2>
              <span className="eh-t-sm eh-muted"><span className="eh-num">{allCount}</span> 词 · <span className="eh-num">{groups.length}</span> 组</span>
            </div>
            <div className="eh-hw-groups" role="group" aria-label="选一组">
              {groups.map((g, gi) => {
                const start = groups.slice(0, gi).reduce((n, x) => n + x.length, 0) + 1;
                const end = start + g.length - 1;
                return (
                  <button
                    key={gi}
                    type="button"
                    className={`eh-hw-grp ${gi === groupIndex ? 'eh-on' : ''}`}
                    aria-pressed={gi === groupIndex}
                    onClick={() => chooseGroup(gi)}
                  >
                    <span className="eh-hw-grp-n">第 {gi + 1} 组</span>
                    <span className="eh-hw-grp-r">{g.length > 1 ? `${start}–${end} 题` : `第 ${start} 题`}</span>
                  </button>
                );
              })}
            </div>
            <div className="eh-divider" />
          </>
        ) : (
          <h2 className="eh-h2">准备好纸和笔</h2>
        )}
        <ol className="eh-hw-howto">
          <li><span className="eh-hw-no">1</span><span>在纸上写好题号 {firstNo}{words.length > 1 ? `–${lastNo}` : ''},每听到一个词写在对应题号后面</span></li>
          <li><span className="eh-hw-no">2</span><span>写完{words.length > 1 ? ` ${words.length} 个` : ''},把整页拍一张照片</span></li>
          <li><span className="eh-hw-no">3</span><span>AI 照着纸上的字批改,你看过、点确认才记成绩</span></li>
        </ol>
        <button type="button" className="eh-btn eh-btn-ghost eh-hw-print" onClick={openSheet}>
          打印默写纸
        </button>
      </article>
    );
    dock = (
      <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" data-key="enter" onClick={() => setPhase('dictate')}>
        {groups.length > 1 ? `开始听写第 ${groupIndex + 1} 组` : '开始听写'} <span className="eh-kbd eh-hide-m" aria-hidden>↵</span>
      </button>
    );
  } else if (phase === 'dictate' && current) {
    const no = groupStartNo + index + 1;
    const last = index >= words.length - 1;
    body = (
      <article className="eh-qcard eh-hw-card eh-hw-dictate">
        {/* 题号用整单元全局序号,与打印纸一致 —— 分组后若显示组内序号,
            第 2 组会又从「第 1 题」开始,和纸上的 21、22… 对不上 */}
        <div className="eh-hw-qno" aria-live="polite">
          第 <b className="eh-num">{no}</b> 题
          <small>本组第 {index + 1} 题 · 共 {words.length} 题</small>
        </div>
        <button type="button" className="eh-speak eh-lg eh-hw-speak" aria-label="再听一遍(空格)" data-key="space" onClick={() => playCurrent(1.0)}>
          <EhIcon name="speaker" />
        </button>
        <p className="eh-hw-say">点喇叭再听一遍,写在纸上第 <b className="eh-num">{no}</b> 题的位置</p>
        <button type="button" className="eh-btn eh-btn-ghost eh-hw-slow" onClick={() => playCurrent(0.75)}>
          <span aria-hidden>🐢</span> 慢速读一遍
        </button>
      </article>
    );
    dock = (
      <>
        <div className="eh-hw-dockrow">
          <button type="button" className="eh-btn eh-btn-ghost eh-hw-prev" onClick={handlePrevWord} disabled={index === 0}>上一题</button>
          <button type="button" className="eh-btn eh-btn-primary eh-lg eh-grow" data-key="enter" onClick={handleNextWord}>
            {last ? '写完了,去拍照' : '写好了,下一题'} <span className="eh-kbd eh-hide-m" aria-hidden>↵</span>
          </button>
        </div>
        <p className="eh-hw-hint eh-hide-m">空格再听一遍</p>
      </>
    );
  } else if (phase === 'photo' || phase === 'grading') {
    const grading = phase === 'grading';
    body = (
      <article className="eh-qcard eh-hw-card" aria-busy={grading}>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handlePickPhoto}
          className="eh-hw-file"
          tabIndex={-1}
          aria-hidden="true"
        />
        <div className="eh-hw-split">
          {photoUrl ? (
            <div className={`eh-hw-shot ${grading ? 'is-grading' : ''}`}>
              <img src={photoUrl} alt="刚拍的答题纸" />
              {grading && <div className="eh-hw-scan" aria-hidden="true" />}
            </div>
          ) : (
            <button type="button" className="eh-hw-pick" onClick={() => fileInputRef.current?.click()}>
              <img src="/eh/art/camera.webp" alt="" />
              <b>点这里拍照 / 选一张照片</b>
              <span>把 {range} 整页拍进去</span>
            </button>
          )}
          <div className="eh-hw-photo-side">
            {grading ? (
              <>
                <h2 className="eh-h2" role="status">小鹰老师正在批改,大约 10 秒</h2>
                <p className="eh-t-sm eh-muted" style={{ margin: 0 }}>先认出纸上写了什么,再一个个对答案</p>
              </>
            ) : (
              <>
                <h2 className="eh-h2">{photoUrl ? '照片清楚吗?' : '拍下你的答题纸'}</h2>
                <div className="eh-hw-tips">
                  <span className="eh-chip eh-sky">整页都拍进去</span>
                  <span className="eh-chip eh-sky">光线亮一点</span>
                  <span className="eh-chip eh-sky">字朝上不歪</span>
                </div>
                <p className="eh-t-sm eh-muted" style={{ margin: 0 }}>看不清的字会被当成没写。照片只用来批改,不会保存。</p>
              </>
            )}
          </div>
        </div>
      </article>
    );
    dock = grading ? (
      <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" disabled>
        <span className="eh-hw-spin" aria-hidden /> 正在批改…
      </button>
    ) : photoUrl ? (
      <div className="eh-hw-dockrow">
        <button type="button" className="eh-btn eh-btn-ghost eh-hw-prev" onClick={() => fileInputRef.current?.click()}>
          <EhIcon name="camera" />重拍
        </button>
        <button type="button" className="eh-btn eh-btn-primary eh-lg eh-grow" data-key="enter" onClick={handleGrade} disabled={!photoBlob}>
          开始批改 <span className="eh-kbd eh-hide-m" aria-hidden>↵</span>
        </button>
      </div>
    ) : (
      <div className="eh-hw-dockrow">
        <button type="button" className="eh-btn eh-btn-ghost eh-hw-prev" onClick={restart}>重听本组</button>
        <button type="button" className="eh-btn eh-btn-primary eh-lg eh-grow" data-key="enter" onClick={() => fileInputRef.current?.click()}>
          <EhIcon name="camera" />拍照 / 选照片
        </button>
      </div>
    );
  } else if (phase === 'result' && gradeResp) {
    // 错的排前面;写对的多时先收起来
    const ordered = gradeResp.results.map((r, i) => ({ r, no: groupStartNo + i + 1 }));
    const wrongRows = ordered.filter((x) => !x.r.is_correct);
    const rightRows = ordered.filter((x) => x.r.is_correct);
    const RIGHT_PREVIEW = 3;
    const rightShown = showAllRight ? rightRows : rightRows.slice(0, RIGHT_PREVIEW);
    body = (
      <article className="eh-qcard eh-hw-card">
        <div className="eh-hw-rsum">
          <div className="eh-hw-big eh-num">{gradeResp.correct_count}<small>/{gradeResp.total}</small></div>
          <div>
            <div className="eh-h3">写对 {gradeResp.correct_count} 个,正确率 {accuracy}%</div>
            <div className="eh-t-sm eh-muted">点「确认保存」后才记成绩</div>
          </div>
        </div>
        <section className="eh-list eh-hw-rlist" aria-label="每题批改">
          {[...wrongRows, ...rightShown].map(({ r, no }) => (
            <div key={r.word_id} className={`eh-hw-rli ${r.is_correct ? 'is-ok' : 'is-no'}`}>
              <span className="eh-hw-qn eh-num">{no}</span>
              <span className="eh-hw-mk" aria-label={r.is_correct ? '对' : '错'}>{r.is_correct ? '✓' : '✗'}</span>
              <div className="eh-grow">
                <div className="eh-word">{r.word}</div>
                {!r.is_correct && <div className="eh-hw-wr">{r.written ? `你写的 ${r.written}` : '没写,或者没认出来'}</div>}
              </div>
            </div>
          ))}
        </section>
        {rightRows.length > RIGHT_PREVIEW && (
          <button type="button" className="eh-btn eh-btn-text eh-hw-more" onClick={() => setShowAllRight((v) => !v)}>
            {showAllRight ? '收起写对的' : `还有 ${rightRows.length - RIGHT_PREVIEW} 个写对的 · 全部展开`}
          </button>
        )}
        <p className="eh-hw-warn">AI 没认对?重拍一张再批改。确认之前都不算成绩。</p>
      </article>
    );
    dock = (
      <div className="eh-hw-dockrow">
        <button type="button" className="eh-btn eh-btn-ghost eh-hw-prev" onClick={() => { setGradeResp(null); setPhase('photo'); }}>
          <EhIcon name="camera" />重拍重批
        </button>
        <button type="button" className="eh-btn eh-btn-green eh-lg eh-grow" data-key="enter" onClick={handleSave} disabled={saving}>
          {saving ? '正在保存…' : '确认保存'} {!saving && <span className="eh-kbd eh-hide-m" aria-hidden>↵</span>}
        </button>
      </div>
    );
  } else if (phase === 'saved' && gradeResp) {
    const tone = accuracy >= 100 ? 'great' : accuracy >= 60 ? 'good' : 'retry';
    body = (
      <>
        <article className={`eh-hw-saved eh-${tone}`}>
          <img src={`/eh/art/result-${tone}.webp`} alt="" />
          <div className="eh-grow">
            <div className="eh-hw-saved-t">成绩记下了</div>
            <div className="eh-hw-saved-s eh-num">{accuracy}<small>分</small></div>
            <div className="eh-hw-saved-m">
              {groups.length > 1 ? `第 ${groupIndex + 1} 组 · ` : ''}写对 {gradeResp.correct_count}/{gradeResp.total} 个 · 纸上手写、拍照批改
            </div>
          </div>
        </article>
        {wrongResults.length > 0 ? (
          <section className="eh-card eh-pad" aria-label="写错的词">
            <p className="eh-t-sm" style={{ margin: 0 }}>写错的 {wrongResults.length} 个放进了错题本,明天的复习会再考:</p>
            <div className="eh-hw-chips">
              {wrongResults.map((r) => (
                <span key={r.word_id} className="eh-chip eh-coral eh-hw-chip">
                  <b className="eh-word">{r.word}</b>{r.written ? <span>你写的 {r.written}</span> : null}
                </span>
              ))}
            </div>
          </section>
        ) : (
          <p className="eh-t-md eh-muted eh-center" style={{ margin: 0 }}>这一组一个都没写错。</p>
        )}
        {savedOffline && <p className="eh-hw-warn" role="status">网络不太稳,成绩先存在这台设备上了,联网后自动上传,不用再写一遍。</p>}
      </>
    );
    dock = (
      <>
        {groupIndex < groups.length - 1 ? (
          <button type="button" className="eh-btn eh-btn-primary eh-block eh-lg" data-key="enter" onClick={nextGroup}>
            继续第 {groupIndex + 2} 组(共 {groups.length} 组) <span className="eh-kbd eh-hide-m" aria-hidden>↵</span>
          </button>
        ) : (
          <button type="button" className="eh-btn eh-btn-green eh-block eh-lg" data-key="enter" onClick={() => goBack()}>
            写完了,返回 <span className="eh-kbd eh-hide-m" aria-hidden>↵</span>
          </button>
        )}
        <div className="eh-grid-2">
          <button type="button" className="eh-btn eh-btn-ghost" onClick={restart}>重听本组</button>
          {groupIndex < groups.length - 1
            ? <button type="button" className="eh-btn eh-btn-ghost" onClick={() => goBack()}>先到这</button>
            : <button type="button" className="eh-btn eh-btn-ghost" onClick={openSheet}>打印默写纸</button>}
        </div>
      </>
    );
  }

  return (
    <PracticeStage
      className="eh-hw"
      where={where}
      sub={groups.length > 1 ? `第 ${groupIndex + 1} 组 · ${range}` : range}
      count={count}
      steps={steps}
      exitText={exitText}
      onExit={() => goBack()}
      dock={dock ? <div className="eh-hw-dock" onMouseDown={noMouseFocus}>{dock}</div> : null}
      side={side}
    >
      <div className="eh-hw-body" onMouseDown={noMouseFocus}>{body}</div>
    </PracticeStage>
  );
}
