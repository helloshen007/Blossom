import type {
  CameraPresetId,
  MineralThemeId,
  PetalDirection,
  PetalTarget,
  ReassembleStyle,
} from '../types/blossom';
import type { VoiceCandidate } from './voiceEngine';

/** 六大正交原子能力 + 系统级控制（V3 $0 纯本地自然语义 NLU 统一目标 Schema） */
export type AtomicAction =
  | { domain: 'aperture'; op: 'set'; value: number }
  | { domain: 'aperture'; op: 'delta'; delta: number }
  | { domain: 'aperture'; op: 'auto'; enabled: boolean }
  | { domain: 'aperture'; op: 'dance'; enabled: boolean }
  | { domain: 'kinetics'; op: 'spin'; vel: number }
  | { domain: 'kinetics'; op: 'stop_spin' }
  | { domain: 'kinetics'; op: 'speed_factor'; factor: number }
  | { domain: 'kinetics'; op: 'speed_set'; scale: number }
  | { domain: 'kinetics'; op: 'freeze' }
  | { domain: 'assembly'; op: 'blueprint' }
  | { domain: 'assembly'; op: 'disassemble'; target?: PetalTarget | 'deictic' }
  | { domain: 'assembly'; op: 'reassemble'; target?: PetalTarget | 'deictic'; style: ReassembleStyle }
  | { domain: 'petal'; op: 'select'; target: PetalTarget | 'deictic' }
  | { domain: 'petal'; op: 'fly'; direction: PetalDirection; target?: PetalTarget | 'deictic'; step?: number }
  | { domain: 'petal'; op: 'orbit'; target?: PetalTarget | 'deictic' }
  | { domain: 'petal'; op: 'hover'; target?: PetalTarget | 'deictic' }
  | { domain: 'petal'; op: 'inspect'; target?: PetalTarget | 'deictic'; flip?: boolean }
  | { domain: 'optics'; op: 'theme'; theme: MineralThemeId }
  | { domain: 'optics'; op: 'theme_next' }
  | { domain: 'optics'; op: 'cutaway'; enabled: boolean }
  | { domain: 'optics'; op: 'sound'; enabled: boolean }
  | { domain: 'optics'; op: 'pure_view'; enabled: boolean }
  | { domain: 'camera'; op: 'preset'; preset: CameraPresetId }
  | { domain: 'camera'; op: 'follow_petal'; target?: PetalTarget | 'deictic' | null }
  | { domain: 'camera'; op: 'orbit_mode'; enabled: boolean }
  | { domain: 'camera'; op: 'reset' }
  | { domain: 'system'; op: 'undo' }
  | { domain: 'system'; op: 'replay_intro' }
  | { domain: 'system'; op: 'enter_sandbox' }
  | { domain: 'system'; op: 'open_gift_card' };

export interface ParsedVoiceUtterance {
  actions: AtomicAction[];
  /** 用于 UI 轻胶囊回显的直白中文动作摘要 */
  label: string;
  /** 规范化去重键 */
  canonicalKey: string;
  /** 仅急停类口令允许在 interim 阶段即刻触发，其余必须等 isFinal 防止误执行 */
  isUrgent: boolean;
  /** 纯本地 NLU 语义解析耗时（ms，目标 < 2ms） */
  parseMs: number;
  /** 内部综合匹配分（用于多候选联合评选） */
  score: number;
  /** 实际命中的候选原文 */
  matchedText: string;
}

const DOMAIN_ORDER: Record<AtomicAction['domain'], number> = {
  system: 0,
  assembly: 1,
  optics: 2,
  aperture: 3,
  petal: 4,
  kinetics: 5,
  camera: 6,
};

const CN_DIGIT_MAP: Record<string, number> = {
  零: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

export function normalizeVoiceText(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s\u3000]+/g, ' ')
    .replace(/[“”"'《》【】（）()·~～]/g, '');
}

/**
 * 上下文感知的中文 ASR 同音词纠错层：
 * - 仅在匹配机械花/控制语境时纠错，避免无条件替换正常对话中的词语
 */
export function correctAsrHomophones(normalized: string): string {
  let text = normalized;

  // 1. 高特异同音词（仅在机械/观察/切换上下文或独立短语中替换）
  text = text.replace(
    /(看|切到|切|对准|放大看|微距|展示|转向)\s*(琴宗|情宗|情重|青铜|轻重|禽纵|请纵|秦宗|倾纵|清纵)/g,
    '$1擒纵',
  );
  if (/^(琴宗|情宗|情重|禽纵|请纵|秦宗|倾纵)$/.test(text)) {
    text = '擒纵';
  }

  text = text.replace(/(工程|打开|开启|展示|看)?\s*(包扎|爆渣|报扎|抱扎|暴扎|暴炸)(图)?/g, (_, p1, _p2, p3) =>
    p1 || p3 ? `${p1 ?? ''}爆炸${p3 ?? ''}` : '爆炸图',
  );

  text = text.replace(/(看|切到|放大|展示|行星)?\s*(此轮|尺轮|吃轮|池轮|持轮)/g, '$1齿轮');
  text = text.replace(/(看|切到|放大|展示|驱动)?\s*(丝杆|丝港|四杠|死杠|私杠|思杠)/g, '$1丝杠');
  text = text.replace(/(看|切到|放大|展示)?\s*(液呀|夜压|叶压|业压)(杆|连杆)?/g, '$1液压$3');

  // 主题色上下文纠错（避免误改普通“幸运”）
  text = text.replace(
    /(换成|换个|换|切到|切|变|改成|主题|颜色|配色)\s*(幸运|兴云|新云)(粉|色|主题)?/g,
    '$1星云$3',
  );
  text = text.replace(/(幸运|兴云|新云)(粉|玫瑰|主题|配色)/g, '星云$2');
  text = text.replace(/(胡破|虎魄|护坡|护薄|琥破|胡珀)(金|色|主题)?/g, '琥珀$2');

  // 动作与部件同音纠错
  text = text.replace(/(拆街|才解|猜解|拆姐|差解)/g, '拆解');
  text = text.replace(/(花办|化班|划办|花班|发瓣|花半)/g, '花瓣');
  text = text.replace(/(序列|依次|全部|把花|重新|自动)?\s*(和体|核体|河体|盒体)/g, '$1合体');
  text = text.replace(/(打开|开启|关闭|关掉|看)?\s*(透事|偷视|投视)/g, '$1透视');
  text = text.replace(/(全部|花瓣|把花)?\s*(散凯|三开)/g, '$1散开');
  text = text.replace(/(全部|一键|把花)?\s*(复元|负原|副原)/g, '$1复原');
  text = text.replace(/(开始|开启|打开|关闭|停止|退出)?\s*(绿动|滤动|率动)/g, '$1律动');
  text = text.replace(/(开始|开启|停止|退出|关闭)?\s*(午动|五动|武动)/g, '$1舞动');

  return text;
}

/** 解析 1..18 的阿拉伯数字或中文数字 */
function parseCnOrArabicInt(token: string): number | null {
  if (/^\d+$/.test(token)) {
    const n = Number.parseInt(token, 10);
    return Number.isFinite(n) ? n : null;
  }
  if (token === '十') return 10;
  if (token.startsWith('十') && token.length === 2) {
    const ones = CN_DIGIT_MAP[token[1]];
    return ones !== undefined ? 10 + ones : null;
  }
  if (token.length === 2 && token[1] === '十') {
    const tens = CN_DIGIT_MAP[token[0]];
    return tens !== undefined ? tens * 10 : null;
  }
  if (token.length === 3 && token[1] === '十') {
    const tens = CN_DIGIT_MAP[token[0]];
    const ones = CN_DIGIT_MAP[token[2]];
    return tens !== undefined && ones !== undefined ? tens * 10 + ones : null;
  }
  if (token.length === 1 && CN_DIGIT_MAP[token] !== undefined) {
    return CN_DIGIT_MAP[token];
  }
  return null;
}

export function extractPetalTarget(text: string): PetalTarget | 'deictic' | undefined {
  if (/(全部|所有|全瓣|(?<!第)十八瓣|(?<!第)18瓣|整朵|every\s*petal|all\s*petals?)/.test(text)) {
    return 'all';
  }

  const patterns = [
    /(?:第\s*)?(\d{1,2}|十[一二三四五六七八]?|[一二两三四五六七八九])\s*(?:号|片|瓣|枚|个)?\s*(?:花瓣|晶瓣|瓣)/,
    /(?:花瓣|晶瓣|petal)\s*(?:第|#)?\s*(\d{1,2}|十[一二三四五六七八]?|[一二两三四五六七八九])/,
    /(?:第)\s*(\d{1,2}|十[一二三四五六七八]?|[一二两三四五六七八九])\s*(?:号|片|枚)/,
    /(\d{1,2}|十[一二三四五六七八]?|[一二两三四五六七八九])\s*号/,
  ];

  for (const re of patterns) {
    const m = text.match(re);
    if (m && m[1]) {
      const n = parseCnOrArabicInt(m[1]);
      if (n !== null && n >= 1 && n <= 18) {
        return n - 1;
      }
    }
  }

  if (/(这片|这一片|这瓣|这一瓣|这个花瓣|这个|它|那片|那瓣|刚才那片|当前这片|前面那片|this\s*petal|this\s*one|it)/.test(text)) {
    return 'deictic';
  }

  return undefined;
}

export function formatPetalTargetLabel(target: PetalTarget | 'deictic' | null | undefined): string {
  if (target === 'all') return '全部花瓣';
  if (target === 'deictic') return '当前花瓣';
  if (typeof target === 'number' && Number.isFinite(target)) {
    return `${Math.max(0, Math.min(17, Math.floor(target))) + 1}号花瓣`;
  }
  return '目标花瓣';
}

function extractDegreeScale(text: string): number {
  if (/(一点|一点点|稍微|微微|轻轻|略微|小幅|a\s*bit|slightly)/.test(text)) return 0.55;
  if (/(大幅|很多|很远|远一点|高一点|猛|使劲|a\s*lot|far)/.test(text)) return 1.55;
  return 1.0;
}

function extractAperturePercent(text: string): number | null {
  const pctMatch = text.match(/(?:百分之\s*(\d{1,3}|[一二两三四五六七八九十]+)|(\d{1,3})\s*%)/);
  if (pctMatch) {
    const raw = pctMatch[1] ?? pctMatch[2];
    const n = parseCnOrArabicInt(raw);
    if (n !== null) return Math.max(0, Math.min(1, n / 100));
  }
  const chengMatch = text.match(/([一二两三四五六七八九]|\d)\s*成/);
  if (chengMatch) {
    const n = parseCnOrArabicInt(chengMatch[1]);
    if (n !== null && n >= 0 && n <= 10) return n / 10;
  }
  if (/(一半|半开|半绽|half)/.test(text)) return 0.5;
  return null;
}

function extractSpeedMultiplier(text: string): number | null {
  const m = text.match(/(\d+(?:\.\d+)?|[一二两三])\s*倍/);
  if (!m) return null;
  const raw = m[1];
  const n = /^\d/.test(raw) ? Number.parseFloat(raw) : parseCnOrArabicInt(raw);
  if (n !== null && Number.isFinite(n) && n > 0) {
    return Math.max(0.25, Math.min(3.0, n));
  }
  return null;
}

function splitNaturalClauses(text: string): string[] {
  const rawParts = text
    .split(/(?:[，,、。；;!！?？]+|然后|接着|顺便|顺带|同时|并且|而且|以及|还有|\band\b|\bthen\b)/)
    .map((s) => s.trim())
    .filter(Boolean);

  const expanded: string[] = [];
  for (const part of rawParts) {
    const zaiIdx = part.indexOf('再');
    if (zaiIdx >= 3 && !/再(?:快|慢|开|合|大|小|高|低|远|近|吹)/.test(part.slice(zaiIdx))) {
      expanded.push(part.slice(0, zaiIdx).trim());
      expanded.push(part.slice(zaiIdx + 1).trim());
    } else {
      expanded.push(part);
    }
  }
  return expanded.filter(Boolean);
}

function parseDirection(text: string): PetalDirection | null {
  if (/(向上|往上|上飞|飞高|升高|抬高|上移|飞上去|up|higher|rise)/.test(text)) return 'up';
  if (/(向下|往下|下飞|下降|降低|下移|飞下去|down|lower)/.test(text)) return 'down';
  if (/(向左|往左|左飞|左移|左边|left)/.test(text)) return 'left';
  if (/(向右|往右|右飞|右移|右边|right)/.test(text)) return 'right';
  if (/(向前|往前|前飞|靠近|飞近|前移|forward)/.test(text)) return 'forward';
  if (/(向后|往后|后飞|退后|飞远|推远|后移|backward|away)/.test(text)) return 'backward';
  return null;
}

/** 严格排除否定语境，防止“别停/不要停/不用停”误触发急停 */
function isNegatedStop(clause: string): boolean {
  return /(别停|不要停|不用停|不能停|别急停|不要停下|别暂停|不要暂停|别冻结|继续转|继续动|don'?t\s*stop)/.test(
    clause,
  );
}

function parseSingleClause(
  clause: string,
  inheritedTarget?: PetalTarget | 'deictic',
): { actions: AtomicAction[]; labels: string[]; score: number; mentionedTarget?: PetalTarget | 'deictic' } {
  const actions: AtomicAction[] = [];
  const labels: string[] = [];
  let score = 0;

  const explicitTarget = extractPetalTarget(clause);
  const target = explicitTarget ?? inheritedTarget;
  const degree = extractDegreeScale(clause);

  // 1. 最高优先级：撤销 / 重播开场 / 唤醒机械花
  if (/(撤销|撤回|退回上一步|上一步|反悔|恢复刚才|回到刚才|undo)/.test(clause)) {
    return { actions: [{ domain: 'system', op: 'undo' }], labels: ['撤销上一步'], score: 12, mentionedTarget: explicitTarget };
  }
  if (/(重新开场|重播开场|再看开场|重播动画|replay\s*intro)/.test(clause)) {
    return { actions: [{ domain: 'system', op: 'replay_intro' }], labels: ['重播开场'], score: 12, mentionedTarget: explicitTarget };
  }
  if (/(唤醒机械花|进入主界面|跳过开场|关闭hello|skip\s*intro)/.test(clause)) {
    return { actions: [{ domain: 'system', op: 'enter_sandbox' }], labels: ['唤醒机械花'], score: 12, mentionedTarget: explicitTarget };
  }

  // 2. 急停冻结（安全最高优先级，严格排除否定句）
  if (
    !isNegatedStop(clause) &&
    (/^(停|停下|停止|别动|定住|暂停|急停|冻结|stop|freeze|halt)$/.test(clause) ||
      /(全部停下|全都停下|立刻停|马上停|急停|全部定住|别动了|停下来|先停一下)/.test(clause))
  ) {
    return { actions: [{ domain: 'kinetics', op: 'freeze' }], labels: ['已定格'], score: 14, mentionedTarget: explicitTarget };
  }

  // 3. 工程爆炸图 / 序列合体 / 拆解归位（assembly）
  if (/(工程爆炸图|爆炸图|全拆解|全部零件|零件展开|展开零件|内部结构图|完全拆开|exploded|blueprint)/.test(clause)) {
    actions.push({ domain: 'assembly', op: 'blueprint' });
    labels.push('工程爆炸图');
    score += 11;
  } else if (/(序列合体|合体|马克合体|按顺序装|依次归位|逐层合体|sequential|reassemble\s*sequence)/.test(clause)) {
    actions.push({ domain: 'assembly', op: 'reassemble', target: target ?? 'all', style: 'sequential' });
    labels.push(target && target !== 'all' ? `${formatPetalTargetLabel(target)}归位` : '序列合体');
    score += 11;
  } else if (
    /(归位|合回|装回|拼回|放回|放回去|装回去|收回来|复原|还原|收回去|合拢花瓣|装上去|reassemble|dock)/.test(clause) &&
    !/(视角|镜头|速度)/.test(clause)
  ) {
    const isSeq = /(依次|逐层|顺序|机甲)/.test(clause);
    actions.push({
      domain: 'assembly',
      op: 'reassemble',
      target: target ?? 'all',
      style: isSeq ? 'sequential' : 'sync',
    });
    labels.push(target && target !== 'all' ? `${formatPetalTargetLabel(target)}归位` : '花瓣归位');
    score += 10;
  } else if (/(拆解|拆开|拆卸|拆下来|散开|星轨|分离|detach|disassemble|explode)/.test(clause)) {
    actions.push({ domain: 'assembly', op: 'disassemble', target: target ?? 'all' });
    labels.push(target && target !== 'all' ? `拆解 ${formatPetalTargetLabel(target)}` : '结构拆解');
    score += 10;
  }

  // 4. 外观配色与透视（optics）
  if (/(换个颜色|换颜色|下一个颜色|切个颜色|换个配色|换配色|换主题|切主题|next\s*theme|change\s*color)/.test(clause)) {
    actions.push({ domain: 'optics', op: 'theme_next' });
    labels.push('切换配色');
    score += 10;
  } else if (/(星云|玫瑰|粉色|粉红|烟熏玫瑰|rose|pink)/.test(clause)) {
    actions.push({ domain: 'optics', op: 'theme', theme: 'rose' });
    labels.push('星云粉');
    score += 10;
  } else if (/(琥珀|黄金|古金|金色|暖金|黄色|amber|gold)/.test(clause) && !/(叶脉)/.test(clause)) {
    actions.push({ domain: 'optics', op: 'theme', theme: 'amber' });
    labels.push('琥珀金');
    score += 10;
  } else if (/(月光|冰晶|海洋|钛蓝|蓝色|冰蓝|ocean|ice|blue)/.test(clause)) {
    actions.push({ domain: 'optics', op: 'theme', theme: 'ocean' });
    labels.push('月光蓝');
    score += 10;
  }

  if (/(关闭透视|关透视|退出透视|取消透视|隐藏机芯|不透视|hide\s*cutaway)/.test(clause)) {
    actions.push({ domain: 'optics', op: 'cutaway', enabled: false });
    labels.push('关闭透视');
    score += 9;
  } else if (/(透视|剖面|看看里面|看里面|看内部|内部结构|传动透视|cutaway|x-?ray)/.test(clause)) {
    actions.push({ domain: 'optics', op: 'cutaway', enabled: true });
    labels.push('透视外壳');
    score += 9;
  }

  if (/(静音|关闭音效|关声音|闭嘴|不要声音|mute)/.test(clause)) {
    actions.push({ domain: 'optics', op: 'sound', enabled: false });
    labels.push('静音');
    score += 9;
  } else if (/(开启音效|打开音效|开声音|声音打开|打开声音|unmute)/.test(clause)) {
    actions.push({ domain: 'optics', op: 'sound', enabled: true });
    labels.push('开启音效');
    score += 9;
  }

  if (/(纯净|隐藏界面|隐藏面板|藏起界面|界面藏起来|pure\s*view)/.test(clause)) {
    actions.push({ domain: 'optics', op: 'pure_view', enabled: true });
    labels.push('隐藏界面');
    score += 9;
  } else if (/(显示界面|恢复界面|退出纯净|把界面打开|show\s*ui)/.test(clause)) {
    actions.push({ domain: 'optics', op: 'pure_view', enabled: false });
    labels.push('显示界面');
    score += 9;
  }

  // 5. 镜头控制与部位直达微距（camera）
  if (/(取消跟拍|停止跟拍|退出追踪|别跟了|stop\s*follow)/.test(clause)) {
    actions.push({ domain: 'camera', op: 'follow_petal', target: null });
    labels.push('取消跟拍');
    score += 9;
  } else if (/(跟拍|追踪|跟着.*拍|伴飞|follow)/.test(clause)) {
    actions.push({ domain: 'camera', op: 'follow_petal', target: target ?? 'deictic' });
    labels.push(`跟拍${formatPetalTargetLabel(target ?? 'deictic')}`);
    score += 10;
  } else if (/(停止环绕|取消环绕|别绕了|stop\s*orbit\s*cam)/.test(clause)) {
    actions.push({ domain: 'camera', op: 'orbit_mode', enabled: false });
    labels.push('停止环绕');
    score += 9;
  } else if (/(环绕展示|环绕镜头|自动环绕|绕着拍|绕圈看|转着看|cinema\s*orbit)/.test(clause)) {
    actions.push({ domain: 'camera', op: 'orbit_mode', enabled: true });
    labels.push('环绕展示');
    score += 9;
  } else if (/(重置视角|视角复位|镜头复位|回到默认视角|复位视角|reset\s*camera)/.test(clause)) {
    actions.push({ domain: 'camera', op: 'reset' });
    labels.push('视角复位');
    score += 9;
  } else {
    if (/(齿轮|行星轮|太阳轮|齿圈|gear)/.test(clause)) {
      actions.push({ domain: 'camera', op: 'preset', preset: 'gears' });
      labels.push('看齿轮');
      score += 11;
    } else if (/(擒纵|摆轮|游丝|钟表|escapement)/.test(clause)) {
      actions.push({ domain: 'camera', op: 'preset', preset: 'escapement' });
      labels.push('看擒纵');
      score += 11;
    } else if (/(丝杠|螺杆|滑环|驱动柱|screw)/.test(clause)) {
      actions.push({ domain: 'camera', op: 'preset', preset: 'screws' });
      labels.push('看丝杠');
      score += 11;
    } else if (/(液压|连杆|推杆|铰链|hydraulic)/.test(clause)) {
      actions.push({ domain: 'camera', op: 'preset', preset: 'hydraulics' });
      labels.push('看液压杆');
      score += 11;
    } else if (/(圣核|花心|核心|种子|万向节|中心|拉近点|拉近看看|近一点|core|seed|zoom\s*in)/.test(clause)) {
      actions.push({ domain: 'camera', op: 'preset', preset: 'core' });
      labels.push('看花心');
      score += 10;
    } else if (/(机芯|底座|内部传动|看看里面|看内部|mechanism)/.test(clause)) {
      actions.push({ domain: 'camera', op: 'preset', preset: 'mechanism' });
      labels.push('看机芯');
      score += 10;
    } else if (/(俯视|顶视|从上看|上面看|top\s*view)/.test(clause)) {
      actions.push({ domain: 'camera', op: 'preset', preset: 'top' });
      labels.push('俯视');
      score += 10;
    } else if (/(仰视|低角度|从下看|下面看|low\s*angle)/.test(clause)) {
      actions.push({ domain: 'camera', op: 'preset', preset: 'low' });
      labels.push('仰视');
      score += 10;
    } else if (/(全景|花冠|远景|拉远|看整体|看全貌|退远点|crown|zoom\s*out)/.test(clause)) {
      actions.push({ domain: 'camera', op: 'preset', preset: 'crown' });
      labels.push('全景');
      score += 10;
    }
  }

  // 6. 单瓣检视 / 翻面 / 飞行 / 绕飞 / 悬停（petal）
  if (/(背面|翻面|翻转|翻过来|拉过来看|拿近|凑近看|近看|检视|inspect|flip)/.test(clause) && !/(视角|镜头)/.test(clause)) {
    const flip = /(背面|翻面|翻转|翻过来|背侧|flip|back)/.test(clause);
    actions.push({ domain: 'petal', op: 'inspect', target: target ?? 'deictic', flip });
    labels.push(`${formatPetalTargetLabel(target ?? 'deictic')}${flip ? '翻面检视' : '拉近检视'}`);
    score += 10;
  } else if (/(绕飞|绕核|环绕飞|盘旋|orbit)/.test(clause) && !/(环绕展示|环绕镜头|自动环绕)/.test(clause)) {
    actions.push({ domain: 'petal', op: 'orbit', target });
    labels.push(`${formatPetalTargetLabel(target ?? 'all')}绕核`);
    score += 9;
  } else if (/(悬停|浮空|悬浮|停在空中|hover)/.test(clause)) {
    actions.push({ domain: 'petal', op: 'hover', target });
    labels.push(`${formatPetalTargetLabel(target ?? 'all')}悬停`);
    score += 9;
  } else {
    const dir = parseDirection(clause);
    if (dir && !/(左转|右转|向左转|向右转|往左转|往右转)/.test(clause)) {
      const dirLabel: Record<PetalDirection, string> = {
        up: '向上移',
        down: '向下移',
        left: '向左移',
        right: '向右移',
        forward: '向前移',
        backward: '向后移',
      };
      actions.push({
        domain: 'petal',
        op: 'fly',
        direction: dir,
        target,
        step: Number((0.92 * degree).toFixed(2)),
      });
      labels.push(`${formatPetalTargetLabel(target ?? 'deictic')}${dirLabel[dir]}`);
      score += 9;
    } else if (target !== undefined && /(选中|选择|锁定|控制|select)/.test(clause)) {
      actions.push({ domain: 'petal', op: 'select', target });
      labels.push(`选中 ${formatPetalTargetLabel(target)}`);
      score += 8;
    }
  }

  // 7. 四乐章机械律动与花冠开合度（aperture）
  const pct = extractAperturePercent(clause);
  if (/(停止舞动|关闭舞动|退出舞动|别舞了|别跳了|不要跳|停止跳舞|停止律动|关闭律动|退出律动|取消律动|别律动|stop\s*danc)/.test(clause)) {
    actions.push({ domain: 'aperture', op: 'dance', enabled: false });
    labels.push('停止律动');
    score += 11;
  } else if (/(开始舞动|开启舞动|舞动起来|跳起来|跳个舞|跳舞|开启律动|开始律动|打开律动|律动模式|律动|舞动|start\s*danc|dance\s*mode)/.test(clause)) {
    actions.push({ domain: 'aperture', op: 'dance', enabled: true });
    labels.push('开始律动');
    score += 11;
  } else if (/(关闭呼吸|停止呼吸|取消自动|别呼吸|stop\s*auto)/.test(clause)) {
    actions.push({ domain: 'aperture', op: 'auto', enabled: false });
    labels.push('停止律动');
    score += 9;
  } else if (/(自动呼吸|自主呼吸|自由呼吸|呼吸模式|自己开合|auto\s*bloom|breathe)/.test(clause)) {
    actions.push({ domain: 'aperture', op: 'auto', enabled: true });
    labels.push('开始律动');
    score += 9;
  } else if (pct !== null && /(开|绽|合|收|张|瓣|花)/.test(clause)) {
    actions.push({ domain: 'aperture', op: 'set', value: pct });
    labels.push(`花冠开度 ${Math.round(pct * 100)}%`);
    score += 10;
  } else if (/(?:稍微|微微|轻轻|略微)?(?:打开|张开|展开|绽放)(?:一点|一点点|一些|点儿)|(?:再开大|开大一点|开大点|再张开|张大一点|开一点|大一点|open\s*more)/.test(clause)) {
    actions.push({ domain: 'aperture', op: 'delta', delta: Number((0.22 * degree).toFixed(2)) });
    labels.push('再张开一点');
    score += 9;
  } else if (/(?:稍微|微微|轻轻|略微)?(?:合上|合拢|收拢|闭合)(?:一点|一点点|一些|点儿)|(?:合一点|收一点|闭合一点|再合拢一点|小一点|close\s*a\s*bit)/.test(clause)) {
    actions.push({ domain: 'aperture', op: 'delta', delta: -Number((0.22 * degree).toFixed(2)) });
    labels.push('再收拢一点');
    score += 9;
  } else if (
    /(把花打开|打开花|花打开|全部绽放|完全绽放|全开|盛开|开花|绽放|张开|打开|bloom|open\s*up)/.test(clause) &&
    !/(工程|爆炸图|拆解|拆开|展开零件|透视|音效|声音|界面|设置|菜单|律动|舞动)/.test(clause)
  ) {
    actions.push({ domain: 'aperture', op: 'set', value: 1.0 });
    labels.push('全绽放');
    score += 9;
  } else if (
    /(把花合上|合上花|合上|关上|闭起来|合拢|闭花|收拢|闭合|含苞|花苞|收起来|close\s*flower|bud)/.test(clause) &&
    !/(关闭透视|关闭音效|关闭呼吸|关闭声音|关闭律动|关闭舞动)/.test(clause)
  ) {
    actions.push({ domain: 'aperture', op: 'set', value: 0.0 });
    labels.push('收拢合上');
    score += 9;
  }

  // 8. 动力学自旋与无级变速（kinetics）
  const mult = extractSpeedMultiplier(clause);
  if (
    !isNegatedStop(clause) &&
    (/(停止旋转|停转|别转了|不要转|stop\s*spin)/.test(clause) ||
      /(?:别|不要|不用|停止|停掉).{0,3}(?:往左转|向左转|往右转|向右转|左转|右转|旋转|自转|转了)/.test(clause))
  ) {
    actions.push({ domain: 'kinetics', op: 'stop_spin' });
    labels.push('停止旋转');
    score += 10;
  } else if (/(向右转|往右转|右转|顺时针|spin\s*right|clockwise)/.test(clause)) {
    const baseVel = /(慢|轻)/.test(clause) ? -0.45 : /(快|疾)/.test(clause) ? -1.45 : -0.85;
    actions.push({ domain: 'kinetics', op: 'spin', vel: baseVel });
    labels.push('顺时针旋转');
    score += 9;
  } else if (/(向左转|往左转|左转|逆时针|spin\s*left|counter)/.test(clause)) {
    const baseVel = /(慢|轻)/.test(clause) ? 0.45 : /(快|疾)/.test(clause) ? 1.45 : 0.85;
    actions.push({ domain: 'kinetics', op: 'spin', vel: baseVel });
    labels.push('逆时针旋转');
    score += 9;
  } else if (/(旋转|转起来|自转|转动|spin|rotate)/.test(clause)) {
    const baseVel = /(慢|轻)/.test(clause) ? 0.45 : /(快|疾)/.test(clause) ? 1.45 : 0.85;
    actions.push({ domain: 'kinetics', op: 'spin', vel: baseVel });
    labels.push('开始旋转');
    score += 8;
  }

  if (/(正常速度|恢复速度|原速|1倍速|normal\s*speed)/.test(clause)) {
    actions.push({ domain: 'kinetics', op: 'speed_set', scale: 1.0 });
    labels.push('恢复原速');
    score += 9;
  } else if (mult !== null && /(速|快|慢|转)/.test(clause)) {
    actions.push({ domain: 'kinetics', op: 'speed_set', scale: mult });
    labels.push(`${mult}x 转速`);
    score += 10;
  } else if (/(转快点|转快一点|加速|加快|快一点|快点|更迅速|faster|speed\s*up)/.test(clause)) {
    actions.push({ domain: 'kinetics', op: 'speed_factor', factor: degree > 1.2 ? 1.6 : 1.35 });
    labels.push('加速运转');
    score += 9;
  } else if (/(转慢点|转慢一点|减速|放慢|慢一点|慢点|缓一点|slower|slow\s*down)/.test(clause)) {
    actions.push({ domain: 'kinetics', op: 'speed_factor', factor: degree > 1.2 ? 0.55 : 0.72 });
    labels.push('减速运转');
    score += 9;
  }

  return { actions, labels, score, mentionedTarget: explicitTarget };
}

/**
 * 纯本地 $0 零费用自然语义解析引擎（单句入口）
 */
export function parseVoiceCommand(raw: string): ParsedVoiceUtterance | null {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const normalized = normalizeVoiceText(raw);
  if (!normalized) return null;

  const corrected = correctAsrHomophones(normalized);
  const clauses = splitNaturalClauses(corrected);
  const collected: AtomicAction[] = [];
  const collectedLabels: string[] = [];
  let totalScore = 0;
  let carryTarget: PetalTarget | 'deictic' | undefined = undefined;

  for (const clause of clauses) {
    const res = parseSingleClause(clause, carryTarget);
    if (res.mentionedTarget !== undefined) {
      carryTarget = res.mentionedTarget;
    }
    totalScore += res.score;
    for (let i = 0; i < res.actions.length; i++) {
      collected.push(res.actions[i]);
      if (res.labels[i]) collectedLabels.push(res.labels[i]);
    }
  }

  if (collected.length === 0) return null;

  // 冲突仲裁 1：急停优先
  const hasFreeze = collected.some((a) => a.domain === 'kinetics' && a.op === 'freeze');
  let resolved = hasFreeze
    ? collected.filter(
        (a) =>
          (a.domain === 'kinetics' && a.op === 'freeze') ||
          a.domain === 'optics' ||
          a.domain === 'camera',
      )
    : collected;

  // 冲突仲裁 2：同域内后说覆盖先说，并按依赖管线排序
  const deduped: AtomicAction[] = [];
  const seenKeys = new Set<string>();
  for (let i = resolved.length - 1; i >= 0; i--) {
    const act = resolved[i];
    const slotKey =
      act.domain === 'optics'
        ? `${act.domain}:${act.op === 'theme_next' ? 'theme' : act.op}`
        : act.domain === 'camera'
          ? `${act.domain}:${act.op}`
          : act.domain === 'kinetics'
            ? `${act.domain}:${act.op === 'speed_factor' || act.op === 'speed_set' ? 'speed' : 'motion'}`
            : act.domain;
    if (!seenKeys.has(slotKey)) {
      seenKeys.add(slotKey);
      deduped.unshift(act);
    }
  }
  resolved = deduped.sort((a, b) => DOMAIN_ORDER[a.domain] - DOMAIN_ORDER[b.domain]);

  const canonicalKey = resolved.map((a) => JSON.stringify(a)).join('|');
  const label = hasFreeze
    ? '已定格'
    : Array.from(new Set(collectedLabels)).slice(0, 3).join(' · ') || '已执行';

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    actions: resolved,
    label,
    canonicalKey,
    isUrgent: hasFreeze,
    parseMs: Number(Math.max(0, t1 - t0).toFixed(3)),
    score: totalScore,
    matchedText: raw.trim(),
  };
}

/**
 * 通用中文 ASR 同音音节归一化表（仅含通用汉语语音同音聚类，不含任何私人暗号）
 * 用于在收礼模式下对用户自定义的任意中文暗号提供精准的同音容错。
 */
const GENERIC_HOMOPHONE_SYLLABLES: Record<string, string> = {
  // bao / bei
  宝: 'bao', 保: 'bao', 包: 'bao', 报: 'bao', 抱: 'bao', 饱: 'bao', 爆: 'bao',
  贝: 'bei', 备: 'bei', 被: 'bei', 倍: 'bei', 背: 'bei', 杯: 'bei', 北: 'bei',
  // xing / he
  星: 'xing', 兴: 'xing', 新: 'xing', 心: 'xing', 行: 'xing', 幸: 'xing',
  河: 'he', 和: 'he', 合: 'he', 何: 'he', 荷: 'he', 贺: 'he',
  // hua / kai
  花: 'hua', 华: 'hua', 画: 'hua', 化: 'hua', 话: 'hua',
  开: 'kai', 凯: 'kai', 楷: 'kai',
  // zhi / jing
  致: 'zhi', 志: 'zhi', 知: 'zhi', 之: 'zhi', 至: 'zhi', 智: 'zhi',
  敬: 'jing', 静: 'jing', 景: 'jing', 净: 'jing', 晶: 'jing',
  // shun / sui / an / kang
  顺: 'shun', 瞬: 'shun', 润: 'shun',
  遂: 'sui', 岁: 'sui', 碎: 'sui', 随: 'sui',
  安: 'an', 暗: 'an', 按: 'an',
  康: 'kang', 慷: 'kang',
  // zhan / fang / meng / guang
  绽: 'zhan', 展: 'zhan', 站: 'zhan', 战: 'zhan',
  放: 'fang', 方: 'fang', 芳: 'fang', 访: 'fang',
  梦: 'meng', 萌: 'meng', 孟: 'meng',
  光: 'guang', 广: 'guang',
};

const PASSPHRASE_NEGATION_RE = /(?:别|不要|不是|没|不用|不要说|别说|别喊|别叫|不是说|没说|不想|不叫)/;
const PASSPHRASE_FRAME_RE = /^(?:暗号(?:是)?|叫一声|叫声|喊一声|喊声|说一声|说|喊|叫|来一句|亲爱的|乖|小|我的|我们的)?\s*/;
const PASSPHRASE_TAIL_RE = /(?:呀|啊|呢|吧|嘛|哦|呦|哟|儿|来|出来|开门|解锁|彩蛋)?$/;

function toPhoneticTokens(str: string): string[] {
  const out: string[] = [];
  for (const ch of str) {
    if (/[\s\p{P}]/u.test(ch)) continue;
    out.push(GENERIC_HOMOPHONE_SYLLABLES[ch] ?? ch.toLowerCase());
  }
  return out;
}

/**
 * 语境感知的赠礼暗号匹配器：
 * - 拒绝否定句（如「别说XX」「不要叫XX」）
 * - 拒绝长闲聊中的偶然子串命中（仅接受独立短句或明确呼唤/暗号句式）
 * - 结合通用汉语同音音节容错，支持最多 5 个语音候选
 */
export function matchGiftPassphrase(
  candidates: readonly (string | VoiceCandidate)[],
  passphraseRaw: string,
): ParsedVoiceUtterance | null {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const targetNorm = normalizeVoiceText(passphraseRaw).replace(/[\s\p{P}]/gu, '');
  if (!targetNorm) return null;
  const targetTokens = toPhoneticTokens(targetNorm);
  if (targetTokens.length === 0) return null;

  const limit = Math.min(5, candidates.length);
  for (let i = 0; i < limit; i++) {
    const item = candidates[i];
    const rawText = typeof item === 'string' ? item : item.text;
    if (!rawText || !rawText.trim()) continue;

    const norm = normalizeVoiceText(rawText).replace(/[，。！？、,.!?]/g, '').trim();
    if (!norm || PASSPHRASE_NEGATION_RE.test(norm)) continue;

    // 仅在短句或明确呼唤语境中匹配，避免无关长对话误触发
    const stripped = norm.replace(PASSPHRASE_FRAME_RE, '').replace(PASSPHRASE_TAIL_RE, '').replace(/\s+/g, '');
    if (!stripped) continue;
    if ([...norm].length > [...targetNorm].length + 6 && stripped !== targetNorm) continue;

    const exactHit = stripped === targetNorm || (norm.length <= targetNorm.length + 2 && norm.includes(targetNorm));
    let phoneticHit = false;
    if (!exactHit && targetTokens.length >= 2) {
      const candTokens = toPhoneticTokens(stripped);
      if (candTokens.length === targetTokens.length) {
        phoneticHit = candTokens.every((tk, idx) => tk === targetTokens[idx]);
      }
    }

    if (exactHit || phoneticHit) {
      const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      return {
        actions: [{ domain: 'system', op: 'open_gift_card' }],
        label: '暗号已解锁 · 开启信笺',
        canonicalKey: 'system:open_gift_card',
        isUrgent: false,
        parseMs: Number(Math.max(0, t1 - t0).toFixed(3)),
        score: 25,
        matchedText: rawText.trim(),
      };
    }
  }
  return null;
}

/**
 * V3 多候选联合评分解析器（最多评估 Web Speech 返回的 5 个候选，也兼容 1~4 个候选）
 * 优先级：1) 急停最高优先 → 2) 收礼模式配置暗号 → 3) 常规六大原子指令
 */
export function parseVoiceCandidates(
  candidates: readonly (string | VoiceCandidate)[],
  opts?: { giftPassphrase?: string },
): ParsedVoiceUtterance | null {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (!candidates || candidates.length === 0) return null;

  const limit = Math.min(5, candidates.length);
  let best: ParsedVoiceUtterance | null = null;
  let bestRank = -Infinity;

  for (let i = 0; i < limit; i++) {
    const item = candidates[i];
    const text = typeof item === 'string' ? item : item.text;
    const conf = typeof item === 'string' ? Math.max(0.5, 0.95 - i * 0.1) : item.confidence;
    if (!text || !text.trim()) continue;

    const parsed = parseVoiceCommand(text);
    if (!parsed) continue;

    // 综合得分 = 意图清晰度得分 + 候选置信度加权 - 靠后候选轻微惩罚
    const rankScore = parsed.score + Math.max(0, Math.min(1, conf)) * 3.5 - i * 0.65;
    if (rankScore > bestRank) {
      bestRank = rankScore;
      best = parsed;
    }
  }

  // 1) 急停始终保持最高优先级
  if (best?.isUrgent) {
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return { ...best, parseMs: Number(Math.max(0, t1 - t0).toFixed(3)) };
  }

  // 2) 收礼模式下，配置的彩蛋暗号优先于普通控制意图
  if (opts?.giftPassphrase && opts.giftPassphrase.trim()) {
    const giftHit = matchGiftPassphrase(candidates, opts.giftPassphrase);
    if (giftHit) {
      const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      return { ...giftHit, parseMs: Number(Math.max(0, t1 - t0).toFixed(3)) };
    }
  }

  if (!best) return null;
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    ...best,
    parseMs: Number(Math.max(0, t1 - t0).toFixed(3)),
  };
}

export interface VoiceCommandDeduper {
  shouldAccept: (
    parsed: ParsedVoiceUtterance,
    nowMs: number,
    utteranceId: number,
    isFinal: boolean,
  ) => boolean;
  reset: () => void;
}

export function createVoiceCommandDeduper(windowMs = 450): VoiceCommandDeduper {
  let lastKey = '';
  let lastAt = -Infinity;
  let lastUtteranceId = -1;

  return {
    shouldAccept(parsed, nowMs, utteranceId, isFinal) {
      if (!isFinal && !parsed.isUrgent) {
        return false;
      }
      if (utteranceId === lastUtteranceId && parsed.canonicalKey === lastKey) {
        return false;
      }
      if (parsed.canonicalKey === lastKey && nowMs - lastAt < windowMs) {
        return false;
      }
      lastKey = parsed.canonicalKey;
      lastAt = nowMs;
      lastUtteranceId = utteranceId;
      return true;
    },
    reset() {
      lastKey = '';
      lastAt = -Infinity;
      lastUtteranceId = -1;
    },
  };
}
