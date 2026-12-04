/**
 * 把后端错误响应安全转成可显示的字符串。
 *
 * 关键背景：FastAPI 验证失败（422）时返回的 detail 是数组：
 *   [{ type, loc, msg, input, ctx }, ...]
 * 直接 setError(detail) 后渲染 {error} 会触发 React #31（对象不能作为 children）。
 *
 * 业务异常（HTTPException）的 detail 是字符串，正常显示即可。
 */
export function getErrorMessage(error: unknown, fallback = '操作失败'): string {
  const detail = (error as any)?.response?.data?.detail;

  if (typeof detail === 'string' && detail.trim()) return detail;

  if (Array.isArray(detail)) {
    // FastAPI 422 校验错误数组
    const msgs = detail
      .map((d: any) => {
        if (typeof d === 'string') return d;
        if (d && typeof d === 'object' && typeof d.msg === 'string') {
          // 取出字段路径方便定位（loc 通常是 ['body', 'phone'] 这样的数组）
          const field = Array.isArray(d.loc) ? d.loc.slice(-1)[0] : '';
          return field ? `${field}: ${d.msg}` : d.msg;
        }
        return '';
      })
      .filter(Boolean);
    if (msgs.length) return msgs.join('；');
  }

  if (typeof detail === 'object' && detail !== null) {
    const d = detail as any;
    if (typeof d.message === 'string') return d.message;
    if (typeof d.msg === 'string') return d.msg;
  }

  if (typeof (error as any)?.message === 'string') return plainAxiosMessage((error as any).message);

  return fallback;
}

/** 没拿到后端原因时 axios 只给一句英文,换成看得懂的中文(用户要求出错写明原因,不把英文报错给孩子) */
export const NET_DOWN_MSG = '网络连不上,检查一下网络';
export const NOT_FOUND_MSG = '没找到要的内容';
export const NO_PERMISSION_MSG = '没有权限打开';

export function plainAxiosMessage(message: string): string {
  const m = /^Request failed with status code (\d{3})$/.exec(message);
  if (m) {
    const code = Number(m[1]);
    if (code >= 500) return `服务器出了点问题(${code}),过一会儿再试`;
    if (code === 401) return '登录过期了,重新登录一下';
    if (code === 403) return NO_PERMISSION_MSG;
    if (code === 404) return NOT_FOUND_MSG;
    if (code === 429) return '点得太快了,稍等一下再试';
    return `请求没成功(${code})`;
  }
  if (/^Network Error$/i.test(message)) return NET_DOWN_MSG;
  if (/^timeout of \d+ms exceeded$/i.test(message)) return '网络太慢,没等到回应';
  return message;
}

/**
 * 一次解析后端错误对象，返回展示用的 message + 业务 code（如有）。
 * 比单独 `getErrorMessage(err) + getErrorCode(err)` 少一次 detail 读取。
 */
export function parseError(error: unknown, fallback = '操作失败'): { message: string; code: string | null } {
  return { message: getErrorMessage(error, fallback), code: getErrorCode(error) };
}

/**
 * 抓后端 detail.code（业务错误码），用来给 UI 决定显示什么"建议链接"
 * 比如登录页 user_not_found → "去注册"，wrong_password → "忘记密码"
 */
export function getErrorCode(error: unknown): string | null {
  const detail = (error as any)?.response?.data?.detail;
  if (detail && typeof detail === 'object' && typeof (detail as any).code === 'string') {
    return (detail as any).code;
  }
  return null;
}
