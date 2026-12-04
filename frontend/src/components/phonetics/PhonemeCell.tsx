/**
 * 读对了的那一刻 —— 音标格变绿的庆祝特效
 *
 * 这一格变绿是孩子在这个页面唯一的奖励,值得做扎实:
 *   ① 卡片弹一下(scale 1 → 1.12 → 1)—— 有回弹才有"成了"的手感
 *   ② 描边从下往上扫过一圈绿光
 *   ③ 六个小星星从中心散开(不用 canvas,六个 div 足够,省性能)
 *   ④ 音标淡出、单词淡入 —— 揭示"原来是这个词"
 *
 * 全部尊重 prefers-reduced-motion:关掉动画后仍然能看到绿色和单词,
 * 只是不动 —— 前庭敏感的孩子不该被迫看弹跳。
 */
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { PpIpa } from './ppParts';
import { ipaLength } from './ppUtils';

interface Props {
  phonetic: string;
  word: string;
  meaning?: string | null;
  /**
   * todo 没读 / green 读对了 / yellow 过了但接近(词尾多带一个音、自己点的)/
   * near 没过但差一点(黄)/ red 没过、差得多(红)。green / yellow 揭示单词
   */
  status: 'todo' | 'green' | 'yellow' | 'near' | 'red';
  active: boolean;
  /** 刚刚变绿(用来只对新变绿的那一格放特效,不是每次重渲染都放) */
  justDone: boolean;
  onClick: () => void;
}

/** 读屏软件念出的颜色含义(颜色本身读屏读不出来) */
const STATUS_SAY: Record<Props['status'], string> = {
  todo: '', green: ',读对了', yellow: ',接近', near: ',差一点', red: ',差得多',
};

/** 星星散开的方向,六个角度均分 */
const SPARKS = [0, 60, 120, 180, 240, 300];

/**
 * 2026-12 换成学生端新设计(折纸课桌)的样子: 样式在 styles/pages/phonetic-practice.css(eh-pp-cell)。
 * 底色(绿 / 黄 / 红 / 白)和选中框各是各的类,不会再像 10-30 以前那样选中框被底色的框盖掉;
 * 选中的格子右上角仍有一个小橙点,不靠颜色深浅也能看出点中了哪一格。
 */
const TONE: Record<Props['status'], string> = {
  todo: '', green: 'is-g', yellow: 'is-y', near: 'is-y', red: 'is-r',
};

export default function PhonemeCell({
  phonetic, word, meaning, status, active, justDone, onClick,
}: Props) {
  const reduce = useReducedMotion();
  // 过了(绿 / 黄)才揭示单词
  const done = status === 'green' || status === 'yellow';
  const wordTone = status === 'green' ? 'is-g' : 'is-y';

  return (
    <motion.div
      onClick={onClick}
      // 不用 <button>: 里面是 <p>,按钮里不能放段落。键盘也要能选(Tab 到这一格,回车 / 空格)
      role="button"
      tabIndex={0}
      aria-pressed={active}
      aria-label={`${phonetic}${done ? ` ${word}` : ''}${STATUS_SAY[status]}`}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); onClick(); }
      }}
      // 变绿时弹一下。reduce 模式下不缩放,只保留颜色变化
      animate={justDone && !reduce
        ? { scale: [1, 1.12, 1] }
        : { scale: 1 }}
      transition={{ duration: 0.42, times: [0, 0.45, 1], ease: [0.34, 1.56, 0.64, 1] }}
      className={`eh-pp-cell ${TONE[status]} ${active ? 'is-now' : ''} ${ipaLength(phonetic) > 6 ? 'is-long' : ''}`}
    >
      {/* 选中的格子右上角一个小橙点: 不靠颜色深浅也能一眼看出点中了哪一格 */}
      {active && (
        <span className="eh-pp-cell-dot" aria-hidden="true" />
      )}
      {/* 绿光从下往上扫 */}
      {justDone && !reduce && (
        <motion.div
          initial={{ y: '100%', opacity: 0.9 }}
          animate={{ y: '-100%', opacity: 0 }}
          transition={{ duration: 0.7, ease: 'easeOut' }}
          className="eh-pp-cell-sweep"
        />
      )}

      {/* 星星散开。六个 div 就够,不必上 canvas */}
      {justDone && !reduce && SPARKS.map(deg => (
        <motion.span
          key={deg}
          initial={{ x: 0, y: 0, opacity: 1, scale: 0.4 }}
          animate={{
            x: Math.cos((deg * Math.PI) / 180) * 34,
            y: Math.sin((deg * Math.PI) / 180) * 34,
            opacity: 0,
            scale: 1.1,
          }}
          transition={{ duration: 0.62, ease: 'easeOut' }}
          className="eh-pp-cell-spark"
        />
      ))}

      <PpIpa text={phonetic} className="eh-pp-cell-ipa" />

      {/* 读对之后音标下方揭示单词:这是"揭示"动作,值得有过渡。
          读音标页不传 meaning(不显示中文),没读对时这一行留空占位、格子不跳 */}
      <div className="eh-pp-cell-w">
        <AnimatePresence mode="wait" initial={false}>
          {done ? (
            <motion.p
              key="word"
              initial={reduce ? {} : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? {} : { opacity: 0, y: -6 }}
              transition={{ duration: 0.28 }}
              className={`eh-word ${wordTone}`}
            >
              {word}
            </motion.p>
          ) : (
            <motion.p
              key="meaning"
              initial={false}
              animate={{ opacity: 1 }}
              exit={reduce ? {} : { opacity: 0 }}
              className="eh-pp-cell-m"
            >
              {meaning}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
