/** 绘本(2026-12-10)。规则真源 backend/app/services/picture_book.py */
import client from './client';

export interface PictureBookLine { en: string; zh: string }

export interface PictureBookPage {
  id: number;
  lines: PictureBookLine[];
  /** ok 有图 / drawing 正在画 / failed 没画出来 / none 这一页不配图(只有字)/ off 绘本插图关着 */
  art_state: 'ok' | 'drawing' | 'failed' | 'none' | 'off';
  image_url: string | null;
  art_reason?: string | null;
}

export interface PictureBook {
  id: number;
  title: string;
  characters: string | null;
  status: 'draft' | 'published';
  created_by_name?: string | null;
  updated_at: string | null;
  pages: PictureBookPage[];
  drawing: number;
  /** 老师编辑框里的字(只有老师那边给) */
  text?: string;
  can_edit?: boolean;
  saved?: { kept: number; redraw: number };
}

export interface PictureBookSummary {
  id: number;
  title: string;
  status: 'draft' | 'published';
  org_id: number | null;
  created_by_name: string | null;
  updated_at: string | null;
  pages: number;
  drawn: number;
  drawing: number;
  cover: string | null;
  can_edit?: boolean;
}

export interface PictureBookArt {
  id: number;
  book_id: number;
  book_title: string | null;
  text: string;
  status: 'pending' | 'drawing' | 'ok' | 'failed' | 'none';
  reason: string | null;
  url: string | null;
  calls: number;
  done_at: string | null;
}

export interface PictureBookAdmin {
  enabled: boolean;
  daily_limit: number;
  model: string;
  calls_today: number;
  stopped: string | null;
  books: number;
  counts: Record<'pending' | 'drawing' | 'ok' | 'failed' | 'none', number>;
  recent: PictureBookArt[];
  failed: PictureBookArt[];
}

export interface BookInput { title: string; characters: string; text: string }

export const pictureBookApi = {
  studentList: (): Promise<{ items: PictureBookSummary[] }> => client.get('/student/picture-books'),
  student: (id: number): Promise<PictureBook> => client.get(`/student/picture-books/${id}`),

  teacherList: (): Promise<{ items: PictureBookSummary[]; limits: { pages: number; lines: number } }> =>
    client.get('/teacher/picture-books'),
  teacher: (id: number): Promise<PictureBook> => client.get(`/teacher/picture-books/${id}`),
  create: (b: BookInput): Promise<PictureBook> => client.post('/teacher/picture-books', b),
  update: (id: number, b: BookInput): Promise<PictureBook> => client.put(`/teacher/picture-books/${id}`, b),
  publish: (id: number, published: boolean): Promise<PictureBook> =>
    client.post(`/teacher/picture-books/${id}/publish`, { published }),
  remove: (id: number): Promise<{ ok: boolean }> => client.delete(`/teacher/picture-books/${id}`),
  redoPage: (id: number, pageId: number): Promise<PictureBook> =>
    client.post(`/teacher/picture-books/${id}/pages/${pageId}/redo`),

  admin: (): Promise<PictureBookAdmin> => client.get('/admin/picture-book'),
  saveAdmin: (enabled: boolean, daily_limit: number, model?: string): Promise<PictureBookAdmin> =>
    client.put('/admin/picture-book', { enabled, daily_limit, model }),
  redo: (pageId: number): Promise<PictureBookAdmin> => client.post(`/admin/picture-book/pages/${pageId}/redo`),
  drop: (pageId: number): Promise<PictureBookAdmin> => client.post(`/admin/picture-book/pages/${pageId}/drop`),
};
