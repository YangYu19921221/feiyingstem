/**
 * 练习页的加载 / 出错 / 空 / 没签到(原型 learn/states.html + DESIGN.md「状态」):
 * 外面照样是学习舞台(顶栏 ✕ + 在哪),版面不跳;出错写原因 + 重试,**不准出错时显示成「还没有内容」**;
 * 没签到给「签到并开始」(签到仍是孩子点的那一下),签上了接着加载。
 */
import { useState, type ReactNode } from 'react';
import PracticeStage from './PracticeStage';
import EhState from '../eh/EhState';
import { errorArtFor } from '../../utils/ehArt';
import { checkInToday } from '../../utils/checkin';
import { getErrorMessage } from '../../utils/errorMessage';
import { toast } from '../Toast';
import useGoBack from '../../hooks/useGoBack';

export type PracticeStatusKind = 'loading' | 'error' | 'empty' | 'checkin';

interface PracticeStatusProps {
  kind: PracticeStatusKind;
  where: ReactNode;
  title?: ReactNode;
  message?: ReactNode;
  loadingText?: string;
  /** 出错时「再试一次」、签到成功后接着加载 */
  onRetry?: () => void;
  /** 不传 = 返回上一页 */
  onBack?: () => void;
  backText?: string;
}

export default function PracticeStatus({
  kind, where, title, message, loadingText = '正在准备题目…', onRetry, onBack, backText = '返回单元',
}: PracticeStatusProps) {
  const [signing, setSigning] = useState(false);
  const goBack = useGoBack('/student/dashboard');
  const leave = onBack ?? goBack;

  const checkin = async () => {
    if (signing) return;
    setSigning(true);
    try {
      await checkInToday();
      toast.success('签到成功,开始吧');
      onRetry?.();
    } catch (e) {
      toast.error(getErrorMessage(e, '签到没成功,再点一次试试'));
    } finally {
      setSigning(false);
    }
  };

  if (kind === 'loading') {
    return (
      <PracticeStage
        where={where}
        onExit={leave}
        dock={<div className="eh-skel" style={{ height: 58, width: '100%' }} aria-hidden="true" />}
      >
        <div className="eh-qcard eh-pr-card eh-pr-skelcard" role="status" aria-busy="true" aria-label={loadingText}>
          <div className="eh-skel" style={{ width: 150, height: 28, borderRadius: 999 }} />
          <div className="eh-skel" style={{ width: 76, height: 76, borderRadius: '50%' }} />
          <div className="eh-skel" style={{ width: '62%', height: 30 }} />
          <div className="eh-row eh-gap-6" style={{ width: '100%', justifyContent: 'center' }}>
            {Array.from({ length: 5 }, (_, i) => <div key={i} className="eh-skel" style={{ width: 40, height: 50, borderRadius: 12 }} />)}
          </div>
          <p className="eh-t-sm eh-muted" style={{ margin: 0 }}>{loadingText}</p>
        </div>
      </PracticeStage>
    );
  }

  const back = (
    <button type="button" className="eh-btn eh-btn-ghost" onClick={leave}>
      {backText}
    </button>
  );

  let body: ReactNode;
  if (kind === 'checkin') {
    body = (
      <EhState
        kind="locked"
        art="/eh/art/checkin.webp"
        title={title || '今天还没签到'}
        desc={message || '签到以后才能开始学习。点一下就签上,马上接着做。'}
        action={(
          <>
            <button type="button" className="eh-btn eh-btn-primary" data-key="enter" onClick={checkin} disabled={signing}>
              {signing ? '正在签到…' : '签到并开始'} {!signing && <span className="eh-kbd">↵</span>}
            </button>
            {back}
          </>
        )}
      />
    );
  } else if (kind === 'empty') {
    body = (
      <EhState
        kind="empty"
        title={title}
        desc={message}
        action={<button type="button" className="eh-btn eh-btn-primary" data-key="enter" onClick={leave}>{backText}</button>}
      />
    );
  } else {
    body = (
      <EhState
        kind="error"
        art={errorArtFor(typeof message === 'string' ? message : '')}
        title={title || '题目暂时没准备好'}
        desc={<>{message || '网络好像不太顺。'} 你的学习记录不会丢。</>}
        action={(
          <>
            {onRetry && (
              <button type="button" className="eh-btn eh-btn-primary" data-key="enter" onClick={onRetry}>
                再试一次 <span className="eh-kbd">↵</span>
              </button>
            )}
            {back}
          </>
        )}
      />
    );
  }

  return (
    <PracticeStage where={where} onExit={leave}>
      <div className="eh-qcard eh-pr-statecard eh-fade">{body}</div>
    </PracticeStage>
  );
}
