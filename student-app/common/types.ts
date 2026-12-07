/**
 * 后端返回的数据。字段以网页版 frontend/src/api/*.ts 里同名的类型为准,这里只是给 App 用的别名,
 * 接口字段变了先改网页版那份、再看这里用到的地方。
 */
export type StudentHomeworkResponse = any   // api/homework.ts
export type StudentContentHomework = any    // api/contentHomework.ts
export type StudentToday = any              // api/autopilot.ts
export type DailyReview = any               // api/dailyReview.ts
export type QuizStatus = any                // api/paperBank.ts
