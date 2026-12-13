"""绘本(2026-12-10,规则真源 services/picture_book.py)

老师建一本绘本: 一页一张图 + 一句或几句英文(可带中文)。图由出图模型按这一页的文字画,
第 2 页起拿第 1 页当参考图,保持同一本里角色和画风一致。
"""
from sqlalchemy import JSON, Column, DateTime, Index, Integer, String, Text
from sqlalchemy.sql import func

from app.core.database import Base


class PictureBook(Base):
    __tablename__ = "picture_books"

    id = Column(Integer, primary_key=True, autoincrement=True)
    org_id = Column(Integer, index=True)            # 建它的老师所在机构;平台管理员建的是 NULL = 所有机构都能看
    title = Column(String(100), nullable=False)
    characters = Column(Text)                       # 角色和画风(可空): 「Polly 是一只彩色的鹦鹉」,每页画图都带上
    status = Column(String(20), nullable=False, default="draft")   # draft 草稿 / published 学生看得到
    created_by = Column(Integer, nullable=False)
    created_by_name = Column(String(100))
    created_at = Column(DateTime, server_default=func.now())
    updated_at = Column(DateTime, server_default=func.now(), onupdate=func.now())
    deleted_at = Column(DateTime)                   # 删了: 学生、老师都看不到,行留着


class PictureBookPage(Base):
    __tablename__ = "picture_book_pages"

    id = Column(Integer, primary_key=True, autoincrement=True)
    book_id = Column(Integer, nullable=False)
    order_index = Column(Integer, nullable=False, default=0)
    lines = Column(JSON, nullable=False)            # [{"en": "Polly likes the carrot.", "zh": "波莉喜欢胡萝卜。"}]
    # 这一页的图: pending 等着画 / drawing 正在画 / ok 画好了 / failed 画了几轮都没成 / none 不画(敏感内容 / 管理员说不配图)
    art_status = Column(String(20), nullable=False, default="pending")
    art_reason = Column(String(300))
    art_attempts = Column(Integer, nullable=False, default=0)
    art_calls = Column(Integer, nullable=False, default=0)
    art_url = Column(String(255))
    art_key = Column(String(40))                    # 画这张图时的文字 + 角色(散列),对不上 = 文字改过了
    requested_at = Column(DateTime)                 # 有人在等(老师刚保存 / 学生打开了)
    claimed_at = Column(DateTime)
    done_at = Column(DateTime)

    __table_args__ = (
        Index("ix_picture_book_pages_book", "book_id", "order_index"),
        Index("ix_picture_book_pages_art", "art_status"),
    )
