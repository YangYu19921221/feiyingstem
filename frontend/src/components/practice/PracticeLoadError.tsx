import type { ReactNode } from 'react';
import PracticeStatus from './PracticeStatus';
import { looksLikeNeedCheckin } from './stageKeys';
import { NET_DOWN_MSG, NOT_FOUND_MSG, NO_PERMISSION_MSG } from '../../utils/errorMessage';

interface PracticeLoadErrorProps {
  title?: string;
  message: string;
  onRetry: () => void;
  /** 顶栏写在哪(单元名 · 哪种练法);不传只写「练习」 */
  where?: ReactNode;
}

/** axios 没拿到后端的中文原因时只有一句英文(Request failed with status code 500 / Network Error),换成孩子看得懂的话 */
function plainReason(message: string): string {
  const m = /^Request failed with status code (\d{3})/.exec(message);
  if (m) {
    const code = Number(m[1]);
    if (code >= 500) return `服务器刚才出了点问题(${code}),过一会儿再试一次。`;
    if (code === 401) return '登录过期了,重新登录一下。';
    if (code === 403) return '这个单元现在还打不开,问问老师。';
    if (code === 404) return '没找到这个单元,可能已经被老师换掉了。';
    return `没取到题目(${code}),再试一次。`;
  }
  // getErrorMessage 已把 axios 的英文换成了通用中文,这里换成练习页上更具体的说法
  if (message === NO_PERMISSION_MSG) return '这个单元现在还打不开,问问老师。';
  if (message === NOT_FOUND_MSG) return '没找到这个单元,可能已经被老师换掉了。';
  if (message === NET_DOWN_MSG || /^Network Error$/i.test(message)) return '网络好像断了,连上网再试一次。';
  if (/timeout/i.test(message) || message.startsWith('网络太慢')) return '网络太慢,没等到题目,再试一次。';
  return message;
}

/**
 * 题目没取到。照样是学习舞台的样子(顶栏 ✕),写原因 + 再试一次;
 * 后端说的是「今天还没签到」就换成签到那一屏,签上了自动重取。
 */
export default function PracticeLoadError({
  title = '题目暂时没准备好',
  message,
  onRetry,
  where = '练习',
}: PracticeLoadErrorProps) {
  if (looksLikeNeedCheckin(message)) {
    return <PracticeStatus kind="checkin" where={where} onRetry={onRetry} />;
  }
  return <PracticeStatus kind="error" where={where} title={title} message={plainReason(message)} onRetry={onRetry} />;
}
