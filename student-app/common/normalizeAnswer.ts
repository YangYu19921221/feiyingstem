// ⚠️ 这个文件是网页版 frontend/src/utils/normalizeAnswer.ts 的副本(答案比对前怎么规范化的规则真源在网页版)。
// 改规则先改网页版,再跑 student-app/scripts/check-shared.mjs --fix 同步。
// ---- 以下与网页版一致 ----
/**
 * 比对单词/短语答案前的规范化：
 * - NFC 统一 Unicode 组合形式
 * - 移除零宽字符（U+200B-U+200D / U+FEFF）
 * - 不间断空格（U+00A0）/ 全角空格（U+3000）→ 普通空格
 * - 去前后空白 + 折叠中间多空白
 *
 * 用途：词库导入或复制粘贴常带入隐形字符，渲染相同但严格 === 会判错。
 * 短语内部空格、大小写、标点符号仍严格校验（如 "How about ...?" 必须原样输入）。
 * 词库里的弯引号、长短横线、连写 ﬁ 键盘上打不出来,两边都按普通字符比(foldTypography)。
 */
export function foldTypography(s: string): string {
  return s
    .replace(/[\u2018\u2019\u02BC\u2032]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\uFB01/g, 'fi')
    .replace(/\uFB02/g, 'fl');
}

export function normalizeAnswer(s: string): string {
  return foldTypography(s)
    .normalize('NFC')
    .replace(/[​-‍﻿]/g, '')
    .replace(/[ 　]/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}
