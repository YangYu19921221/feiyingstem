/** 句子背诵共用常量(单独成文件: 组件文件只导出组件,热更新才正常) */
export const STEP_NAMES = ['听读', '连词成句', '开口背', '默写', '过关检测'];
/** 过关线,与后端 student/sentence_learning.PASS_SCORE、分类学习 VictoryScreen 同值 */
export const PASS_SCORE = 80;
/** 每组五步(选书 / 选单元页的介绍;名字和舞台步骤条一致,只是「过关检测」简写成「过关」) */
export const SENTENCE_FLOW = ['听读', '连词成句', '开口背', '默写', '过关'];
