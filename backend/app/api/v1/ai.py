"""
AI功能API
- 生成例句
- 生成选择题干扰项
- 生成试卷
- 分析薄弱点
"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_
from pydantic import BaseModel, Field
from typing import List, Dict, Optional
import random
import asyncio
from app.core.database import get_db
from app.api.v1.auth import get_current_user, get_current_teacher
from app.services.ai_service import ai_service
from app.models.word import Word, WordDefinition, Unit, UnitWord
from app.utils.blank_sentence import blank_out, can_blank, find_blank_span
from app.services.scope_service import get_group_word_ids

# 整个 /ai/* 都要登录(2026-10-14): 原先 11 个接口不用登录就能调,
# 等于把大模型/TTS 额度白送给任何知道地址的人(生产日志里有外部 IP 试过)。
# 下面只给老师录词用的生成类接口再收紧到老师/管理员
router = APIRouter(dependencies=[Depends(get_current_user)])

# ========================================
# 请求/响应模型
# ========================================

class GenerateExampleRequest(BaseModel):
    word: str = Field(..., description="单词")
    meaning: str = Field(..., description="中文释义")
    difficulty: str = Field("middle-school", description="难度等级")
    context: str = Field("daily life", description="场景")

class ExampleSentenceResponse(BaseModel):
    sentence: str
    translation: str

class GenerateDistractorsRequest(BaseModel):
    word: str
    correct_meaning: str
    count: int = Field(3, ge=2, le=4)

class ExplainMistakeRequest(BaseModel):
    word: str
    user_input: str
    error_type: str = Field("spelling", description="错误类型")

class GeneratePhoneticRequest(BaseModel):
    word: str = Field(..., description="英文单词")

class GeneratePhoneticResponse(BaseModel):
    word: str
    phonetic: str

class GenerateMeaningRequest(BaseModel):
    word: str = Field(..., description="英文单词")
    part_of_speech: str = Field("", description="词性 (可选)")

class GenerateMeaningResponse(BaseModel):
    word: str
    meaning: str
    part_of_speech: str

class GenerateCompleteRequest(BaseModel):
    word: str = Field(..., description="英文单词")
    part_of_speech: str = Field("n.", description="词性")
    existing_meanings: List[str] = Field(default=[], description="已有的释义列表,用于避免重复")

class GenerateCompleteResponse(BaseModel):
    word: str
    part_of_speech: str
    phonetic: str
    meaning: str
    example_sentence: str
    example_translation: str

class GenerateExamRequest(BaseModel):
    word_ids: List[int] = Field(..., min_items=5, description="单词ID列表")
    question_types: List[str] = Field(
        ["choice", "fill_blank", "spelling"],
        description="题型列表"
    )
    total_count: int = Field(20, ge=5, le=50, description="总题目数")

class ExamQuestion(BaseModel):
    type: str
    question: str
    options: Optional[List[str]] = None
    answer: str
    word_id: Optional[int] = None
    score: int = 5

class GenerateExamResponse(BaseModel):
    title: str
    questions: List[ExamQuestion]
    total_score: int

class AnalyzeWeakPointsRequest(BaseModel):
    user_id: int
    limit: int = Field(100, description="分析最近N条记录")

class WeakPointsAnalysis(BaseModel):
    weak_areas: List[str]
    suggestions: List[str]
    focus_words: List[str]
    accuracy: float

# ========================================
# AI功能接口
# ========================================

# ---- AI记忆钩子: 一词一次全平台缓存(成本上界=词表大小),真实生成才计每日额度 ----

@router.post("/memory-hook/{word_id}")
async def get_memory_hook(
    word_id: int,
    db: AsyncSession = Depends(get_db),
    current_user=Depends(get_current_user),
):
    """记忆钩子(谐音/词根/联想记忆法)。缓存命中不计额度;首次生成计入每日限额。"""
    result = await db.execute(select(Word).where(Word.id == word_id))
    word = result.scalar_one_or_none()
    if not word:
        raise HTTPException(status_code=404, detail="单词不存在")

    # 全平台缓存命中: 零成本直接返回(词是平台共享资产,hook 同理,与 ai_cache 同思路)
    if word.memory_hook:
        return {"word": word.word, "hook": word.memory_hook, "cached": True}

    # 通用AI限额: 只对真实生成计数
    from app.services.ai_quota import check_and_consume
    await check_and_consume(current_user.id, "memory_hook", daily_limit=20)

    # 取主释义给AI做素材
    defn = (await db.execute(
        select(WordDefinition).where(WordDefinition.word_id == word_id)
        .order_by(WordDefinition.is_primary.desc()).limit(1)
    )).scalar_one_or_none()

    from app.services import ai_errors
    from app.services import memory_hook as mh
    from app.services.ai_quota import refund
    try:
        # 先走 Claude(学习助手那个 Key),没配 / 没调通再用默认通道(10-31)
        hook, _src = await mh.generate(db, word.word, defn.meaning if defn else "", word.syllables)
    except Exception as e:
        # 孩子看得懂的原因,不把上游英文报错原样甩出去;没拿到东西就退回今天的次数
        await refund(current_user.id, "memory_hook")
        code = ai_errors.classify(e)
        raise HTTPException(status_code=503, detail={
            "code": code, "message": f"记忆妙招暂时用不了: {ai_errors.REASONS[code]}。先靠自己记~"})
    if not hook:
        await refund(current_user.id, "memory_hook")
        raise HTTPException(status_code=503, detail={"code": "ai_error", "message": "AI 这次没想出妙招,再点一次试试"})

    word.memory_hook = hook  # 写入全平台缓存,之后所有学生免费复用
    await db.commit()
    return {"word": word.word, "hook": hook, "cached": False}


@router.post("/generate-example", response_model=ExampleSentenceResponse, dependencies=[Depends(get_current_teacher)])
async def generate_example_sentence(
    request: GenerateExampleRequest
):
    """
    为单词生成例句
    - 适合中小学生水平
    - 自动缓存,减少API调用
    """
    result = await ai_service.generate_example_sentence(
        word=request.word,
        meaning=request.meaning,
        difficulty=request.difficulty,
        context=request.context
    )

    return ExampleSentenceResponse(**result)


@router.post("/generate-distractors", response_model=List[str], dependencies=[Depends(get_current_teacher)])
async def generate_distractors(
    request: GenerateDistractorsRequest
):
    """
    生成选择题的干扰项
    返回错误选项列表
    """
    distractors = await ai_service.generate_distractors(
        word=request.word,
        correct_meaning=request.correct_meaning,
        count=request.count
    )

    return distractors


@router.post("/explain-mistake", response_model=Dict[str, str])
async def explain_mistake(
    request: ExplainMistakeRequest
):
    """
    解释学生的拼写错误
    提供学习建议
    """
    explanation = await ai_service.explain_mistake(
        word=request.word,
        user_input=request.user_input,
        error_type=request.error_type
    )

    return {"explanation": explanation}


@router.post("/generate-phonetic", response_model=GeneratePhoneticResponse, dependencies=[Depends(get_current_teacher)])
async def generate_phonetic(
    request: GeneratePhoneticRequest
):
    """
    使用AI生成单词的国际音标
    - 返回标准IPA格式
    - 自动缓存结果
    """
    phonetic = await ai_service.generate_phonetic(word=request.word)

    return GeneratePhoneticResponse(
        word=request.word,
        phonetic=phonetic
    )


@router.post("/generate-meaning", response_model=GenerateMeaningResponse, dependencies=[Depends(get_current_teacher)])
async def generate_meaning(
    request: GenerateMeaningRequest
):
    """
    使用AI生成单词的中文释义
    - 返回简洁的中文释义
    - 支持指定词性
    - 自动缓存结果
    """
    meaning = await ai_service.generate_meaning(
        word=request.word,
        part_of_speech=request.part_of_speech
    )

    return GenerateMeaningResponse(
        word=request.word,
        meaning=meaning,
        part_of_speech=request.part_of_speech
    )


@router.post("/generate-complete", response_model=GenerateCompleteResponse, dependencies=[Depends(get_current_teacher)])
async def generate_complete(
    request: GenerateCompleteRequest
):
    """
    一键生成单词的完整信息
    - 音标 (IPA格式)
    - 中文释义
    - 例句
    - 例句翻译
    - 支持传入已有释义,避免重复生成
    """
    try:
        result = await ai_service.generate_complete_word_info(
            word=request.word,
            part_of_speech=request.part_of_speech,
            existing_meanings=request.existing_meanings
        )
    except Exception as e:
        # 此前 AI 失败会静默返回空字段的 200,老师点"AI填充"后各栏空白无提示;
        # 现在如实报错,前端 toast 能看到原因
        from app.services import ai_errors
        raise HTTPException(status_code=502, detail=f"AI 生成失败: {ai_errors.reason_of(e)}")

    return GenerateCompleteResponse(
        word=request.word,
        part_of_speech=request.part_of_speech,
        phonetic=result.get("phonetic", ""),
        meaning=result.get("meaning", ""),
        example_sentence=result.get("example_sentence", ""),
        example_translation=result.get("example_translation", "")
    )


@router.post("/generate-exam", response_model=GenerateExamResponse, dependencies=[Depends(get_current_teacher)])
async def generate_exam(
    request: GenerateExamRequest,
    db: AsyncSession = Depends(get_db)
):
    """
    根据单词列表生成试卷
    - 支持多种题型
    - AI智能出题
    """
    # 获取单词信息
    result = await db.execute(
        select(Word).where(Word.id.in_(request.word_ids))
    )
    words = result.scalars().all()

    if len(words) < len(request.word_ids):
        raise HTTPException(status_code=404, detail="部分单词不存在")

    # 获取每个单词的释义
    word_data = []
    for word in words:
        def_result = await db.execute(
            select(WordDefinition)
            .where(WordDefinition.word_id == word.id)
            .order_by(WordDefinition.is_primary.desc())
            .limit(1)
        )
        definition = def_result.scalar_one_or_none()

        word_data.append({
            "id": word.id,
            "word": word.word,
            "meaning": definition.meaning if definition else "",
            "phonetic": word.phonetic,
            "difficulty": word.difficulty
        })

    # 调用AI生成题目
    questions = await ai_service.generate_exam_questions(
        words=word_data,
        question_types=request.question_types,
        total_count=request.total_count
    )

    if not questions:
        raise HTTPException(status_code=500, detail="AI生成试卷失败")

    # 计算总分
    total_score = sum(q.get("score", 5) for q in questions)

    return GenerateExamResponse(
        title=f"英语测试卷 - {len(words)}个单词",
        questions=[ExamQuestion(**q) for q in questions],
        total_score=total_score
    )


@router.post("/analyze-weak-points", response_model=WeakPointsAnalysis, dependencies=[Depends(get_current_teacher)])
async def analyze_weak_points(
    request: AnalyzeWeakPointsRequest,
    db: AsyncSession = Depends(get_db)
):
    """
    分析学生的薄弱点
    - 统计错误率
    - 找出需要重点复习的单词
    - 提供学习建议
    """
    from app.models.learning import LearningRecord

    # 获取学习记录
    result = await db.execute(
        select(LearningRecord, Word.word)
        .join(Word, Word.id == LearningRecord.word_id)
        .where(LearningRecord.user_id == request.user_id)
        .order_by(LearningRecord.created_at.desc())
        .limit(request.limit)
    )
    records = result.all()

    # 构建学习历史数据
    learning_history = [
        {
            "word": record.word,
            "is_correct": record.LearningRecord.is_correct,
            "time_spent": record.LearningRecord.time_spent,
            "learning_mode": record.LearningRecord.learning_mode
        }
        for record in records
    ]

    # 调用AI分析
    analysis = await ai_service.analyze_weak_points(learning_history)

    return WeakPointsAnalysis(**analysis)


@router.post("/batch-generate-examples/{word_id}", dependencies=[Depends(get_current_teacher)])
async def batch_generate_examples_for_word(
    word_id: int,
    count: int = 3,
    db: AsyncSession = Depends(get_db)
):
    """
    为单词批量生成多个例句
    用于丰富单词库内容
    """
    result = await db.execute(select(Word).where(Word.id == word_id))
    word = result.scalar_one_or_none()

    if not word:
        raise HTTPException(status_code=404, detail="单词不存在")

    # 获取主要释义
    def_result = await db.execute(
        select(WordDefinition)
        .where(WordDefinition.word_id == word_id)
        .order_by(WordDefinition.is_primary.desc())
        .limit(1)
    )
    definition = def_result.scalar_one_or_none()

    if not definition:
        raise HTTPException(status_code=404, detail="单词无释义")

    # 生成多个例句
    examples = []
    contexts = ["daily life", "school", "family", "hobby"]

    for i in range(min(count, len(contexts))):
        example = await ai_service.generate_example_sentence(
            word=word.word,
            meaning=definition.meaning,
            difficulty=word.grade_level or "middle-school",
            context=contexts[i]
        )
        examples.append(example)

    return {"word": word.word, "examples": examples}


# ========================================
# 基于单元的AI练习题生成(新增)
# ========================================

async def _filter_group(db: AsyncSession, unit_id: int, group_index: Optional[int], word_rows: list) -> list:
    """按组作业只保留该组的词(切法走 scope_service,与教师端建作业同一份)"""
    if group_index is None:
        return word_rows
    try:
        ids = set(await get_group_word_ids(db, unit_id, group_index))
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    return [r for r in word_rows if r[0].id in ids]


class UnitQuizRequest(BaseModel):
    unit_id: int = Field(..., description="单元ID")
    question_count: int = Field(10, ge=5, le=20, description="题目数量")
    question_type: str = Field("choice", description="题型: choice/spelling/fillblank")
    group_index: Optional[int] = Field(None, ge=1, description="按组作业:只从这一组出题")
    assignment_id: Optional[int] = Field(None, description="从作业进入时的作业分配ID")

class QuizQuestion(BaseModel):
    word_id: int
    word: str
    question: str
    options: Optional[List[str]] = None
    correct_answer: str
    explanation: Optional[str] = None
    phonetic: Optional[str] = None
    meaning: Optional[str] = None

class UnitQuizResponse(BaseModel):
    unit_id: int
    unit_name: str
    questions: List[QuizQuestion]
    total_count: int

async def _guard_unit_access(db: AsyncSession, user, unit: Unit, assignment_id: Optional[int]) -> None:
    """学生出题与取词(units/start)同一道闸门。此前这两个出题端点连登录都不要,
    知道单元 id 就能拿整单元题目 =「只能从作业进入」的后门。教职工不拦(备课/预览)。"""
    if getattr(user, "role", None) != "student":
        return
    from app.services.scope_service import can_enter_unit, deny_message
    if not await can_enter_unit(db, user.id, unit.book_id, unit.id, assignment_id):
        raise HTTPException(status_code=403, detail=await deny_message(db, user.id, unit.id))


@router.post("/generate-unit-quiz", response_model=UnitQuizResponse)
async def generate_unit_quiz(
    request: UnitQuizRequest,
    db: AsyncSession = Depends(get_db),
    current_user=Depends(get_current_user),
):
    """
    基于单元生成AI练习题
    - 题目只包含当前单元的单词
    - 支持选择题、拼写题、填空题
    """
    # 1. 验证单元是否存在
    result = await db.execute(select(Unit).where(Unit.id == request.unit_id))
    unit = result.scalar_one_or_none()

    if not unit:
        raise HTTPException(status_code=404, detail=f"单元ID {request.unit_id} 不存在")
    await _guard_unit_access(db, current_user, unit, request.assignment_id)

    # 2. 获取单元的所有单词
    result = await db.execute(
        select(Word, WordDefinition, UnitWord.order_index)
        .join(UnitWord, Word.id == UnitWord.word_id)
        .outerjoin(WordDefinition, and_(
            WordDefinition.word_id == Word.id,
            WordDefinition.is_primary == True
        ))
        .where(UnitWord.unit_id == request.unit_id)
        .order_by(UnitWord.order_index)
    )
    word_rows = await _filter_group(db, request.unit_id, request.group_index, result.all())

    if not word_rows:
        raise HTTPException(
            status_code=400,
            detail=f"单元 '{unit.name}' 中没有单词,请先添加单词"
        )

    if len(word_rows) < 2:
        raise HTTPException(
            status_code=400,
            detail=f"单元单词数不足,至少需要2个单词才能生成练习题"
        )

    # 3. 组装单词数据
    unit_words = []
    for word, definition, order_idx in word_rows:
        unit_words.append({
            "id": word.id,
            "word": word.word,
            "phonetic": word.phonetic,
            "meaning": definition.meaning if definition else "",
            "part_of_speech": definition.part_of_speech if definition else "",
            "example": definition.example_sentence if definition else ""
        })

    # 4. 根据题型生成题目
    questions = []
    question_count = min(request.question_count, len(unit_words))

    # 随机选择单词(不重复)
    selected_words = random.sample(unit_words, question_count)

    if request.question_type == "choice":
        # 选择题: 看中文选英文
        for word_data in selected_words:
            # 从同单元其他单词中选3个作为干扰项
            other_words = [w for w in unit_words if w["id"] != word_data["id"]]
            distractors = random.sample(other_words, min(3, len(other_words)))

            # 如果干扰项不足3个,调用AI生成
            if len(distractors) < 3:
                ai_distractors = await ai_service.generate_distractors(
                    word=word_data["word"],
                    correct_meaning=word_data["meaning"],
                    count=3 - len(distractors)
                )
                # 补充干扰项
                for ai_dist in ai_distractors:
                    distractors.append({"word": ai_dist})

            # 组装选项
            options = [word_data["word"]] + [d["word"] for d in distractors]
            random.shuffle(options)

            questions.append(QuizQuestion(
                word_id=word_data["id"],
                word=word_data["word"],
                question=f"'{word_data['meaning']}' 的英文是?",
                options=options,
                correct_answer=word_data["word"],
                explanation=f"{word_data['word']} [{word_data['phonetic']}] {word_data['part_of_speech']} {word_data['meaning']}",
                phonetic=word_data.get("phonetic", ""),
                meaning=word_data.get("meaning", ""),
            ))

    elif request.question_type == "spelling":
        # 拼写题: 听音写词
        for word_data in selected_words:
            questions.append(QuizQuestion(
                word_id=word_data["id"],
                word=word_data["word"],
                question=f"请拼写单词: {word_data['meaning']} [{word_data['phonetic']}]",
                options=None,  # 拼写题没有选项
                correct_answer=word_data["word"],
                explanation=f"正确拼写: {word_data['word']}",
                phonetic=word_data.get("phonetic", ""),
                meaning=word_data.get("meaning", ""),
            ))

    elif request.question_type == "fillblank":
        # 填空题: 根据例句填空
        for word_data in selected_words:
            if not word_data["example"]:
                # 如果没有例句,调用AI生成
                example_data = await ai_service.generate_example_sentence(
                    word=word_data["word"],
                    meaning=word_data["meaning"],
                    difficulty=unit.book_id == 1 and "primary-school" or "middle-school"
                )
                example_sentence = example_data["sentence"]
            else:
                example_sentence = word_data["example"]

            # 挖空走 blank_sentence(容忍变形、不误伤别的词);挖不出就跳过这个词,
            # 不能把答案原样留在题面(以前 str.replace 遇到 moved/is good at 就挖不出,
            # 还会把 great 里的 eat 挖成 gr______)
            blanked_sentence = blank_out(example_sentence, word_data["word"])
            if blanked_sentence is None:
                continue

            # 生成选项(正确答案+3个干扰项)
            other_words = [w for w in unit_words if w["id"] != word_data["id"]]
            distractors = random.sample(other_words, min(3, len(other_words)))
            options = [word_data["word"]] + [d["word"] for d in distractors]
            random.shuffle(options)

            questions.append(QuizQuestion(
                word_id=word_data["id"],
                word=word_data["word"],
                question=f"选择正确的单词填空:\n{blanked_sentence}",
                options=options,
                correct_answer=word_data["word"],
                explanation=f"完整句子: {example_sentence}",
                phonetic=word_data.get("phonetic", ""),
                meaning=word_data.get("meaning", ""),
            ))

    return UnitQuizResponse(
        unit_id=unit.id,
        unit_name=unit.name,
        questions=questions,
        total_count=len(questions)
    )


# ========================================
# 选词填空 (word-bank cloze)：一个共享词库 + 多个句子，每空一词、每词一次
# 答案天然唯一（每空的答案就是它自己那个单词），不引入会超纲的干扰项
# ========================================

class UnitClozeRequest(BaseModel):
    unit_id: int = Field(..., description="单元ID")
    blank_count: int = Field(6, ge=3, le=10, description="一组里的句子/空格数")
    group_index: Optional[int] = Field(None, ge=1, description="按组作业:只从这一组出题")
    assignment_id: Optional[int] = Field(None, description="从作业进入时的作业分配ID")

class ClozeItem(BaseModel):
    word_id: int
    answer: str                 # 该空的正确答案 = 句子里原来的那个词形(helps / went),词库里显示的也是它
    base: str = ""              # 单词本里的原形(help / go);和 answer 一样时就是没变形
    sentence: str               # 含 ______ 的英文句
    translation: str = ""       # 中文翻译，帮助理解
    phonetic: Optional[str] = None
    meaning: Optional[str] = None

class ClozeBankWord(BaseModel):
    word_id: int
    word: str

class UnitClozeResponse(BaseModel):
    unit_id: int
    unit_name: str
    bank: List[ClozeBankWord]   # 共享词库（已打乱）
    items: List[ClozeItem]      # 句子列表，与 bank 一一对应但顺序不同


def cloze_surface(sentence: str, word: str) -> str:
    """句子里挖掉的那一段原样(helps / went / T-shirts),挖不出来退回原形。

    句首大写只是因为在句首(Happy birthday),原形是小写的就改回小写 —— 不然词库里
    唯一一个大写开头的词等于告诉孩子它放第一句开头。专有名词 / I 原形就大写,不动。
    """
    span = find_blank_span(sentence, word)
    if span is None:
        return word
    surface = sentence[span[0]:span[1]]
    if word[:1].islower() and surface[:1].isupper() and not (len(surface) > 1 and surface.isupper()):
        surface = surface[:1].lower() + surface[1:]
    return surface


def _blank_out(sentence: str, word: str) -> str:
    """把句子里的目标词换成 ______（大小写都处理），失败则在末尾补一空"""
    import re
    pattern = re.compile(rf"\b{re.escape(word)}\b", re.IGNORECASE)
    blanked, n = pattern.subn("______", sentence, count=1)
    return blanked if n else f"{sentence.rstrip('.')} ______."


@router.post("/generate-unit-cloze", response_model=UnitClozeResponse)
async def generate_unit_cloze(
    request: UnitClozeRequest,
    db: AsyncSession = Depends(get_db),
    current_user=Depends(get_current_user),
):
    """
    生成「选词填空」一组题：共享词库 + 多句，每个空唯一答案。
    句子优先用老师录入的例句；缺失时按单元年级约束 AI 生成，杜绝超纲。
    """
    result = await db.execute(select(Unit).where(Unit.id == request.unit_id))
    unit = result.scalar_one_or_none()
    if not unit:
        raise HTTPException(status_code=404, detail=f"单元ID {request.unit_id} 不存在")
    await _guard_unit_access(db, current_user, unit, request.assignment_id)

    result = await db.execute(
        select(Word, WordDefinition, UnitWord.order_index)
        .join(UnitWord, Word.id == UnitWord.word_id)
        .outerjoin(WordDefinition, and_(
            WordDefinition.word_id == Word.id,
            WordDefinition.is_primary == True
        ))
        .where(UnitWord.unit_id == request.unit_id)
        .order_by(UnitWord.order_index)
    )
    word_rows = await _filter_group(db, request.unit_id, request.group_index, result.all())
    if len(word_rows) < 3:
        raise HTTPException(status_code=400, detail="单元单词不足，至少需要3个单词")

    # 单元年级，用于约束生成范围（books/words 均可能带 grade_level）
    grade = (getattr(unit, "grade_level", "") or "")

    pool = []
    for word, definition, _ in word_rows:
        pool.append({
            "id": word.id,
            "word": word.word,
            "phonetic": word.phonetic or "",
            "meaning": definition.meaning if definition else "",
            "example": (definition.example_sentence if definition else "") or "",
        })

    count = min(request.blank_count, len(pool))
    chosen = random.sample(pool, count)

    # 并行准备每个空的句子：有可挖空的例句直接用，否则约束生成
    async def build_item(wd: dict) -> ClozeItem:
        sentence, translation = wd["example"], ""
        # 例句必须能按词形容忍地挖出空，否则视为不可用，改走 AI 生成
        if not can_blank(sentence, wd["word"]):
            data = await ai_service.generate_cloze_sentence(
                word=wd["word"], meaning=wd["meaning"], grade_level=grade,
            )
            sentence, translation = data["sentence"], data.get("translation", "")

        blanked = blank_out(sentence, wd["word"])
        if blanked is None:
            # AI 生成句仍挖不出空（极少数）：用确定能挖空的兜底句，绝不让答案暴露在题面
            sentence = f"I can see a {wd['word']} here."
            translation = translation or f"我能看到一个{wd['meaning']}。"
            blanked = blank_out(sentence, wd["word"]) or "I can see a ______ here."
        return ClozeItem(
            word_id=wd["id"],
            answer=cloze_surface(sentence, wd["word"]),
            base=wd["word"],
            sentence=blanked,
            translation=translation,
            phonetic=wd["phonetic"],
            meaning=wd["meaning"],
        )

    items = await asyncio.gather(*[build_item(wd) for wd in chosen])

    # 词库里写句子里要的那个样子(helps / went),不写原形: 写原形时孩子选 help 填进
    # 「He always ___ others.」也判对,等于教他「He always help others」(12-05 用户反馈「时态不对」)
    bank = [ClozeBankWord(word_id=it.word_id, word=it.answer) for it in items]
    random.shuffle(bank)
    items = list(items)
    random.shuffle(items)

    return UnitClozeResponse(
        unit_id=unit.id,
        unit_name=unit.name,
        bank=bank,
        items=items,
    )


# ========================================
# 基于单词ID列表生成练习题(错题练习使用)
# ========================================

class QuizFromWordsRequest(BaseModel):
    word_ids: List[int] = Field(..., description="单词ID列表")
    question_count: int = Field(10, ge=1, le=50, description="题目数量")
    question_type: str = Field("choice", description="题型: choice/spelling/fillblank")

class QuizFromWordsResponse(BaseModel):
    questions: List[QuizQuestion]
    total_count: int

@router.post("/generate-quiz-from-words", response_model=QuizFromWordsResponse)
async def generate_quiz_from_words(
    request: QuizFromWordsRequest,
    db: AsyncSession = Depends(get_db)
):
    """
    根据单词ID列表生成练习题
    - 用于错题本复习、自定义词表练习
    - 支持选择题、拼写题、填空题
    """
    if not request.word_ids:
        raise HTTPException(status_code=400, detail="单词ID列表不能为空")

    # 1. 获取单词信息
    result = await db.execute(
        select(Word, WordDefinition)
        .outerjoin(WordDefinition, and_(
            WordDefinition.word_id == Word.id,
            WordDefinition.is_primary == True
        ))
        .where(Word.id.in_(request.word_ids))
    )
    word_rows = result.all()

    if not word_rows:
        raise HTTPException(status_code=404, detail="未找到任何单词")

    # 2. 组装单词数据
    words_data = []
    for word, definition in word_rows:
        words_data.append({
            "id": word.id,
            "word": word.word,
            "phonetic": word.phonetic or "",
            "meaning": definition.meaning if definition else "",
            "part_of_speech": definition.part_of_speech if definition else "",
            "example": definition.example_sentence if definition else ""
        })

    # 选择题至少需要4个单词(1个正确答案+3个干扰项)
    if request.question_type == "choice" and len(words_data) < 4:
        # 如果单词数不足,使用AI生成干扰项
        pass  # 后续会处理

    # 3. 根据题型生成题目
    questions = []
    question_count = min(request.question_count, len(words_data))

    # 随机选择单词(不重复)
    selected_words = random.sample(words_data, question_count)

    if request.question_type == "choice":
        # 选择题: 看中文选英文
        for word_data in selected_words:
            # 从其他单词中选3个作为干扰项
            other_words = [w for w in words_data if w["id"] != word_data["id"]]

            if len(other_words) >= 3:
                distractors = random.sample(other_words, 3)
                distractor_words = [d["word"] for d in distractors]
            else:
                # 干扰项不足,调用AI生成
                distractor_words = [d["word"] for d in other_words]
                needed = 3 - len(distractor_words)
                if needed > 0:
                    ai_distractors = await ai_service.generate_distractors(
                        word=word_data["word"],
                        correct_meaning=word_data["meaning"],
                        count=needed
                    )
                    distractor_words.extend(ai_distractors)

            # 组装选项
            options = [word_data["word"]] + distractor_words
            random.shuffle(options)

            questions.append(QuizQuestion(
                word_id=word_data["id"],
                word=word_data["word"],
                question=f"'{word_data['meaning']}' 的英文是?",
                options=options,
                correct_answer=word_data["word"],
                explanation=f"{word_data['word']} [{word_data['phonetic']}] {word_data['part_of_speech']} {word_data['meaning']}",
                phonetic=word_data.get("phonetic", ""),
                meaning=word_data.get("meaning", ""),
            ))

    elif request.question_type == "spelling":
        # 拼写题: 听音写词
        for word_data in selected_words:
            questions.append(QuizQuestion(
                word_id=word_data["id"],
                word=word_data["word"],
                question=f"请拼写单词: {word_data['meaning']} [{word_data['phonetic']}]",
                options=None,
                correct_answer=word_data["word"],
                explanation=f"正确拼写: {word_data['word']}",
                phonetic=word_data.get("phonetic", ""),
                meaning=word_data.get("meaning", ""),
            ))

    elif request.question_type == "fillblank":
        # 填空题: 并行生成所有例句，大幅减少等待时间
        async def get_example_sentence(word_data: dict) -> str:
            if word_data["example"]:
                return word_data["example"]
            example_data = await ai_service.generate_example_sentence(
                word=word_data["word"],
                meaning=word_data["meaning"],
                difficulty="middle-school"
            )
            return example_data["sentence"]

        example_sentences = await asyncio.gather(
            *[get_example_sentence(w) for w in selected_words]
        )

        for word_data, example_sentence in zip(selected_words, example_sentences):
            # 同 generate-unit-quiz: 挖不出空就跳过,不让答案留在题面
            blanked_sentence = blank_out(example_sentence, word_data["word"])
            if blanked_sentence is None:
                continue

            other_words = [w for w in words_data if w["id"] != word_data["id"]]
            if len(other_words) >= 3:
                distractors = random.sample(other_words, 3)
            else:
                distractors = other_words
            options = [word_data["word"]] + [d["word"] for d in distractors]
            random.shuffle(options)

            questions.append(QuizQuestion(
                word_id=word_data["id"],
                word=word_data["word"],
                question=f"选择正确的单词填空:\n{blanked_sentence}",
                options=options,
                correct_answer=word_data["word"],
                explanation=f"完整句子: {example_sentence}",
                phonetic=word_data.get("phonetic", ""),
                meaning=word_data.get("meaning", ""),
            ))

    return QuizFromWordsResponse(
        questions=questions,
        total_count=len(questions)
    )


# ========================================
# TTS语音合成接口
# ========================================

class TTSRequest(BaseModel):
    text: str = Field(..., description="要转换的文本", max_length=500)

@router.post("/tts")
async def text_to_speech(request: TTSRequest):
    """
    文字转语音 - 使用阿里云TTS
    返回MP3音频流
    """
    from fastapi.responses import Response

    try:
        audio_data = await ai_service.generate_speech(request.text)

        return Response(
            content=audio_data,
            media_type="audio/mpeg",
            headers={
                "Content-Disposition": f'inline; filename="tts.mp3"'
            }
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"语音合成失败: {str(e)}")
