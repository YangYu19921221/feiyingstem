/**
 * 我的宠物: 养成 / 领养 / 图鉴和队伍 / 排行 / 重新集结
 * (2026-12 新设计「折纸课桌」,原型 screens/play/pet.html;样式 styles/pages/pet.css,类名 eh-pt- 开头)
 *
 * 改了样子,规则一条没动(领养名额、传说门槛、喂食、对战入口都照旧,口径见各处注释)。这次另外修的:
 * - 图鉴、排行有自己的地址(?view=catalog / ?view=rank),浏览器返回回到养成页;原来是页面里切换,一返回就离开宠物页
 * - 宠物没取到(断网 / 服务器出错)单独一屏写原因 + 再试一次;原来会当成「没有宠物」直接显示领养页
 * - 排行只写自己的名字,别人只显示宠物和等级(不公开点名)
 * - 粮食不够时喂食按钮写明还差几粮、怎么拿粮
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { getMyPet, getPetCollection, createPet, switchPet, feedPet, getPetEvents, getPetLeaderboard, type Pet, type PetCollection, type PetEvent } from '../api/pet';
import {
  quickMatchBattle, getBattleTickets, getTrial, startTrialStage, TRIAL_QUERY_KEY,
  type BattleTickets, type TrialOverview,
} from '../api/petBattle';
import BattleTicketsCard from '../components/pet/BattleTicketsCard';
import { BATTLE_TICKETS_QUERY_KEY, ticketBlockReason } from '../utils/battleTickets';
import { getErrorMessage } from '../utils/errorMessage';
import { parseServerTime } from '../utils/phoneticWatch';
import PetArtwork from '../components/PetArtwork';
import useGoBack from '../hooks/useGoBack';
import EhTopbar from '../components/eh/EhTopbar';
import EhState from '../components/eh/EhState';
import EhSheet from '../components/eh/EhSheet';
import EhIcon from '../components/eh/EhIcon';
import { TYPE_ICONS, TYPE_NAMES, type PetType } from '../utils/typeEffectiveness';
import {
  PET_SPECIES,
  NORMAL_SPECIES,
  LEGENDARY_SPECIES,
  DEFAULT_SPECIES,
  SEMI_LEGEND_WORDS,
  LEGEND_WORDS,
  TIER_LABEL,
  getPetDefinition,
  getPetImage,
  getPetStage,
  getPetStageImage,
  getNextPetStage,
  isLegendary,
  getPetMaxHp,
  tierPowerBonus,
  type PetStage,
  type PetSpeciesDefinition,
} from '../config/petSpecies';
import '../styles/pages/pet.css';

const PET_MOODS: Record<string, { emoji: string; text: string }[]> = {
  sparkhog:   [{ emoji: '⚡', text: '蒲蒲猬的绒球没电了，要充一充' }, { emoji: '⚡', text: '噼啪~状态还行' }, { emoji: '⚡', text: '绒球噼里啪啦全亮啦！' }],
  alpaca:     [{ emoji: '☁️', text: '绒绒驼窝在毛里打盹' }, { emoji: '☁️', text: '软绵绵~心情不错' }, { emoji: '✨', text: '毛里的星星都在闪！' }],
  leafkoala:  [{ emoji: '🌱', text: '叶团团抱着树枝在晒太阳' }, { emoji: '🌱', text: '叶子耳朵竖起来了' }, { emoji: '🌿', text: '叶子哗啦啦，活力满满！' }],
  emberham:   [{ emoji: '🔥', text: '火芯仔的耳朵火苗变小了' }, { emoji: '🔥', text: '嗯，小火苗还旺' }, { emoji: '🔥', text: '火苗烧得旺旺的！' }],
  narwhee:    [{ emoji: '💧', text: '小螺鲸在慢慢漂着休息' }, { emoji: '💧', text: '咕噜~还可以' }, { emoji: '💧', text: '螺旋角亮闪闪，游起来啦！' }],
  melopuff:   [{ emoji: '🎵', text: '音团团在休息嗓子' }, { emoji: '🎵', text: '哼~心情还行' }, { emoji: '🎶', text: '要唱歌给你听！' }],
  cat:    [{ emoji: '😺', text: '小猫正在休息，稍后再玩' }, { emoji: '😺', text: '喵~还不错' }, { emoji: '😸', text: '呼噜呼噜~超开心！' }],
  dog:    [{ emoji: '🐶', text: '小狗正在补充能量' }, { emoji: '🐶', text: '汪汪！心情不错' }, { emoji: '🦮', text: '汪汪汪！超级开心！' }],
  rabbit: [{ emoji: '🐰', text: '小兔正在休息' }, { emoji: '🐰', text: '蹦蹦~还可以' }, { emoji: '🐰', text: '蹦蹦跳跳~太开心了！' }],
  dragon: [{ emoji: '🐉', text: '小龙正在积蓄力量' }, { emoji: '🐉', text: '嗯，状态还行' }, { emoji: '🔥', text: '火焰全开！状态极佳！' }],
  book_fox:    [{ emoji: '🦊', text: '小狐正在休息，稍后再读' }, { emoji: '🦊', text: '嗯，今天状态不错' }, { emoji: '📚', text: '知识满满，一起看书吧！' }],
  paper_owl:   [{ emoji: '🦉', text: '咕咕正在整理羽毛' }, { emoji: '🦉', text: '咕咕，继续用功' }, { emoji: '🎓', text: '满腹经纶，带你一起学！' }],
  word_turtle: [{ emoji: '🐢', text: '小龟正在慢慢恢复能量' }, { emoji: '🐢', text: '稳稳前行，状态可以' }, { emoji: '📖', text: '一步一字，厚积薄发' }],
};

const FEED_COST = 5;

/** 传说徽章。准传说琥珀色、顶级传说深蓝色,一眼能分出两档(新设计不用紫色)。 */
function TierBadge({ definition }: { definition: PetSpeciesDefinition }) {
  if (definition.tier === 'normal') return null;
  const isTop = definition.tier === 'legend';
  return (
    <span className={`eh-pt-tier ${isTop ? 'eh-pt-top' : 'eh-pt-semi'}`}>
      {isTop ? '★ ' : '☆ '}{TIER_LABEL[definition.tier]}
    </span>
  );
}

function TypeChip({ type }: { type: PetType }) {
  return <span className="eh-pt-type">{TYPE_ICONS[type]} {TYPE_NAMES[type]}</span>;
}

function friendlyPetEvent(detail: string | null, eventType: string): string {
  const original = detail || eventType;
  if (/太久没喂食|挨饿受伤|好久没喂|饿.*受伤/.test(original)) {
    return '伙伴进入休息状态，可通过练习逐步恢复';
  }
  if (/背单词可以治疗/.test(original)) {
    return original.replace('背单词可以治疗它', '练习可以帮助伙伴恢复');
  }
  return original;
}

function getPetMood(species: string, happiness: number, hunger: number) {
  const definition = getPetDefinition(species);
  const moods = PET_MOODS[species] || [
    { emoji: '😢', text: `${definition.stages[1].name}有点没精神` },
    { emoji: definition.emoji, text: '状态不错，继续成长' },
    { emoji: definition.emoji, text: '活力满满，准备出发！' },
  ];
  const avg = (happiness + hunger) / 2;
  if (avg < 30) return moods[0];
  if (avg < 70) return moods[1];
  return moods[2];
}

/** 事件时间: 今天 10:20 / 昨天 19:05 / 11月3日(后端存的是 UTC、不带时区) */
function eventTime(iso: string): string {
  const d = parseServerTime(iso);
  if (!d) return '';
  const now = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (diff === 0) return `今天 ${hm}`;
  if (diff === 1) return `昨天 ${hm}`;
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

/** 宠物立绘(透明底 PNG)。外层尺寸由 pet.css 里各处的 .eh-pt-art 定 */
function Art({ stage, image, alt, eager }: { stage?: PetStage; image: string | null; alt: string; eager?: boolean }) {
  // 伙伴蛋阶段没有立绘: 画一个和「长大的路」同样的蛋(PetArtwork 会退回一个小小的 🥚 字符)
  if (!image) return <span className="eh-pt-art eh-pt-art-egg" role={alt ? 'img' : undefined} aria-label={alt || undefined}><span className="eh-pt-egg" /></span>;
  return <PetArtwork image={image} stage={stage} alt={alt} containerClassName="eh-pt-art" imageClassName="" eager={eager} />;
}

function StatRow({ label, value, max, tone, text }: { label: string; value: number; max: number; tone: string; text?: string }) {
  const pct = Math.min(100, Math.max(0, Math.round((value / Math.max(1, max)) * 100)));
  return (
    <div className="eh-pt-stat">
      <span>{label}</span>
      <div className={`eh-bar ${tone}`} role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={max}>
        <i style={{ width: `${pct}%` }} />
      </div>
      <span className="eh-pt-v">{text ?? value}</span>
    </div>
  );
}

function legendGoalText(c: PetCollection): string {
  if (c.learned_words >= c.legend_words) return `你已达成 ${c.legend_words.toLocaleString()} 词门槛,顶级传说都可以收服了`;
  if (c.learned_words >= c.semi_legend_words) {
    return `已学 ${c.learned_words.toLocaleString()} 词 · 准传说已解锁,再学 ${(c.legend_words - c.learned_words).toLocaleString()} 词可收服玉兔、麒麟这些顶级传说`;
  }
  return `已学 ${c.learned_words.toLocaleString()} 词 · 还差 ${(c.semi_legend_words - c.learned_words).toLocaleString()} 词现身第一只传说`;
}

// ========== 领养界面 ==========
const ADOPT_FILTERS: { id: 'all' | PetType | 'other'; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'fire', label: '火' },
  { id: 'water', label: '水' },
  { id: 'grass', label: '草' },
  { id: 'electric', label: '电' },
  { id: 'psychic', label: '超能' },
  { id: 'dragon', label: '龙' },
  { id: 'other', label: '其他' },
];
const FEATURED_TYPES = new Set<PetType>(['fire', 'water', 'grass', 'electric', 'psychic', 'dragon']);

function matchesSpecies(definition: PetSpeciesDefinition, filter: 'all' | PetType | 'other', query: string, withDesc = false) {
  const matchesFilter = filter === 'all'
    || definition.element === filter
    || (filter === 'other' && !FEATURED_TYPES.has(definition.element));
  const keyword = query.trim().toLowerCase();
  const matchesQuery = !keyword || [definition.label, ...(withDesc ? [definition.description] : []), ...definition.stages.map((form) => form.name)]
    .some((value) => value.toLowerCase().includes(keyword));
  return matchesFilter && matchesQuery;
}

function FilterTabs({ value, onChange }: { value: 'all' | PetType | 'other'; onChange: (v: 'all' | PetType | 'other') => void }) {
  return (
    <div className="eh-pill-tabs eh-pt-filters" role="tablist" aria-label="按属性筛选">
      {ADOPT_FILTERS.map((item) => (
        <button key={item.id} type="button" role="tab" aria-selected={value === item.id} className={value === item.id ? 'eh-on' : ''} onClick={() => onChange(item.id)}>
          {item.label}
        </button>
      ))}
    </div>
  );
}

function SearchField({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="eh-search eh-pt-srch">
      <input type="text" inputMode="search" className="eh-field" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      {value && (
        <button type="button" className="eh-icon-btn eh-pt-clear" onClick={() => onChange('')} aria-label="清除搜索"><EhIcon name="close" /></button>
      )}
    </div>
  );
}

function AdoptView({ onAdopted }: { onAdopted: () => void }) {
  const navigate = useNavigate();
  const [selected, setSelected] = useState(DEFAULT_SPECIES);
  const [name, setName] = useState(getPetDefinition(DEFAULT_SPECIES).stages[1].name);
  const [nameTouched, setNameTouched] = useState(false);
  const [speciesQuery, setSpeciesQuery] = useState('');
  const [filter, setFilter] = useState<'all' | PetType | 'other'>('all');
  const queryClient = useQueryClient();

  const adoptMutation = useMutation({
    mutationFn: createPet,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['myPet'] });
      onAdopted();
    },
  });

  const definition = getPetDefinition(selected);
  // 领养页只列普通家族：这是"第一只伙伴"的免费入口,不该让传说当白送的开局
  // (后端在够词且零宠物时其实会放行,这里是产品上故意收窄)。
  // 传说改用下面的卡片告诉孩子它们存在、以及怎么才能得到。
  const availableSpecies = NORMAL_SPECIES.filter((d) => matchesSpecies(d, filter, speciesQuery));

  const pick = (id: string) => {
    setSelected(id);
    // 孩子自己没改过名字时,名字跟着换成这只的名字
    if (!nameTouched) setName(getPetDefinition(id).stages[1].name);
    adoptMutation.reset();
  };
  const adopt = () => {
    if (adoptMutation.isPending) return;
    adoptMutation.mutate({ name: name.trim() || '小伙伴', species: selected });
  };

  return (
    <div className="eh-root eh-app">
      <EhTopbar title="领养伙伴" sub={`${NORMAL_SPECIES.length} 个家族,选一只`} back={() => navigate('/student/play')} lined />
      <main className="eh-page eh-pt-adopt">
        <div className="eh-split">
          <section className="eh-col eh-gap-12">
            <div className="eh-card eh-pad eh-row eh-gap-12 eh-pt-egghint">
              <img src="/eh/art/pl-egg.webp" alt="" />
              <div className="eh-grow">
                <div className="eh-h3">先选一只伙伴蛋</div>
                <div className="eh-t-sm eh-muted">背单词就能喂它长大,学得越多,长得越快。</div>
              </div>
            </div>
            <SearchField value={speciesQuery} onChange={setSpeciesQuery} placeholder={`搜索 ${NORMAL_SPECIES.length} 个伙伴家族`} />
            <FilterTabs value={filter} onChange={setFilter} />
            {availableSpecies.length === 0 ? (
              <p className="eh-pt-nomatch">没有找到匹配的伙伴,换个词试试</p>
            ) : (
              <div className="eh-pt-species">
                {availableSpecies.map((s) => (
                  <button key={s.id} type="button" className={`eh-pt-sp ${selected === s.id ? 'eh-on' : ''}`} aria-pressed={selected === s.id} onClick={() => pick(s.id)}>
                    <Art image={s.stages[1].image} stage={s.stages[1]} alt="" />
                    <span className="eh-pt-n">{s.label}</span>
                    <span className="eh-pt-e">{TYPE_NAMES[s.element]}</span>
                  </button>
                ))}
              </div>
            )}
            {/* 传说预告：领养页不能领传说，但必须让孩子第一天就知道它们存在、以及门槛是什么 */}
            <div className="eh-card eh-pad eh-pt-legend-card">
              <div className="eh-row eh-gap-12">
                <img className="eh-pt-legendart" src="/eh/art/pl-legend.webp" alt="" />
                <div className="eh-grow">
                  <div className="eh-h3">还有 {LEGENDARY_SPECIES.length} 只传说伙伴在等你</div>
                  <div className="eh-t-sm eh-muted">
                    累计学会 {SEMI_LEGEND_WORDS.toLocaleString()} 个不同单词,白泽、雷鼓夔、朱雀、北冥鲲会现身;
                    累计 {LEGEND_WORDS.toLocaleString()} 个,玉兔、九色鹿、应龙、麒麟才会认你当伙伴。它们有专属队伍格,不占普通名额。
                  </div>
                </div>
              </div>
              <div className="eh-pt-legend-strip eh-mt-12" aria-hidden>
                {LEGENDARY_SPECIES.map((d) => (
                  <div key={d.id}><img src={d.stages[1].image!} alt="" loading="lazy" decoding="async" />{d.label}</div>
                ))}
              </div>
            </div>
          </section>

          <aside className="eh-side">
            <div className="eh-card eh-pad-lg eh-col eh-gap-12 eh-pt-adopt-card">
              <div className="eh-pt-adopt-hero">
                <Art image={definition.stages[1].image} stage={definition.stages[1]} alt={definition.label} eager />
              </div>
              <div className="eh-pt-chain5" aria-label={`${definition.label}会怎么长大`}>
                {definition.stages.slice(1).map((form) => (
                  <div key={form.name} className="eh-pt-st">
                    <div className="eh-pt-pic"><Art image={form.image} stage={form} alt="" /></div>
                    <span className="eh-pt-n">{form.name}</span>
                    <span className="eh-pt-lvl">Lv.{form.unlockLevel}</span>
                  </div>
                ))}
              </div>
              <div className="eh-center">
                <div className="eh-h2">{definition.label}</div>
                <div className="eh-t-sm eh-muted">{TYPE_NAMES[definition.element]}属性 · {definition.description}</div>
              </div>
              <label className="eh-t-sm eh-pt-label" htmlFor="pt-name">给它取个名字</label>
              <input
                id="pt-name"
                className="eh-field"
                value={name}
                maxLength={50}
                placeholder="小伙伴"
                onChange={(e) => { setName(e.target.value); setNameTouched(true); }}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) adopt(); }}
              />
              {adoptMutation.isError && (
                <p className="eh-pt-err" role="alert">没领养成: {getErrorMessage(adoptMutation.error, '再试一次')}</p>
              )}
              <button type="button" className="eh-btn eh-btn-primary eh-lg eh-block eh-hide-m" disabled={adoptMutation.isPending} onClick={adopt}>
                {adoptMutation.isPending ? '正在领养…' : <>领养它 <span className="eh-kbd" aria-hidden>↵</span></>}
              </button>
            </div>
          </aside>
        </div>
      </main>
      {/* 手机上家族列表很长,领养按钮固定在底部(底部导航上面),挑到哪只都不用滑回去 */}
      <div className="eh-pt-adopt-dock eh-hide-d">
        <Art image={definition.stages[1].image} stage={definition.stages[1]} alt="" />
        <div className="eh-grow">
          <div className="eh-h3 eh-trunc">{name.trim() || '小伙伴'}</div>
          <div className="eh-t-xs eh-muted eh-trunc">{definition.label} · {TYPE_NAMES[definition.element]}</div>
        </div>
        <button type="button" className="eh-btn eh-btn-primary" disabled={adoptMutation.isPending} onClick={adopt}>
          {adoptMutation.isPending ? '领养中…' : '领养它'}
        </button>
      </div>
    </div>
  );
}

function PetRecoveryView({ collection }: { collection: PetCollection }) {
  const navigate = useNavigate();
  const goal = collection.recovery_goal_words || collection.learned_words + collection.recovery_words_remaining;
  const recoveryStart = Math.max(0, goal - collection.words_per_slot);
  const recoveredWords = Math.max(0, Math.min(
    collection.words_per_slot,
    collection.learned_words - recoveryStart,
  ));
  const progress = Math.round((recoveredWords / collection.words_per_slot) * 100);

  return (
    <div className="eh-root eh-app">
      <EhTopbar title="我的宠物" back={() => navigate('/student/play')} lined />
      <main className="eh-page">
        <section className="eh-card eh-pad-lg eh-col eh-gap-12 eh-center eh-pt-recover">
          <img src="/eh/art/pet-friend.webp" alt="" className="eh-pt-recover-art" />
          <h1 className="eh-h1">队伍正在重新集结</h1>
          <p className="eh-muted eh-pt-p">最后一只伙伴在对战中被收服了。再学一些新词,就能重新领一只伙伴蛋。</p>
          <div className="eh-inset eh-pt-recover-box">
            <div className="eh-row eh-between eh-t-sm"><b>重新领养进度</b><span className="eh-num">{recoveredWords} / {collection.words_per_slot}</span></div>
            <div className="eh-bar eh-mt-4"><i style={{ width: `${progress}%` }} /></div>
            <div className="eh-t-sm eh-muted eh-mt-4">还要学 <b className="eh-num eh-c-orange">{collection.recovery_words_remaining}</b> 个不同的单词</div>
          </div>
          <button type="button" className="eh-btn eh-btn-primary eh-lg eh-block" onClick={() => navigate('/student/learn')}>去学单词</button>
        </section>
      </main>
    </div>
  );
}

// ========== 图鉴 / 队伍 ==========
function CatalogView({
  pet,
  collection,
  onBack,
  onSwitched,
}: {
  pet: Pet;
  collection: PetCollection;
  onBack: () => void;
  onSwitched: () => void;
}) {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | PetType | 'other'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [newName, setNewName] = useState('');

  const selected = selectedId ? getPetDefinition(selectedId) : null;
  const ownedBySpecies = new Map(collection.pets.map((ownedPet) => [ownedPet.species, ownedPet]));
  // 两个格子区分别只画自己那一池,和后端 used_slots / legend_used_slots 的口径对齐
  const normalPets = collection.pets.filter((ownedPet) => !isLegendary(ownedPet.species));
  const legendPets = collection.pets.filter((ownedPet) => isLegendary(ownedPet.species));
  // 传说与普通两套名额分开算，口径必须与后端 adopt_pet 一致，否则前端放行、后端 400。
  const canAdoptNormal = collection.used_slots < collection.unlocked_slots && collection.used_slots < collection.max_slots;
  const canAdoptLegend = collection.legend_used_slots < collection.legend_unlocked_slots
    && collection.legend_used_slots < collection.legend_max_slots;
  const legendWordsFor = (definition: PetSpeciesDefinition) => (
    definition.tier === 'legend' ? collection.legend_words : collection.semi_legend_words
  );
  /** 该传说是否已达学词门槛（够门槛但没格子是另一回事，分开提示才说得清） */
  const meetsLegendWords = (definition: PetSpeciesDefinition) => (
    collection.learned_words >= legendWordsFor(definition)
  );
  const canAdoptSpecies = (definition: PetSpeciesDefinition) => (
    isLegendary(definition.id)
      ? meetsLegendWords(definition) && canAdoptLegend
      : canAdoptNormal
  );
  const visibleSpecies = PET_SPECIES.filter((d) => matchesSpecies(d, filter, query, true));
  // 传说单独成区（放在普通家族之前）：它是"努力学词才能得到"的目标，藏在一百多张卡里没人看见
  const visibleLegends = visibleSpecies.filter((definition) => definition.tier !== 'normal');
  const visibleNormals = visibleSpecies.filter((definition) => definition.tier === 'normal');

  const afterChange = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['myPet'] }),
      queryClient.invalidateQueries({ queryKey: ['petCollection'] }),
      queryClient.invalidateQueries({ queryKey: ['petEvents'] }),
    ]);
    setSelectedId(null);
    setConfirming(false);
    onSwitched();
  };
  const switchMutation = useMutation({ mutationFn: (petId: number) => switchPet({ pet_id: petId }), onSuccess: afterChange });
  const adoptMutation = useMutation({ mutationFn: createPet, onSuccess: afterChange });

  const openSpecies = (species: string) => {
    const definition = getPetDefinition(species);
    setSelectedId(species);
    setNewName(definition.stages[1].name);
    setConfirming(false);
    switchMutation.reset();
    adoptMutation.reset();
  };
  const closeSheet = useCallback(() => setSelectedId(null), []);

  const slotProgress = collection.next_slot_words
    ? Math.min(100, Math.max(0, ((collection.learned_words - (collection.next_slot_words - collection.words_per_slot)) / collection.words_per_slot) * 100))
    : 100;
  // 传说格进度要从"本档起点"算起,不能拿 learned_words 直除阈值:刚满 5000 时第 2 格才刚开始攒,直除会显示已走六成
  const legendProgress = (() => {
    const goal = collection.next_legend_slot_words;
    if (!goal) return 100;
    const base = goal <= collection.semi_legend_words ? 0 : collection.semi_legend_words;
    const span = Math.max(1, goal - base);
    return Math.min(100, Math.max(0, ((collection.learned_words - base) / span) * 100));
  })();

  const speciesCard = (definition: PetSpeciesDefinition) => {
    const isCurrent = definition.id === pet.species;
    const ownedPet = ownedBySpecies.get(definition.id);
    const legend = definition.tier !== 'normal';
    const reached = legend ? meetsLegendWords(definition) : true;
    const required = legend ? legendWordsFor(definition) : 0;
    const remaining = Math.max(0, required - collection.learned_words);
    const cls = ['eh-pt-sp', isCurrent ? 'eh-on' : '', ownedPet && !isCurrent ? 'eh-pt-owned' : '', legend ? 'eh-pt-legend' : '', legend && !reached && !ownedPet ? 'eh-pt-dim' : ''].join(' ');
    return (
      <button key={definition.id} type="button" className={cls} onClick={() => openSpecies(definition.id)}>
        {isCurrent ? <span className="eh-pt-badge">当前</span> : ownedPet ? <span className="eh-pt-badge eh-pt-have">已有</span> : null}
        <Art image={definition.stages[1].image} stage={definition.stages[1]} alt="" />
        <span className="eh-pt-n">{definition.label}</span>
        {!legend ? (
          <span className="eh-pt-e">{TYPE_NAMES[definition.element]} · {definition.stages[4].name}</span>
        ) : ownedPet ? (
          <span className="eh-pt-gap eh-pt-ok">已收服 · Lv.{ownedPet.level}</span>
        ) : reached ? (
          // 够词 ≠ 领得到:传说格可能已被占满(学 5000 词只有 1 格)。都写"可以收服"会让孩子点进去吃一个 400。
          canAdoptLegend
            ? <span className="eh-pt-gap eh-pt-ok">门槛达成,可以收服</span>
            : <span className="eh-pt-gap eh-pt-full">门槛达成,传说格满了</span>
        ) : (
          <>
            <span className="eh-pt-gap">还差 {remaining.toLocaleString()} 词</span>
            <span className="eh-bar eh-thin" aria-hidden><i style={{ width: `${Math.min(100, (collection.learned_words / required) * 100)}%` }} /></span>
          </>
        )}
      </button>
    );
  };

  const ownedSelected = selected ? ownedBySpecies.get(selected.id) : undefined;

  return (
    <div className="eh-root eh-app">
      <EhTopbar title="伙伴图鉴" sub={`${PET_SPECIES.length} 个家族 · 5 个阶段`} back={onBack} lined
        right={<span className="eh-pt-food" aria-label={`粮食 ${pet.food_balance}`}><span className="eh-c-orange">粮</span><span className="eh-num">{pet.food_balance}</span></span>} />
      <main className="eh-page">
        <div className="eh-split eh-pt-cat">
          <section className="eh-col eh-gap-12">
            <FilterTabs value={filter} onChange={setFilter} />
            <SearchField value={query} onChange={setQuery} placeholder="搜索家族或形态" />
            <div className="eh-row eh-between eh-t-sm eh-muted">
              <span>找到 <span className="eh-num">{visibleSpecies.length}</span> 个家族</span>
              <span className="eh-trunc">当前伙伴: {getPetDefinition(pet.species).label}</span>
            </div>

            {visibleSpecies.length === 0 && (
              <p className="eh-pt-nomatch">没有找到匹配的伙伴 <button type="button" className="eh-link" onClick={() => { setQuery(''); setFilter('all'); }}>看全部</button></p>
            )}

            {visibleLegends.length > 0 && (
              <>
                <div className="eh-row eh-between eh-mt-8">
                  <h2 className="eh-h2">传说伙伴</h2>
                  <span className="eh-t-sm eh-muted"><span className="eh-num">{visibleLegends.length}</span> 只</span>
                </div>
                <p className="eh-t-sm eh-muted eh-pt-p">
                  传说伙伴不是喂食就能得到的,只认一件事: 你一共学会了多少个单词。累计 {collection.semi_legend_words.toLocaleString()} 个现身准传说,
                  {collection.legend_words.toLocaleString()} 个才能收服顶级传说。它们走专属队伍格,不占普通名额;伤害、大招、体力都多一点,
                  但答题连对仍然比种族更有用。你已学 <b className="eh-num">{collection.learned_words.toLocaleString()}</b> 词。
                </p>
                <div className="eh-pt-species">{visibleLegends.map(speciesCard)}</div>
              </>
            )}

            {visibleNormals.length > 0 && (
              <>
                {visibleLegends.length > 0 && <h2 className="eh-h2 eh-mt-8">伙伴家族</h2>}
                <div className="eh-pt-species">{visibleNormals.map(speciesCard)}</div>
              </>
            )}
          </section>

          <aside className="eh-side eh-col eh-gap-16">
            <div className="eh-card eh-pad">
              <div className="eh-row eh-between">
                <h2 className="eh-h3">我的队伍</h2>
                <span className="eh-t-sm eh-muted"><span className="eh-num">{collection.used_slots}</span> 只 · 开了 <span className="eh-num">{collection.unlocked_slots}</span> 格</span>
              </div>
              <div className="eh-pt-slots5 eh-mt-12">
                {Array.from({ length: collection.max_slots }, (_, index) => {
                  // 只能取普通宠物:collection.pets 是混装的,直接按下标取会把传说画进普通格
                  // (传说排在中间时还会顶掉后面的普通宠物,最后一只永远不显示)
                  const ownedPet = normalPets[index];
                  const unlocked = index < collection.unlocked_slots;
                  if (ownedPet) {
                    const st = getPetStage(ownedPet.species, ownedPet.evolution_stage);
                    return (
                      <button key={index} type="button" className={`eh-pt-slot ${ownedPet.is_active ? 'eh-pt-cur' : ''}`}
                        aria-label={`${ownedPet.name},Lv.${ownedPet.level}${ownedPet.is_active ? ',当前伙伴' : ''}`}
                        onClick={() => openSpecies(ownedPet.species)}>
                        <Art image={st.image} stage={st} alt="" />
                        <span className="eh-pt-lv">Lv{ownedPet.level}</span>
                      </button>
                    );
                  }
                  if (unlocked) {
                    return <div key={index} className="eh-pt-slot eh-pt-empty" aria-label="空格,在下面挑一只领养">+</div>;
                  }
                  const need = collection.words_per_slot * (index);
                  return <div key={index} className="eh-pt-slot eh-pt-lock">{need ? <><span className="eh-num">{need}</span><br />词</> : '🔒'}</div>;
                })}
              </div>
              {collection.next_slot_words ? (
                <>
                  <div className="eh-t-sm eh-muted eh-mt-12">
                    已学 <span className="eh-num">{collection.learned_words.toLocaleString()}</span> 个不同单词 · 再学
                    {' '}<b className="eh-num">{Math.max(0, collection.next_slot_words - collection.learned_words).toLocaleString()}</b> 个开下一格
                  </div>
                  <div className="eh-bar eh-thin eh-mt-4"><i style={{ width: `${slotProgress}%` }} /></div>
                </>
              ) : (
                <div className="eh-t-sm eh-c-green eh-mt-12">{collection.max_slots} 个普通格都开了</div>
              )}
            </div>
            {/* 传说专属格：与上面 5 格完全分开，学词到门槛才开 */}
            <div className="eh-card eh-pad">
              <div className="eh-row eh-between">
                <h2 className="eh-h3">传说专属格</h2>
                <span className="eh-t-sm eh-muted"><span className="eh-num">{collection.legend_used_slots}/{collection.legend_max_slots}</span></span>
              </div>
              <div className="eh-pt-slots2 eh-mt-12">
                {Array.from({ length: collection.legend_max_slots }, (_, index) => {
                  const ownedPet = legendPets[index];
                  const unlocked = index < collection.legend_unlocked_slots;
                  const need = index === 0 ? collection.semi_legend_words : collection.legend_words;
                  if (ownedPet) {
                    const st = getPetStage(ownedPet.species, ownedPet.evolution_stage);
                    return (
                      <button key={index} type="button" className="eh-pt-slot" aria-label={`${ownedPet.name},Lv.${ownedPet.level}`} onClick={() => openSpecies(ownedPet.species)}>
                        <Art image={st.image} stage={st} alt="" />
                        <span className="eh-pt-lv">Lv{ownedPet.level}</span>
                      </button>
                    );
                  }
                  if (unlocked) return <div key={index} className="eh-pt-slot eh-pt-empty">开了,去挑一只传说</div>;
                  return (
                    <div key={index} className="eh-pt-slot">
                      <span><span className="eh-num">{need.toLocaleString()}</span> 词开<br />还差 <span className="eh-num">{Math.max(0, need - collection.learned_words).toLocaleString()}</span></span>
                    </div>
                  );
                })}
              </div>
              {collection.next_legend_slot_words ? (
                <>
                  <div className="eh-t-xs eh-muted eh-mt-8">
                    还差 {Math.max(0, collection.next_legend_slot_words - collection.learned_words).toLocaleString()} 词开启
                    {/* 按下一档阈值判断档位名。用已开格数判断会错:刚好 5000 词时已开 1 格、下一档是 8000,却会写成"还差 3000 词开启准传说" */}
                    {collection.next_legend_slot_words <= collection.semi_legend_words ? '准传说' : '顶级传说'} · 不占上面的普通格
                  </div>
                  <div className="eh-bar eh-thin eh-mt-4"><i style={{ width: `${legendProgress}%` }} /></div>
                </>
              ) : (
                <div className="eh-t-xs eh-c-green eh-mt-8">传说格都开了,去挑一只吧</div>
              )}
            </div>
          </aside>
        </div>
      </main>

      <EhSheet open={!!selected} onClose={closeSheet} label={selected?.label}>
        {selected && (
          <div className="eh-col eh-gap-12 eh-pt-sheet">
            <div className="eh-pt-chain5">
              {selected.stages.map((form, index) => (
                <div key={`${form.name}-${index}`} className={`eh-pt-st ${form.isGem ? 'eh-pt-gem' : ''}`}>
                  <div className="eh-pt-pic"><Art image={form.image} stage={form} alt="" /></div>
                  <span className="eh-pt-n">{form.name}</span>
                  <span className="eh-pt-lvl">Lv.{form.unlockLevel}</span>
                </div>
              ))}
            </div>
            <div className="eh-center">
              <div className="eh-row eh-wrap" style={{ justifyContent: 'center' }}>
                <h2 className="eh-h2">{selected.label}</h2>
                <TierBadge definition={selected} />
                <TypeChip type={selected.element} />
              </div>
              <p className="eh-t-sm eh-muted eh-pt-p eh-mt-4">{selected.description}</p>
            </div>
            <div className="eh-inset eh-t-sm eh-pt-facts">
              <span>必杀技: {selected.ultimate.emoji} {selected.ultimate.name}</span>
              <span>Lv.45 {selected.tier === 'normal' ? '晶耀进化' : '神话形态'}</span>
              {selected.tier !== 'normal' && (
                // 战力优势要写出来:攒 5000/8000 词换来的东西,得看得见它凭什么值这个价
                <span>伤害 +{tierPowerBonus(selected.id).damage} · 大招 +{tierPowerBonus(selected.id).ultimate} · 体力 +{tierPowerBonus(selected.id).hp}</span>
              )}
            </div>
            {selected.tier !== 'normal' && (
              <p className="eh-t-sm eh-pt-p">
                <b>收服条件: 累计学会 {legendWordsFor(selected).toLocaleString()} 个不同单词。</b>
                {meetsLegendWords(selected)
                  ? '你已经达成门槛,它占传说专属格,不挤占普通名额。'
                  : `你已学 ${collection.learned_words.toLocaleString()} 词,还差 ${(legendWordsFor(selected) - collection.learned_words).toLocaleString()} 词。传说伙伴只认真正背下来的单词量。`}
              </p>
            )}

            {selected.id === pet.species ? (
              <div className="eh-pt-one eh-ok">这是你当前的伙伴</div>
            ) : ownedSelected ? (
              <>
                <div className="eh-t-sm eh-muted eh-center">已培养到 Lv.{ownedSelected.level} · {ownedSelected.evolution_stage_name},换过去不会丢进度</div>
                {switchMutation.isError && <p className="eh-pt-err" role="alert">没换成: {getErrorMessage(switchMutation.error, '再试一次')}</p>}
                <button type="button" className="eh-btn eh-btn-primary eh-lg eh-block" disabled={switchMutation.isPending} onClick={() => switchMutation.mutate(ownedSelected.id)}>
                  {switchMutation.isPending ? '正在换…' : '换成当前伙伴'}
                </button>
              </>
            ) : !canAdoptSpecies(selected) ? (
              <div className="eh-inset eh-t-sm eh-center eh-pt-locknote">
                🔒 {selected.tier !== 'normal'
                  ? (!meetsLegendWords(selected)
                      ? `再学 ${(legendWordsFor(selected) - collection.learned_words).toLocaleString()} 个不同单词,它就会现身`
                      : collection.legend_used_slots >= collection.legend_max_slots
                        ? `传说队伍已满,最多可以有 ${collection.legend_max_slots} 只传说伙伴`
                        : `下一个传说格要累计学 ${collection.next_legend_slot_words?.toLocaleString()} 个不同单词`)
                  : collection.used_slots >= collection.max_slots
                    ? `普通队伍已满,最多可以有 ${collection.max_slots} 只`
                    : `下一个格子要累计学 ${collection.next_slot_words?.toLocaleString()} 个不同单词`}
              </div>
            ) : confirming ? (
              <>
                <div className="eh-t-sm eh-muted">新伙伴从 Lv.1 {selected.stages[0].name}开始养;别的伙伴的等级、进化都会留着。</div>
                <label className="eh-t-sm eh-pt-label" htmlFor="pt-newname">新伙伴的名字</label>
                <input id="pt-newname" className="eh-field" value={newName} maxLength={50} autoFocus
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing && newName.trim() && !adoptMutation.isPending) {
                      adoptMutation.mutate({ species: selected.id, name: newName.trim() });
                    }
                  }} />
                {adoptMutation.isError && <p className="eh-pt-err" role="alert">没领养成: {getErrorMessage(adoptMutation.error, '再试一次')}</p>}
                <div className="eh-row">
                  <button type="button" className="eh-btn eh-btn-ghost eh-grow" onClick={() => setConfirming(false)}>先不领</button>
                  <button type="button" className="eh-btn eh-btn-primary eh-grow" disabled={!newName.trim() || adoptMutation.isPending}
                    onClick={() => adoptMutation.mutate({ species: selected.id, name: newName.trim() })}>
                    {adoptMutation.isPending ? '正在领养…' : '确认领养'}
                  </button>
                </div>
              </>
            ) : (
              <button type="button" className="eh-btn eh-btn-primary eh-lg eh-block" onClick={() => setConfirming(true)}>领养到我的队伍</button>
            )}
          </div>
        )}
      </EhSheet>
    </div>
  );
}

// ========== 养成界面 ==========
function NurtureView({
  pet,
  collection,
  onShowLeaderboard,
  onShowCatalog,
}: {
  pet: Pet;
  collection?: PetCollection;
  onShowLeaderboard: () => void;
  onShowCatalog: () => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [feedMsg, setFeedMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [battleMsg, setBattleMsg] = useState('');
  const [hearts, setHearts] = useState(0);
  const [petTaps, setPetTaps] = useState(0);
  const [evolutionReveal, setEvolutionReveal] = useState<{ from: PetStage; to: PetStage } | null>(null);

  useEffect(() => {
    if (!feedMsg) return;
    const t = window.setTimeout(() => setFeedMsg(null), 3500);
    return () => window.clearTimeout(t);
  }, [feedMsg]);
  useEffect(() => {
    if (!battleMsg) return;
    const t = window.setTimeout(() => setBattleMsg(''), 4000);
    return () => window.clearTimeout(t);
  }, [battleMsg]);

  const feedMutation = useMutation({
    mutationFn: feedPet,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['myPet'] });
      queryClient.invalidateQueries({ queryKey: ['petEvents'] });
      setFeedMsg({ ok: true, text: data.message });
      if (data.evolved && data.new_stage !== null) {
        setEvolutionReveal({
          from: getPetStage(pet.species, pet.evolution_stage),
          to: getPetStage(pet.species, data.new_stage),
        });
      }
    },
    onError: (err: unknown) => {
      setFeedMsg({ ok: false, text: getErrorMessage(err, '没喂成,再试一次') });
    },
  });

  // 今天还能打几场对战(规则在后端 services/battle_tickets);回到这页就重取
  const { data: tickets } = useQuery<BattleTickets>({
    queryKey: BATTLE_TICKETS_QUERY_KEY,
    queryFn: getBattleTickets,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
  const ticketBlock = ticketBlockReason(tickets);

  // 闯关打到第几关了。顶上那个对战按钮直接进「下一关」(一下就开打,和以前一样快);
  // 取不到(老后端)就还是随手配一场练习赛
  const { data: trial } = useQuery<TrialOverview>({
    queryKey: TRIAL_QUERY_KEY,
    queryFn: getTrial,
    retry: false,
    refetchOnMount: 'always',
  });

  const quickMatchMutation = useMutation({
    mutationFn: () => (trial ? startTrialStage(trial.next_stage) : quickMatchBattle()),
    onSuccess: (battle) => {
      // 使用window.location直接跳转，确保刷新
      window.location.href = `/student/pet/battle/${battle.id}`;
    },
    onError: (err: unknown) => {
      // detail 可能是对象({code, message}: 没有对战场数了),不能直接塞进页面
      setBattleMsg(getErrorMessage(err, '没进场,稍后再试'));
      queryClient.invalidateQueries({ queryKey: BATTLE_TICKETS_QUERY_KEY });
      // 页面缓存的宠物状态可能已过期（比如刚在别处输了对战被标记受伤），刷新让受伤提示出现
      queryClient.invalidateQueries({ queryKey: ['myPet'] });
    },
  });

  const handleQuickBattle = () => {
    // 受伤时后端必拒（400），不发注定失败的请求，直接带去恢复训练
    if (pet.is_injured) {
      navigate('/student/pet/heal');
      return;
    }
    // 今天没场数了: 不发注定被拒的请求,直接说原因(下面那张卡写着怎么再拿)
    if (ticketBlock) {
      setBattleMsg(ticketBlock);
      return;
    }
    if (!quickMatchMutation.isPending) quickMatchMutation.mutate();
  };

  const { data: events } = useQuery<PetEvent[]>({
    queryKey: ['petEvents'],
    queryFn: getPetEvents,
  });

  const definition = getPetDefinition(pet.species);
  const petImage = getPetStageImage(pet.species, pet.evolution_stage);
  const currentStage = getPetStage(pet.species, pet.evolution_stage);
  const nextStage = getNextPetStage(pet.species, pet.evolution_stage);
  const mood = getPetMood(pet.species, pet.happiness, pet.hunger);
  const stageStartLevel = currentStage.unlockLevel;
  const evolutionProgress = nextStage
    ? Math.min(100, Math.max(0, ((pet.level - stageStartLevel) / (nextStage.unlockLevel - stageStartLevel)) * 100))
    : 100;

  const xpRemaining = Math.max(0, pet.xp_to_next_level - pet.experience);
  // 宠物最大HP（与后端 calculate_max_hp 一致，含传说的稀有度加成）
  const maxHp = getPetMaxHp(pet.level, pet.evolution_stage, pet.species);
  // 每题回血 = 最大HP的10%（至少5），与后端 heal_amount_for 一致
  const healPerQuestion = Math.max(5, Math.round(maxHp * 0.1));
  const hp = pet.current_hp ?? maxHp;
  const healQuestions = Math.max(0, Math.ceil((maxHp * 0.8 - hp) / healPerQuestion));
  const foodShort = Math.max(0, FEED_COST - pet.food_balance);

  const handlePetTap = () => {
    setPetTaps((n) => n + 1);
    setHearts((n) => n + 1);
  };

  const battleIco = pet.is_injured ? '+' : trial ? String(trial.next_stage) : 'VS';
  const battleText = pet.is_injured ? '去治疗' : quickMatchMutation.isPending ? '正在进场…' : trial ? `闯第 ${trial.next_stage} 关` : '练习赛';

  return (
    <div className="eh-root eh-app">
      <EhTopbar
        title="我的宠物"
        // 直接回乐园,不用 goBack: 本页会跳去「对战大厅」「治疗」,从那些子页回来后历史栈里多了条目,
        // 退一步只会退回子页 —— 这个按钮的语义是回乐园,就明确跳过去
        back={() => navigate('/student/play')}
        lined
        right={<span className="eh-pt-food" aria-label={`粮食 ${pet.food_balance}`}><span className="eh-c-orange">粮</span><span className="eh-num">{pet.food_balance}</span></span>}
      />
      {battleMsg && (
        <div className="eh-pt-msg" role="status">
          <div className="eh-card eh-pad eh-t-sm eh-pt-msg-in">{battleMsg}</div>
        </div>
      )}
      <main className="eh-page">
        <div className="eh-split">
          <section className="eh-col eh-gap-16">
            <div className="eh-pt-quick">
              <button type="button" className={`eh-pt-q eh-pt-main ${pet.is_injured ? 'eh-pt-heal' : ''}`} onClick={handleQuickBattle} disabled={quickMatchMutation.isPending}>
                <span className="eh-pt-q-ico" aria-hidden>{battleIco}</span><span className="eh-pt-q-t">{battleText}</span>
              </button>
              <button type="button" className="eh-pt-q" onClick={() => navigate('/student/pet/battle-hall')}>
                <span className="eh-pt-q-ico" aria-hidden>VS</span><span className="eh-pt-q-t">对战大厅</span>
              </button>
              <button type="button" className="eh-pt-q" onClick={onShowCatalog}>
                <span className="eh-pt-q-ico" aria-hidden>{collection ? `${collection.used_slots}/${collection.max_slots}` : '★'}</span><span className="eh-pt-q-t">队伍图鉴</span>
              </button>
              <button type="button" className="eh-pt-q" onClick={onShowLeaderboard}>
                <span className="eh-pt-q-ico" aria-hidden>🏆</span><span className="eh-pt-q-t">排行</span>
              </button>
            </div>

            {pet.is_injured && (
              <div className="eh-card eh-pad eh-row eh-wrap eh-gap-12 eh-pt-hurtcard">
                <img className="eh-pt-legendart" src="/eh/art/pl-pet-hurt.webp" alt="" />
                <div className="eh-grow">
                  <div className="eh-h3">{pet.name}在恢复体力</div>
                  <div className="eh-t-sm eh-muted">
                    体力 <span className="eh-num">{pet.current_hp || 0}</span> / {maxHp} · 每答对 1 题回 {healPerQuestion},不答也会慢慢自己好
                  </div>
                </div>
                <button type="button" className="eh-btn eh-btn-primary" onClick={() => navigate('/student/pet/heal')}>
                  开始恢复训练{healQuestions > 0 ? ` · 约 ${healQuestions} 题` : ''}
                </button>
              </div>
            )}

            {/* 今天还能打几场对战: 一行,点开看怎么再拿(平台关了这条规则时不显示) */}
            {tickets?.enabled && <BattleTicketsCard tickets={tickets} compact />}

            <div className="eh-card eh-pt-petcard">
              <button type="button" className={`eh-pt-stage eh-pt-tap ${pet.is_injured ? 'eh-pt-hurt' : ''}`} onClick={handlePetTap} aria-label={`摸摸${pet.name}`}>
                {petTaps > 0 && <span className="eh-pt-pat">已摸头 {petTaps} 次</span>}
                <div className={`eh-pt-stage-art eh-pt-bob ${petImage ? '' : 'eh-pt-eggwrap'}`}>
                  {petImage ? <Art image={petImage} stage={currentStage} alt={pet.name} eager /> : <span className="eh-pt-egg eh-pt-egg-lg" role="img" aria-label={`${pet.name}(还是一颗蛋)`} />}
                </div>
                {hearts > 0 && <span key={hearts} className="eh-pt-heart" aria-hidden>❤️</span>}
              </button>
              <div className="eh-row eh-wrap eh-mt-12" style={{ justifyContent: 'center' }}>
                <h1 className="eh-h1">{pet.name}</h1>
                <span className="eh-chip eh-orange">Lv.{pet.level}</span>
                <span className="eh-chip eh-sky">{currentStage.name}</span>
              </div>
              <div className="eh-t-sm eh-muted eh-mt-4">{mood.emoji} {mood.text}</div>
            </div>

            {/* 传说伙伴入口。放在养成页首屏而不是只留在图鉴里：
                孩子得先知道"有麒麟应龙这回事、门槛是学词"，这个门槛才会变成学习动力。 */}
            <button type="button" className="eh-card eh-pad eh-tap eh-pt-legend-row" onClick={onShowCatalog}>
              <span className="eh-pt-faces" aria-hidden>
                {LEGENDARY_SPECIES.slice(0, 3).map((d) => <img key={d.id} src={d.stages[1].image!} alt="" loading="lazy" decoding="async" />)}
              </span>
              <span className="eh-grow">
                <span className="eh-h3 eh-pt-block">传说伙伴 · 麒麟 / 应龙等 {LEGENDARY_SPECIES.length} 只</span>
                <span className="eh-t-sm eh-muted eh-pt-block">
                  {collection ? legendGoalText(collection) : `累计学 ${SEMI_LEGEND_WORDS.toLocaleString()} 个单词现身白泽和朱雀,${LEGEND_WORDS.toLocaleString()} 个才能收服麒麟和应龙`}
                </span>
              </span>
              <EhIcon name="chevron" />
            </button>
          </section>

          <aside className="eh-side eh-col eh-gap-16">
            <div className="eh-card eh-pad">
              <h2 className="eh-h3">状态</h2>
              <div className="eh-mt-12">
                <StatRow label="心情" value={pet.happiness} max={100} tone="eh-yellow" />
                <StatRow label="饱食度" value={pet.hunger} max={100} tone="" />
                <StatRow label="体力" value={hp} max={maxHp} tone={pet.is_injured ? 'eh-pt-coral' : 'eh-green'} text={`${hp}/${maxHp}`} />
                <StatRow label="经验" value={pet.experience} max={pet.xp_to_next_level} tone="eh-sky" text={`${pet.experience}/${pet.xp_to_next_level}`} />
              </div>
              <div className="eh-t-xs eh-muted eh-mt-8">
                再拿 <b className="eh-num">{xpRemaining}</b> 经验升到 Lv.{pet.level + 1} · 每学 10 个词、正确率高都长经验,坚持学习心情好
              </div>
              <button type="button" className="eh-btn eh-btn-primary eh-block eh-mt-12" disabled={feedMutation.isPending || foodShort > 0} onClick={() => feedMutation.mutate()}>
                {feedMutation.isPending ? '正在喂…' : foodShort > 0 ? `喂一顿(要 ${FEED_COST} 粮,还差 ${foodShort} 粮)` : `喂一顿(用 ${FEED_COST} 粮)`}
              </button>
              <div className="eh-t-xs eh-muted eh-center eh-mt-4">做完一组练习能拿粮</div>
              {feedMsg && <div className={`eh-pt-one eh-mt-8 ${feedMsg.ok ? 'eh-ok' : 'eh-no'}`} role="status">{feedMsg.text}</div>}
            </div>

            <div className="eh-card eh-pad">
              <div className="eh-row eh-between">
                <h2 className="eh-h3">长大的路</h2>
                <span className="eh-t-sm eh-muted">第 <span className="eh-num">{pet.evolution_stage + 1}</span> / 5 阶段</span>
              </div>
              <div className="eh-pt-road eh-mt-12">
                {definition.stages.map((form, index) => {
                  const state = index === pet.evolution_stage ? 'now' : index < pet.evolution_stage ? 'done' : 'lock';
                  return (
                    <div key={`${form.name}-${index}`} className={`eh-pt-st eh-pt-${state} ${form.isGem ? 'eh-pt-gem' : ''}`}>
                      <div className="eh-pt-pic">
                        <Art image={form.image} stage={form} alt="" />
                      </div>
                      <span className="eh-pt-n">{state === 'lock' ? `Lv.${form.unlockLevel}` : form.name}</span>
                    </div>
                  );
                })}
              </div>
              <div className="eh-t-sm eh-muted eh-mt-8">
                {nextStage ? <>下一个样子「{nextStage.name}」· 还差 <b className="eh-num">{Math.max(0, nextStage.unlockLevel - pet.level)}</b> 级</> : '已经是最后的样子了'}
              </div>
              <div className="eh-bar eh-thin eh-mt-4"><i style={{ width: `${evolutionProgress}%` }} /></div>
            </div>

            {events && events.length > 0 && (
              <div className="eh-card eh-pad">
                <h2 className="eh-h3">最近</h2>
                <div className="eh-pt-evlist eh-mt-4">
                  {events.slice(0, 15).map((ev) => (
                    <div key={ev.id} className="eh-pt-ev">
                      <time>{eventTime(ev.created_at)}</time>
                      <span>{friendlyPetEvent(ev.detail, ev.event_type)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </aside>
        </div>
      </main>

      <EhSheet open={!!evolutionReveal} onClose={() => setEvolutionReveal(null)} label="进化成功">
        {evolutionReveal && (
          <div className="eh-pt-evo eh-col eh-gap-12">
            <img className="eh-pt-evoart" src="/eh/art/ms-evolve.webp" alt="" />
            <h2 className="eh-h1">进化成功</h2>
            <p className="eh-t-sm eh-muted eh-pt-p">{pet.name} 长成了新的样子</p>
            <div className="eh-pt-chain">
              <div className="eh-pt-from eh-pt-shadowed"><Art image={evolutionReveal.from.image} stage={evolutionReveal.from} alt={evolutionReveal.from.name} /></div>
              <span className="eh-pt-ar" aria-hidden>→</span>
              <div className="eh-pt-pop eh-pt-shadowed"><Art image={evolutionReveal.to.image} stage={evolutionReveal.to} alt={evolutionReveal.to.name} /></div>
            </div>
            <div className="eh-row" style={{ justifyContent: 'center' }}>
              <span className="eh-t-sm eh-muted">{evolutionReveal.from.name}</span>
              <span aria-hidden>→</span>
              <b className="eh-c-orange">{evolutionReveal.to.name}</b>
            </div>
            <button type="button" className="eh-btn eh-btn-primary eh-lg eh-block" onClick={() => setEvolutionReveal(null)}>开始新阶段</button>
          </div>
        )}
      </EhSheet>
    </div>
  );
}

// ========== 排行榜界面 ==========
function LeaderboardView({ pet, onBack }: { pet: Pet; onBack: () => void }) {
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['petLeaderboard'],
    queryFn: getPetLeaderboard,
  });
  const entries = data?.entries ?? [];
  const myRank = data?.my_rank ?? null;
  const meInList = myRank !== null && entries.some((e) => e.rank === myRank);
  const above = myRank && myRank > 1 ? entries.find((e) => e.rank === myRank - 1) : undefined;
  const xpRemaining = Math.max(0, pet.xp_to_next_level - pet.experience);

  // 只写自己的名字;别人只显示宠物和等级,不公开点名(新设计的规矩)
  const myLine = (
    <>
      Lv.{pet.level} · 再拿 {xpRemaining} 经验升 Lv.{pet.level + 1}
      {above && above.level > pet.level ? `,离第 ${above.rank} 名还差 ${above.level - pet.level} 级` : ''}
    </>
  );

  return (
    <div className="eh-root eh-app">
      <EhTopbar title="宠物排行" sub="按进化阶段和等级 · 前 50 名" back={onBack} lined />
      <main className="eh-page">
        {isLoading ? (
          <section className="eh-card eh-pt-ranklist" aria-busy="true">
            {[0, 1, 2, 3, 4].map((i) => <div key={i} className="eh-pt-rank"><div className="eh-skel" style={{ width: '100%', height: 44 }} /></div>)}
          </section>
        ) : isError ? (
          <section className="eh-card eh-pt-ranklist">
            <EhState kind="error" title="排行没取到" desc={<>{getErrorMessage(error, '没连上服务器')}。你的宠物都还在,再试一次就好。</>}
              action={<button type="button" className="eh-btn eh-btn-primary" disabled={isFetching} onClick={() => void refetch()}>{isFetching ? '正在取…' : '再试一次'}</button>} />
          </section>
        ) : entries.length === 0 ? (
          <section className="eh-card eh-pt-ranklist">
            <EhState kind="empty" art="/eh/art/em-rank.webp" title="还没有宠物上榜" desc="大家领养了伙伴以后,这里就会排出来。" />
          </section>
        ) : (
          <>
            {myRank && (
              <p className="eh-t-sm eh-muted eh-pt-ranktip">你排在第 <b className="eh-num eh-c-orange">{myRank}</b> 名 · 多背单词、做完练习,伙伴就长得快</p>
            )}
            <section className="eh-card eh-pt-ranklist">
              {entries.map((entry) => {
                const isMe = entry.rank === myRank;
                const img = getPetImage(entry.species, entry.evolution_stage);
                return (
                  <div key={entry.rank} className={`eh-pt-rank ${isMe ? 'eh-pt-me' : ''}`}>
                    <span className={`eh-pt-no ${entry.rank <= 3 ? 'eh-pt-top3' : ''}`}>{entry.rank}</span>
                    {img ? <img src={img} alt="" loading="lazy" decoding="async" /> : <span className="eh-pt-noimg" aria-hidden>🥚</span>}
                    <div className="eh-grow">
                      <div className="eh-h3 eh-trunc">{isMe ? `我的${entry.pet_name}` : entry.pet_name}</div>
                      <div className="eh-t-sm eh-muted eh-trunc">
                        {isMe ? myLine : <>同学的伙伴 · Lv.{entry.level} · {entry.evolution_stage_name}</>}
                      </div>
                    </div>
                  </div>
                );
              })}
              {myRank && !meInList && (
                <div className="eh-pt-rank eh-pt-me">
                  <span className="eh-pt-no">{myRank}</span>
                  <img src={getPetImage(pet.species, pet.evolution_stage) || ''} alt="" />
                  <div className="eh-grow">
                    <div className="eh-h3 eh-trunc">我的{pet.name}</div>
                    <div className="eh-t-sm eh-muted eh-trunc">{myLine}</div>
                  </div>
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}

// ========== 主页面 ==========
type View = 'nurture' | 'catalog' | 'rank';

export default function PetPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const raw = searchParams.get('view');
  const view: View = raw === 'catalog' ? 'catalog' : raw === 'rank' ? 'rank' : 'nurture';
  // 图鉴 / 排行是这一页里的「下一层」: 进去 push 一条历史,返回就回到养成页;直接打开 ?view= 的没有上一页,回 /student/pet
  const backToNurture = useGoBack('/student/pet');
  const openView = (v: Exclude<View, 'nurture'>) => navigate({ search: `?view=${v === 'rank' ? 'rank' : 'catalog'}` });

  const { data: pet, isLoading, isError, error, refetch, isFetching } = useQuery<Pet | null>({
    queryKey: ['myPet'],
    queryFn: getMyPet,
    retry: false,
  });
  const { data: collection, isLoading: isCollectionLoading, isError: collectionError, refetch: refetchCollection } = useQuery<PetCollection>({
    queryKey: ['petCollection'],
    queryFn: getPetCollection,
    retry: false,
  });

  const queryClient = useQueryClient();
  const loadingUi = useMemo(() => (
    <div className="eh-root eh-app">
      <EhTopbar title="我的宠物" back="/student/play" lined />
      <main className="eh-page" aria-busy="true" aria-label="正在找你的伙伴">
        <div className="eh-split">
          <section className="eh-col eh-gap-16">
            <div className="eh-skel" style={{ height: 72 }} />
            <div className="eh-skel" style={{ height: 320 }} />
          </section>
          <aside className="eh-side eh-col eh-gap-16">
            <div className="eh-skel" style={{ height: 220 }} />
            <div className="eh-skel" style={{ height: 160 }} />
          </aside>
        </div>
      </main>
    </div>
  ), []);

  if (isLoading || isCollectionLoading) return loadingUi;

  // ⚠️ 宠物没取到(断网 / 5xx)和「还没有宠物」(404 → null)是两回事: 原来出错也显示领养页,孩子以为宠物没了
  if (isError) {
    return (
      <div className="eh-root eh-app">
        <EhTopbar title="我的宠物" back="/student/play" lined />
        <main className="eh-page">
          <section className="eh-card eh-pad-lg">
            <EhState kind="error" title="宠物没找到"
              desc={<>{getErrorMessage(error, '没连上服务器')}。你的伙伴还在,再试一次就好。</>}
              action={<button type="button" className="eh-btn eh-btn-primary" disabled={isFetching} onClick={() => { void refetch(); void refetchCollection(); }}>{isFetching ? '正在找…' : '再试一次'}</button>} />
          </section>
        </main>
      </div>
    );
  }

  if (!pet && collection && collection.recovery_words_remaining > 0) {
    return <PetRecoveryView collection={collection} />;
  }

  if (!pet) {
    return <AdoptView onAdopted={() => {
      queryClient.invalidateQueries({ queryKey: ['myPet'] });
      queryClient.invalidateQueries({ queryKey: ['petCollection'] });
    }} />;
  }

  if (view === 'rank') {
    return <LeaderboardView pet={pet} onBack={backToNurture} />;
  }

  if (view === 'catalog') {
    if (collection) {
      return <CatalogView pet={pet} collection={collection} onBack={backToNurture} onSwitched={backToNurture} />;
    }
    return (
      <div className="eh-root eh-app">
        <EhTopbar title="伙伴图鉴" back={backToNurture} lined />
        <main className="eh-page">
          <section className="eh-card eh-pad-lg">
            <EhState kind="error" title="队伍和图鉴没取到"
              desc={collectionError ? '网络不太好,没连上服务器。你的伙伴都还在,再试一次就好。' : '再试一次就好。'}
              action={<button type="button" className="eh-btn eh-btn-primary" onClick={() => void refetchCollection()}>再试一次</button>} />
          </section>
        </main>
      </div>
    );
  }

  return (
    <NurtureView
      pet={pet}
      collection={collection}
      onShowLeaderboard={() => openView('rank')}
      onShowCatalog={() => openView('catalog')}
    />
  );
}
