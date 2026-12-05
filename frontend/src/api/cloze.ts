import axios from 'axios';
import { API_BASE_URL } from '../config/env';
import './_axiosBootstrap';
import { withHomeworkAssignment } from '../utils/homeworkGroup';

// 选词填空 (word-bank cloze)：一个共享词库 + 多个句子，每空一词、每词一次
export interface ClozeBankWord {
  word_id: number;
  word: string;
}

export interface ClozeItem {
  word_id: number;
  answer: string;        // 该空正确答案 = 句子里原来的那个词形(helps / went),词库里显示的也是它
  base?: string;         // 单词本里的原形(help / go);和 answer 一样 = 没变形
  sentence: string;      // 含 ______ 的英文句
  translation: string;   // 中文翻译
  phonetic?: string | null;
  meaning?: string | null;
}

export interface UnitClozeResponse {
  unit_id: number;
  unit_name: string;
  bank: ClozeBankWord[];
  items: ClozeItem[];
}

export const generateUnitCloze = async (
  unitId: number,
  blankCount = 6,
  groupIndex: number | null = null,
): Promise<UnitClozeResponse> => {
  const res = await axios.post(`${API_BASE_URL}/ai/generate-unit-cloze`, {
    unit_id: unitId,
    blank_count: blankCount,
    ...(groupIndex ? { group_index: groupIndex } : {}),
    ...withHomeworkAssignment(),
  });
  return res.data;
};
