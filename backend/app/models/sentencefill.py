"""句子填空「提示之后」的结果(2026-11-29)

填句每个词第一轮的**第一次作答**照旧记在 learning_records(mode='sentencefill'),那是正确率、错题本、
记忆曲线的口径,不动。缺的是第一次写错之后发生了什么: 给了提示(首字母 + 字母个数 / 「要变个样子」)
他**自己改对了**,还是**还是不会、看了答案** —— 前者是「差一点」,后者是「真不会」,老师要分开看。

只记第一轮里第一次写错、而且进了「再写一次」那一步的词(第一次就点「看答案」的,learning_records 里
user_answer 为空,已经知道是放弃了,不用再记)。一次练习一个词最多一行(client_batch_id 防重交)。
不进掌握度、不进正确率,只给老师的「填句学情」看。口径见 services/sentencefill_report.py
"""
from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Index, Integer, String

from app.core.database import Base


class SentenceFillRetry(Base):
    __tablename__ = "sentencefill_retries"

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    word_id = Column(Integer, nullable=False)
    unit_id = Column(Integer, nullable=True)
    fixed = Column(Boolean, nullable=False)                 # 看了提示自己改对了 / 还是看了答案
    second_answer = Column(String(100), nullable=True)      # 第二次写的(改错了才有)
    # Python 显式给 utcnow(带微秒),不用 server_default: 见 CLAUDE.md「SQLite 日期时间禁止混用微秒格式」
    created_at = Column(DateTime, nullable=False)

    __table_args__ = (Index("idx_sentencefill_retries_user", "user_id", "created_at"),)
