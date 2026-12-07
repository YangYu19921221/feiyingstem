"""孩子录音的格式: 认出是什么文件、存成什么扩展名。

网页录的是 webm(安卓 / 电脑)或 mp4(iOS Safari);App(uni-app x,student-app)录的是 wav。
App 用 uni.uploadFile 传,带的 Content-Type 各端不一样: 有的写 audio/wav、有的写 audio/x-wav,
有的端干脆是 application/octet-stream 或不写。所以先看类型,对不上再看文件头 ——
wav 文件开头是 「RIFF....WAVE」,一眼认得出来。

用到它的: 开口背(/student/sentences/speech)、例句跟读(/student/read-aloud)、读音标判定(/phonetic-practice/readings/judge)。
认不出来的照旧拒收,别把随便什么文件都存下来。
"""
from typing import Optional

# 主类型(去掉 ;codecs=… 之后)→ 扩展名
EXT_BY_MIME = {
    "audio/webm": ".webm",
    "audio/mp4": ".m4a",
    "audio/ogg": ".ogg",
    "audio/mpeg": ".mp3",
    "audio/wav": ".wav",
    "audio/x-wav": ".wav",
    "audio/wave": ".wav",
    "audio/vnd.wave": ".wav",
}

# 扩展名 → 回放时给浏览器的类型
MIME_BY_EXT = {".webm": "audio/webm", ".m4a": "audio/mp4", ".ogg": "audio/ogg", ".mp3": "audio/mpeg", ".wav": "audio/wav"}


def main_type(content_type: Optional[str]) -> str:
    return (content_type or "").split(";")[0].strip().lower()


def is_wav(data: bytes) -> bool:
    return len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WAVE"


def audio_ext(content_type: Optional[str], data: bytes) -> Optional[str]:
    """认得出来给扩展名(.webm / .m4a / .wav …),认不出来给 None(调用方回 400)"""
    ext = EXT_BY_MIME.get(main_type(content_type))
    if ext is not None:
        return ext
    # App 传上来类型写成 application/octet-stream 或空着: 看文件头
    if is_wav(data):
        return ".wav"
    return None


def audio_mime(content_type: Optional[str], data: bytes) -> str:
    """存进库里的类型(回放时用): 认出是 wav 就写 audio/wav,其余照传上来的写"""
    ext = audio_ext(content_type, data)
    if ext is not None:
        return MIME_BY_EXT[ext]
    return main_type(content_type) or "audio/webm"
