// 麻雀（日本式リーチ麻雀）の点数計算エンジン
//
// 牌の表記
//   数牌: 1m〜9m（萬子） 1p〜9p（筒子） 1s〜9s（索子）
//   赤5 : 0m 0p 0s
//   字牌: 1z〜7z（東 南 西 北 白 發 中）
//
// 内部では牌を 0〜33 の番号で扱う
//   0〜8: 萬子 / 9〜17: 筒子 / 18〜26: 索子 / 27〜30: 東南西北 / 31〜33: 白發中
//
// ルール（一般的なアリアリ）
//   喰いタンあり / 後付けあり / 連風牌の雀頭は4符 / 切り上げ満貫なし
//   ダブル役満（国士13面・四暗刻単騎・純正九蓮・大四喜）は2倍で計算
//   数え役満あり（13翻以上）

export const WIND_NAMES = ['東', '南', '西', '北'];
const HONOR_NAMES = ['東', '南', '西', '北', '白', '發', '中'];
const NUM_KANJI = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const SUIT_NAMES = ['萬', '筒', '索'];

// ---------- 牌の基本操作 ----------

export function tileId(str) {
  if (typeof str !== 'string' || str.length !== 2) throw new Error(`不正な牌: ${str}`);
  const n = Number(str[0]);
  const s = 'mpsz'.indexOf(str[1]);
  if (s < 0 || Number.isNaN(n)) throw new Error(`不正な牌: ${str}`);
  if (s === 3) {
    if (n < 1 || n > 7) throw new Error(`不正な牌: ${str}`);
    return 27 + n - 1;
  }
  const num = n === 0 ? 5 : n;
  if (num < 1 || num > 9) throw new Error(`不正な牌: ${str}`);
  return s * 9 + num - 1;
}

export const isRed = (str) => str[0] === '0';

export function idToStr(id) {
  if (id >= 27) return `${id - 26}z`;
  return `${(id % 9) + 1}${'mps'[Math.floor(id / 9)]}`;
}

/** 表示用の牌名（例: 五萬 / 赤五筒 / 中） */
export function tileLabel(str) {
  const id = tileId(str);
  if (id >= 27) return HONOR_NAMES[id - 27];
  return `${isRed(str) ? '赤' : ''}${NUM_KANJI[id % 9]}${SUIT_NAMES[Math.floor(id / 9)]}`;
}

const isHonor = (id) => id >= 27;
const isTerminal = (id) => id < 27 && (id % 9 === 0 || id % 9 === 8);
const isYaochu = (id) => isHonor(id) || isTerminal(id);
const isDragon = (id) => id >= 31;
const isWind = (id) => id >= 27 && id <= 30;
const suitOf = (id) => (id >= 27 ? 3 : Math.floor(id / 9));
const GREEN = new Set([19, 20, 21, 23, 25, 32]); // 2s 3s 4s 6s 8s 發

/** ドラ表示牌からドラを求める */
export function doraFromIndicator(id) {
  if (id < 27) return Math.floor(id / 9) * 9 + ((id % 9) + 1) % 9;
  if (id <= 30) return 27 + ((id - 27 + 1) % 4);
  return 31 + ((id - 31 + 1) % 3);
}

/** 牌が刻子・槓子・雀頭なら、その牌が役牌かどうか（何翻分か）を返す */
function yakuhaiCount(id, ctx) {
  let n = 0;
  if (isDragon(id)) n++;
  if (id === 27 + ctx.roundWind) n++;
  if (id === 27 + ctx.seatWind) n++;
  return n;
}

// ---------- 手牌の分解 ----------

function extractSets(c, i, sets, out) {
  while (i < 34 && c[i] === 0) i++;
  if (i === 34) {
    out.push(sets.slice());
    return;
  }
  if (c[i] >= 3) {
    c[i] -= 3;
    sets.push({ kind: 'koutsu', tile: i, open: false, meld: false });
    extractSets(c, i, sets, out);
    sets.pop();
    c[i] += 3;
  }
  if (i < 27 && i % 9 <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
    c[i]--; c[i + 1]--; c[i + 2]--;
    sets.push({ kind: 'shuntsu', tile: i, open: false, meld: false });
    extractSets(c, i, sets, out);
    sets.pop();
    c[i]++; c[i + 1]++; c[i + 2]++;
  }
}

/** 門前部分（和了牌を含む）を「雀頭＋面子」に分解した全パターン */
function decompose(counts) {
  const results = [];
  for (let p = 0; p < 34; p++) {
    if (counts[p] < 2) continue;
    counts[p] -= 2;
    const out = [];
    extractSets(counts, 0, [], out);
    counts[p] += 2;
    for (const sets of out) results.push({ pair: p, sets });
  }
  return results;
}

/** 和了牌がどの面子・雀頭で使われたかの全パターン（待ちの形） */
function waitPatterns(decomp, win) {
  const list = [];
  if (decomp.pair === win) list.push({ wait: 'tanki', index: -1 });
  decomp.sets.forEach((s, index) => {
    if (s.kind === 'koutsu' && s.tile === win) list.push({ wait: 'shanpon', index });
    if (s.kind === 'shuntsu' && win >= s.tile && win <= s.tile + 2) {
      let wait = 'ryanmen';
      if (win === s.tile + 1) wait = 'kanchan';
      else if (win === s.tile + 2 && s.tile % 9 === 0) wait = 'penchan';
      else if (win === s.tile && s.tile % 9 === 6) wait = 'penchan';
      list.push({ wait, index });
    }
  });
  return list;
}

const WAIT_NAMES = {
  ryanmen: '両面待ち',
  kanchan: '嵌張待ち',
  penchan: '辺張待ち',
  shanpon: '双碰待ち',
  tanki: '単騎待ち',
};

// ---------- 点数 ----------

const ceil100 = (x) => Math.ceil(x / 100) * 100;

function limitOf(han, fu, yakumanMult) {
  if (yakumanMult > 0) {
    return { base: 8000 * yakumanMult, name: yakumanMult > 1 ? `${yakumanMult}倍役満` : '役満' };
  }
  if (han >= 13) return { base: 8000, name: '数え役満' };
  if (han >= 11) return { base: 6000, name: '三倍満' };
  if (han >= 8) return { base: 4000, name: '倍満' };
  if (han >= 6) return { base: 3000, name: '跳満' };
  if (han >= 5) return { base: 2000, name: '満貫' };
  const base = fu * 2 ** (han + 2);
  if (base >= 2000) return { base: 2000, name: '満貫' };
  return { base, name: '' };
}

function payments(base, ctx) {
  const dealer = ctx.seatWind === 0;
  const h = ctx.honba;
  const kyou = ctx.kyoutaku * 1000;
  if (!ctx.isTsumo) {
    const pay = ceil100(base * (dealer ? 6 : 4));
    return {
      kind: 'ron',
      points: pay,
      text: `${pay.toLocaleString()}点`,
      total: pay + 300 * h + kyou,
    };
  }
  if (dealer) {
    const each = ceil100(base * 2);
    return {
      kind: 'tsumo',
      points: each * 3,
      text: `${each.toLocaleString()}点オール`,
      detail: { all: each + 100 * h },
      total: (each + 100 * h) * 3 + kyou,
    };
  }
  const fromDealer = ceil100(base * 2);
  const fromChild = ceil100(base);
  return {
    kind: 'tsumo',
    points: fromDealer + fromChild * 2,
    text: `${fromChild.toLocaleString()}点・${fromDealer.toLocaleString()}点`,
    detail: { child: fromChild + 100 * h, dealer: fromDealer + 100 * h },
    total: fromDealer + fromChild * 2 + 300 * h + kyou,
  };
}

// ---------- 役の判定 ----------

/** 状況役（手の形に関係しない役） */
function situationYaku(ctx, menzen) {
  const y = [];
  if (ctx.riichi === 2) y.push({ name: 'ダブル立直', han: 2 });
  else if (ctx.riichi === 1) y.push({ name: '立直', han: 1 });
  if (ctx.ippatsu) y.push({ name: '一発', han: 1 });
  if (menzen && ctx.isTsumo) y.push({ name: '門前清自摸和', han: 1 });
  if (ctx.rinshan) y.push({ name: '嶺上開花', han: 1 });
  if (ctx.chankan) y.push({ name: '槍槓', han: 1 });
  if (ctx.haitei) y.push({ name: ctx.isTsumo ? '海底摸月' : '河底撈魚', han: 1 });
  return y;
}

function tenhouYakuman(ctx) {
  if (!ctx.tenhou) return [];
  return [{ name: ctx.seatWind === 0 ? '天和' : '地和', mult: 1 }];
}

function colorYaku(allIds, menzen) {
  const suits = new Set(allIds.map(suitOf));
  const hasHonor = suits.has(3);
  suits.delete(3);
  if (suits.size !== 1) return [];
  if (hasHonor) return [{ name: '混一色', han: menzen ? 3 : 2 }];
  return [{ name: '清一色', han: menzen ? 6 : 5 }];
}

function evaluateStandard(ctx, decomp, waitInfo, meldBlocks, allIds) {
  const menzen = ctx.menzen;
  // 門前部分の面子。ロンで双碰の刻子を完成させた場合は明刻扱い
  const concealed = decomp.sets.map((s, i) => ({
    ...s,
    open: !ctx.isTsumo && waitInfo.wait === 'shanpon' && i === waitInfo.index,
  }));
  const blocks = [...concealed, ...meldBlocks];
  const pair = decomp.pair;
  const triplets = blocks.filter((b) => b.kind !== 'shuntsu');
  const sequences = blocks.filter((b) => b.kind === 'shuntsu');
  const kantsuCount = blocks.filter((b) => b.kind === 'kantsu').length;
  const ankouCount = triplets.filter((b) => !b.open).length;
  const tripletTiles = triplets.map((b) => b.tile);

  // --- 役満 ---
  const yakuman = [...tenhouYakuman(ctx)];
  if (ankouCount === 4) {
    if (waitInfo.wait === 'tanki') yakuman.push({ name: '四暗刻単騎', mult: 2 });
    else yakuman.push({ name: '四暗刻', mult: 1 });
  }
  if ([31, 32, 33].every((t) => tripletTiles.includes(t))) yakuman.push({ name: '大三元', mult: 1 });
  const windTriplets = tripletTiles.filter(isWind).length;
  if (windTriplets === 4) yakuman.push({ name: '大四喜', mult: 2 });
  else if (windTriplets === 3 && isWind(pair)) yakuman.push({ name: '小四喜', mult: 1 });
  if (allIds.every(isHonor)) yakuman.push({ name: '字一色', mult: 1 });
  if (allIds.every(isTerminal)) yakuman.push({ name: '清老頭', mult: 1 });
  if (allIds.every((id) => GREEN.has(id))) yakuman.push({ name: '緑一色', mult: 1 });
  if (kantsuCount === 4) yakuman.push({ name: '四槓子', mult: 1 });
  if (yakuman.length) return { yakuman, fu: 0, fuDetail: [], wait: waitInfo.wait };

  // --- 通常役 ---
  const yaku = situationYaku(ctx, menzen);

  const pairYakuhai = yakuhaiCount(pair, ctx) > 0;
  const pinfu =
    menzen &&
    sequences.length === 4 &&
    !pairYakuhai &&
    waitInfo.wait === 'ryanmen';
  if (pinfu) yaku.push({ name: '平和', han: 1 });

  if (allIds.every((id) => !isYaochu(id))) yaku.push({ name: '断么九', han: 1 });

  if (menzen) {
    const seqCount = {};
    for (const s of sequences) seqCount[s.tile] = (seqCount[s.tile] || 0) + 1;
    const peiko = Object.values(seqCount).reduce((a, n) => a + Math.floor(n / 2), 0);
    if (peiko >= 2) yaku.push({ name: '二盃口', han: 3 });
    else if (peiko === 1) yaku.push({ name: '一盃口', han: 1 });
  }

  for (const t of tripletTiles) {
    if (isDragon(t)) yaku.push({ name: `役牌 ${HONOR_NAMES[t - 27]}`, han: 1 });
    if (t === 27 + ctx.seatWind) yaku.push({ name: `自風 ${WIND_NAMES[ctx.seatWind]}`, han: 1 });
    if (t === 27 + ctx.roundWind) yaku.push({ name: `場風 ${WIND_NAMES[ctx.roundWind]}`, han: 1 });
  }

  // 三色同順
  const seqTiles = sequences.map((s) => s.tile);
  for (let n = 0; n < 7; n++) {
    if ([0, 9, 18].every((b) => seqTiles.includes(b + n))) {
      yaku.push({ name: '三色同順', han: menzen ? 2 : 1 });
      break;
    }
  }
  // 一気通貫
  for (const b of [0, 9, 18]) {
    if ([0, 3, 6].every((o) => seqTiles.includes(b + o))) {
      yaku.push({ name: '一気通貫', han: menzen ? 2 : 1 });
      break;
    }
  }

  // 混全帯么九 / 純全帯么九 / 混老頭
  const blockHasYaochu = (b) =>
    b.kind === 'shuntsu' ? isTerminal(b.tile) || isTerminal(b.tile + 2) : isYaochu(b.tile);
  if (allIds.every(isYaochu)) {
    yaku.push({ name: '混老頭', han: 2 });
  } else if (sequences.length > 0 && blocks.every(blockHasYaochu) && isYaochu(pair)) {
    if (allIds.some(isHonor)) yaku.push({ name: '混全帯么九', han: menzen ? 2 : 1 });
    else yaku.push({ name: '純全帯么九', han: menzen ? 3 : 2 });
  }

  if (triplets.length === 4) yaku.push({ name: '対々和', han: 2 });
  if (ankouCount === 3) yaku.push({ name: '三暗刻', han: 2 });

  for (let n = 0; n < 9; n++) {
    if ([0, 9, 18].every((b) => tripletTiles.includes(b + n))) {
      yaku.push({ name: '三色同刻', han: 2 });
      break;
    }
  }
  if (kantsuCount === 3) yaku.push({ name: '三槓子', han: 2 });
  if (tripletTiles.filter(isDragon).length === 2 && isDragon(pair)) {
    yaku.push({ name: '小三元', han: 2 });
  }
  yaku.push(...colorYaku(allIds, menzen));

  // --- 符 ---
  const fuDetail = [];
  let fu;
  if (pinfu && ctx.isTsumo) {
    fu = 20;
    fuDetail.push({ label: '平和ツモ（符底のみ）', fu: 20 });
  } else {
    fu = 20;
    fuDetail.push({ label: '符底', fu: 20 });
    if (menzen && !ctx.isTsumo) {
      fu += 10;
      fuDetail.push({ label: '門前ロン', fu: 10 });
    }
    if (ctx.isTsumo) {
      fu += 2;
      fuDetail.push({ label: 'ツモ', fu: 2 });
    }
    for (const b of triplets) {
      let f = b.kind === 'kantsu' ? 8 : 2;
      if (!b.open) f *= 2;
      if (isYaochu(b.tile)) f *= 2;
      const kindName =
        b.kind === 'kantsu' ? (b.open ? '明槓' : '暗槓') : b.open ? '明刻' : '暗刻';
      fu += f;
      fuDetail.push({ label: `${kindName} ${tileLabel(idToStr(b.tile))}`, fu: f });
    }
    const pairFu = yakuhaiCount(pair, ctx) * 2;
    if (pairFu) {
      fu += pairFu;
      fuDetail.push({ label: `役牌の雀頭 ${tileLabel(idToStr(pair))}`, fu: pairFu });
    }
    if (['kanchan', 'penchan', 'tanki'].includes(waitInfo.wait)) {
      fu += 2;
      fuDetail.push({ label: WAIT_NAMES[waitInfo.wait], fu: 2 });
    }
    if (fu === 20) {
      // 副露した平和形のロン
      fu = 30;
      fuDetail.push({ label: '喰い平和形のロン（30符扱い）', fu: 10 });
    }
    fu = Math.ceil(fu / 10) * 10;
  }

  return { yaku, fu, fuDetail, wait: waitInfo.wait };
}

function evaluateChiitoi(ctx, allIds) {
  const yakuman = [...tenhouYakuman(ctx)];
  if (allIds.every(isHonor)) yakuman.push({ name: '字一色', mult: 1 });
  if (yakuman.length) return { yakuman, fu: 0, fuDetail: [], wait: 'tanki' };

  const yaku = situationYaku(ctx, true);
  yaku.push({ name: '七対子', han: 2 });
  if (allIds.every((id) => !isYaochu(id))) yaku.push({ name: '断么九', han: 1 });
  if (allIds.every(isYaochu)) yaku.push({ name: '混老頭', han: 2 });
  yaku.push(...colorYaku(allIds, true));
  return { yaku, fu: 25, fuDetail: [{ label: '七対子', fu: 25 }], wait: 'tanki' };
}

// ---------- 入力チェック ----------

function validate(input) {
  const { hand, winTile, melds } = input;
  if (melds.length > 4) return '副露は4つまでです';
  for (const m of melds) {
    const need = m.type === 'minkan' || m.type === 'ankan' ? 4 : 3;
    if (m.tiles.length !== need) return '副露の牌の枚数が正しくありません';
    const ids = m.tiles.map(tileId).sort((a, b) => a - b);
    if (m.type === 'chi') {
      if (ids[0] >= 27 || suitOf(ids[0]) !== suitOf(ids[2]) || ids[1] !== ids[0] + 1 || ids[2] !== ids[0] + 2) {
        return 'チーは同じ種類の連続した3枚にしてください';
      }
    } else if (!ids.every((id) => id === ids[0])) {
      return 'ポン・カンは同じ牌にしてください';
    }
  }
  const need = 13 - melds.length * 3;
  if (hand.length < need) return `手牌があと${need - hand.length}枚必要です`;
  if (hand.length > need) return `手牌が${hand.length - need}枚多いです`;
  if (!winTile) return '和了牌を選んでください';

  const counts = new Array(34).fill(0);
  const reds = { m: 0, p: 0, s: 0 };
  const all = [...hand, winTile, ...melds.flatMap((m) => m.tiles)];
  for (const t of all) {
    counts[tileId(t)]++;
    if (isRed(t)) reds[t[1]]++;
  }
  if (counts.some((c) => c > 4)) return '同じ牌が5枚以上あります';
  if (Object.values(reds).some((c) => c > 1)) return '赤5は各種類1枚までです';

  const openMeld = melds.some((m) => m.type !== 'ankan');
  if (input.riichi && openMeld) return '副露（暗槓以外）しているためリーチできません';
  if (input.ippatsu && !input.riichi) return '一発はリーチ時のみです';
  if (input.rinshan && !input.isTsumo) return '嶺上開花はツモ和了のみです';
  if (input.rinshan && !melds.some((m) => m.type === 'minkan' || m.type === 'ankan')) {
    return '嶺上開花はカンをしている場合のみです';
  }
  if (input.chankan && input.isTsumo) return '槍槓はロン和了のみです';
  if (input.chankan && input.rinshan) return '嶺上開花と槍槓は同時に成立しません';
  if (input.tenhou && (!input.isTsumo || melds.length)) return '天和・地和は副露なしのツモ和了のみです';
  if (input.tenhou && input.riichi) return '天和・地和とリーチは同時に成立しません';
  if (input.haitei && input.rinshan) return '海底摸月と嶺上開花は同時に成立しません';
  return null;
}

// ---------- メイン ----------

/**
 * 点数を計算する
 * @param {object} input
 * @param {string[]} input.hand        門前の手牌（和了牌を除く）
 * @param {string}   input.winTile     和了牌
 * @param {{type:'chi'|'pon'|'minkan'|'ankan', tiles:string[]}[]} input.melds 副露
 * @param {string[]} input.doraIndicators ドラ表示牌
 * @param {string[]} input.uraIndicators  裏ドラ表示牌（リーチ時のみ有効）
 * @param {boolean}  input.isTsumo
 * @param {number}   input.roundWind   場風 0:東 1:南 2:西 3:北
 * @param {number}   input.seatWind    自風 0:東(親) 1:南 2:西 3:北
 * @param {0|1|2}    input.riichi      0:なし 1:立直 2:ダブル立直
 * @param {boolean}  input.ippatsu
 * @param {boolean}  input.rinshan
 * @param {boolean}  input.chankan
 * @param {boolean}  input.haitei      海底摸月（ツモ）/ 河底撈魚（ロン）
 * @param {boolean}  input.tenhou      天和（親）/ 地和（子）
 * @param {number}   input.honba
 * @param {number}   input.kyoutaku    供託リーチ棒の本数
 */
export function calculate(rawInput) {
  const input = {
    hand: [],
    winTile: null,
    melds: [],
    doraIndicators: [],
    uraIndicators: [],
    isTsumo: false,
    roundWind: 0,
    seatWind: 1,
    riichi: 0,
    ippatsu: false,
    rinshan: false,
    chankan: false,
    haitei: false,
    tenhou: false,
    honba: 0,
    kyoutaku: 0,
    ...rawInput,
  };

  let error;
  try {
    error = validate(input);
  } catch (e) {
    error = e.message;
  }
  if (error) return { ok: false, error };

  const ctx = {
    ...input,
    menzen: input.melds.every((m) => m.type === 'ankan'),
  };
  const win = tileId(input.winTile);

  // 門前部分（和了牌を含む）の枚数表
  const counts = new Array(34).fill(0);
  for (const t of [...input.hand, input.winTile]) counts[tileId(t)]++;

  const meldBlocks = input.melds.map((m) => {
    const ids = m.tiles.map(tileId).sort((a, b) => a - b);
    if (m.type === 'chi') return { kind: 'shuntsu', tile: ids[0], open: true, meld: true };
    if (m.type === 'pon') return { kind: 'koutsu', tile: ids[0], open: true, meld: true };
    return { kind: 'kantsu', tile: ids[0], open: m.type === 'minkan', meld: true };
  });

  // 役の判定に使う牌（槓子も3枚分で十分）
  const allIds = [];
  counts.forEach((c, id) => {
    for (let i = 0; i < c; i++) allIds.push(id);
  });
  for (const b of meldBlocks) {
    if (b.kind === 'shuntsu') allIds.push(b.tile, b.tile + 1, b.tile + 2);
    else allIds.push(b.tile, b.tile, b.tile);
  }

  // 和了の候補を集める
  const candidates = [];

  // 国士無双
  if (ctx.menzen && input.melds.length === 0) {
    const yaochu = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
    const onlyYaochu = counts.every((c, id) => c === 0 || yaochu.includes(id));
    if (onlyYaochu && yaochu.every((id) => counts[id] >= 1)) {
      const thirteen = counts[win] === 2;
      candidates.push({
        shape: '国士無双',
        yakuman: [
          ...tenhouYakuman(ctx),
          thirteen ? { name: '国士無双十三面待ち', mult: 2 } : { name: '国士無双', mult: 1 },
        ],
        fu: 0,
        fuDetail: [],
      });
    }
  }

  // 九蓮宝燈（通常形の候補と並べて評価する）
  let chuuren = null;
  if (input.melds.length === 0) {
    const suit = suitOf(win);
    if (suit < 3 && counts.every((c, id) => c === 0 || suitOf(id) === suit)) {
      const base = suit * 9;
      const pattern = [3, 1, 1, 1, 1, 1, 1, 1, 3];
      if (pattern.every((n, i) => counts[base + i] >= n)) {
        const before = counts.slice();
        before[win]--;
        const pure = pattern.every((n, i) => before[base + i] === n);
        chuuren = pure ? { name: '純正九蓮宝燈', mult: 2 } : { name: '九蓮宝燈', mult: 1 };
      }
    }
  }

  // 七対子
  if (ctx.menzen && input.melds.length === 0) {
    const pairs = counts.filter((c) => c === 2).length;
    if (pairs === 7) candidates.push({ shape: '七対子', ...evaluateChiitoi(ctx, allIds) });
  }

  // 通常形（4面子1雀頭）
  for (const d of decompose(counts.slice())) {
    for (const w of waitPatterns(d, win)) {
      const r = evaluateStandard(ctx, d, w, meldBlocks, allIds);
      if (chuuren) {
        r.yakuman = [...(r.yakuman || []), chuuren];
      }
      candidates.push({ shape: '通常形', ...r });
    }
  }

  if (!candidates.length) {
    return { ok: false, error: '和了形になっていません' };
  }

  // ドラ
  const fullTiles = [
    ...input.hand,
    input.winTile,
    ...input.melds.flatMap((m) => m.tiles),
  ].map(tileId);
  const countDora = (indicators) =>
    indicators.reduce((sum, ind) => {
      const d = doraFromIndicator(tileId(ind));
      return sum + fullTiles.filter((id) => id === d).length;
    }, 0);
  const dora = countDora(input.doraIndicators);
  const ura = input.riichi ? countDora(input.uraIndicators) : 0;
  const aka = [...input.hand, input.winTile, ...input.melds.flatMap((m) => m.tiles)].filter(isRed).length;

  // 各候補の点数を出して、最も高いものを採用
  let best = null;
  for (const c of candidates) {
    let result;
    if (c.yakuman && c.yakuman.length) {
      const mult = c.yakuman.reduce((a, y) => a + y.mult, 0);
      const limit = limitOf(0, 0, mult);
      result = {
        ok: true,
        shape: c.shape,
        isYakuman: true,
        yakuman: c.yakuman,
        yaku: [],
        dora: { dora: 0, ura: 0, aka: 0 },
        han: 0,
        fu: 0,
        fuDetail: [],
        wait: c.wait ? WAIT_NAMES[c.wait] : null,
        limitName: limit.name,
        payment: payments(limit.base, ctx),
      };
    } else {
      const yakuHan = c.yaku.reduce((a, y) => a + y.han, 0);
      if (yakuHan === 0) {
        result = { ok: false, error: '役がありません（ドラだけでは和了できません）' };
      } else {
        const han = yakuHan + dora + ura + aka;
        const limit = limitOf(han, c.fu, 0);
        result = {
          ok: true,
          shape: c.shape,
          isYakuman: false,
          yakuman: [],
          yaku: c.yaku,
          dora: { dora, ura, aka },
          han,
          fu: c.fu,
          fuDetail: c.fuDetail,
          wait: c.wait ? WAIT_NAMES[c.wait] : null,
          limitName: limit.name,
          payment: payments(limit.base, ctx),
        };
      }
    }
    if (!best || better(result, best)) best = result;
  }
  return best;
}

function better(a, b) {
  if (a.ok !== b.ok) return a.ok;
  if (!a.ok) return false;
  if (a.payment.points !== b.payment.points) return a.payment.points > b.payment.points;
  if (a.han !== b.han) return a.han > b.han;
  return a.fu > b.fu;
}
