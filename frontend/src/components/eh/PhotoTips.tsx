/**
 * 拍作业 / 拍默写纸 / 拍学校卷子之前的四条小提示,每条一张小鹰的图(public/eh/art/tip-*.webp)。
 * 图里没字,字写在下面;四格手机两列、电脑一排。
 */
const TIPS = [
  { art: 'tip-flat', t: '放平', d: '纸放在桌上拍' },
  { art: 'tip-light', t: '亮一点', d: '开灯,别挡住光' },
  { art: 'tip-full', t: '整页进来', d: '四个角都在画面里' },
  { art: 'tip-straight', t: '摆正', d: '手机和纸对齐' },
] as const;

export default function PhotoTips({ className = '' }: { className?: string }) {
  return (
    <ul className={`eh-phototips ${className}`} aria-label="怎么拍更清楚">
      {TIPS.map((x) => (
        <li key={x.art}>
          <img src={`/eh/art/${x.art}.webp`} alt="" />
          <b>{x.t}</b>
          <span>{x.d}</span>
        </li>
      ))}
    </ul>
  );
}
