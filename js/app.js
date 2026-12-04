import { calculate, tileId, isRed } from './mahjong.js';

// ---------- 状態 ----------

const initialState = () => ({
  hand: [],
  win: null,
  melds: [],
  dora: [],
  ura: [],
  mode: 'hand',
  meldType: 'pon',
  pending: [],
  message: '',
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
});

let state = initialState();

const MELD_SIZE = { chi: 3, pon: 3, minkan: 4, ankan: 4 };
const MELD_NAMES = { chi: 'チー', pon: 'ポン', minkan: '明槓', ankan: '暗槓' };
const MODE_HINTS = {
  hand: '手牌を選んでください。最後の1枚は自動で「和了牌」になります',
  meld: '鳴いた面子の牌を選んでください',
  dora: 'ドラ表示牌（ドラの1つ前の牌）を選んでください',
  ura: '裏ドラ表示牌を選んでください（リーチ時のみ有効）',
};

const handCapacity = () => 13 - state.melds.length * 3;

// ---------- 牌の表示 ----------

const NUM_KANJI = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const SUIT_KANJI = { m: '萬', p: '筒', s: '索' };
const HONORS = ['東', '南', '西', '北', '白', '發', '中'];

function tileButton(str, { onClick, disabled = false, extraClass = '' } = {}) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `tile ${extraClass}`.trim();
  const suit = str[1];
  if (suit === 'z') {
    const n = Number(str[0]);
    b.classList.add('honor', `z${n}`);
    b.innerHTML = `<span class="face">${HONORS[n - 1]}</span>`;
  } else {
    const n = str[0] === '0' ? 5 : Number(str[0]);
    b.classList.add(`suit-${suit}`);
    if (isRed(str)) b.classList.add('red');
    b.innerHTML = `<span class="num">${NUM_KANJI[n - 1]}</span><span class="suit">${SUIT_KANJI[suit]}</span>`;
  }
  b.setAttribute('aria-label', tileName(str));
  b.disabled = disabled;
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

function tileName(str) {
  if (str[1] === 'z') return HONORS[Number(str[0]) - 1];
  const n = str[0] === '0' ? 5 : Number(str[0]);
  return `${isRed(str) ? '赤' : ''}${NUM_KANJI[n - 1]}${SUIT_KANJI[str[1]]}`;
}

const sortKey = (str) => tileId(str) * 2 + (isRed(str) ? 1 : 0);
const sortTiles = (arr) => arr.slice().sort((a, b) => sortKey(a) - sortKey(b));

// 1種類あたり4枚、赤5は1枚まで
function usedCount(str) {
  const id = tileId(str);
  const all = [
    ...state.hand,
    ...(state.win ? [state.win] : []),
    ...state.melds.flatMap((m) => m.tiles),
    ...state.pending,
    ...state.dora,
    ...state.ura,
  ];
  const sameKind = all.filter((t) => tileId(t) === id).length;
  if (isRed(str) && all.includes(str)) return 4; // 赤5は1枚使えば上限
  return sameKind;
}

// ---------- 入力操作 ----------

function onPaletteTap(str) {
  state.message = '';
  switch (state.mode) {
    case 'hand':
      if (state.hand.length < handCapacity()) {
        state.hand.push(str);
      } else if (!state.win) {
        state.win = str;
      } else {
        state.message = '手牌がいっぱいです。取り消したい牌をタップしてください';
      }
      break;
    case 'meld':
      addPendingMeldTile(str);
      break;
    case 'dora':
      if (state.dora.length < 5) state.dora.push(str);
      else state.message = 'ドラ表示牌は5枚までです';
      break;
    case 'ura':
      if (state.ura.length < 5) state.ura.push(str);
      else state.message = '裏ドラ表示牌は5枚までです';
      break;
  }
  render();
}

function addPendingMeldTile(str) {
  if (state.melds.length >= 4) {
    state.message = '副露は4つまでです';
    return;
  }
  state.pending.push(str);
  const size = MELD_SIZE[state.meldType];
  if (state.pending.length < size) return;

  const ids = state.pending.map(tileId).sort((a, b) => a - b);
  let valid;
  if (state.meldType === 'chi') {
    valid = ids[0] < 27 && Math.floor(ids[0] / 9) === Math.floor(ids[2] / 9) && ids[1] === ids[0] + 1 && ids[2] === ids[0] + 2;
  } else {
    valid = ids.every((id) => id === ids[0]);
  }
  if (!valid) {
    state.message =
      state.meldType === 'chi' ? 'チーは同じ種類の連続した3枚を選んでください' : '同じ牌を選んでください';
    state.pending = [];
    return;
  }
  const newCapacity = 13 - (state.melds.length + 1) * 3;
  if (state.hand.length > newCapacity) {
    state.message = `副露を追加するには、手牌を${newCapacity}枚以下に減らしてください`;
    state.pending = [];
    return;
  }
  state.melds.push({ type: state.meldType, tiles: sortTiles(state.pending) });
  state.pending = [];
}

function removeFrom(listName, index) {
  state[listName].splice(index, 1);
  state.message = '';
  render();
}

// ---------- 描画 ----------

const $ = (id) => document.getElementById(id);

function renderTiles(container, tiles, onRemove, extraClass = '') {
  container.replaceChildren(
    ...tiles.map((t, i) => tileButton(t, { onClick: () => onRemove(i), extraClass })),
  );
}

function renderHand() {
  // 手牌は並べ替えて表示する（取り消しは元の配列の位置で行う）
  const order = state.hand.map((t, i) => ({ t, i })).sort((a, b) => sortKey(a.t) - sortKey(b.t));
  $('hand').replaceChildren(
    ...order.map(({ t, i }) => tileButton(t, { onClick: () => removeFrom('hand', i) })),
  );
  if (state.hand.length === 0) $('hand').innerHTML = '<span class="placeholder">未入力</span>';

  $('win').replaceChildren(
    state.win
      ? tileButton(state.win, {
          extraClass: 'win',
          onClick: () => {
            state.win = null;
            render();
          },
        })
      : Object.assign(document.createElement('span'), { className: 'tile empty', textContent: '？' }),
  );

  $('hand-count').textContent = `${state.hand.length + (state.win ? 1 : 0)} / ${handCapacity() + 1}枚`;

  const meldEls = state.melds.map((m, i) => {
    const wrap = document.createElement('button');
    wrap.type = 'button';
    wrap.className = 'meld';
    wrap.setAttribute('aria-label', `${MELD_NAMES[m.type]}を取り消す`);
    const label = document.createElement('span');
    label.className = 'meld-label';
    label.textContent = MELD_NAMES[m.type];
    const tiles = document.createElement('span');
    tiles.className = 'tiles small';
    m.tiles.forEach((t, j) => {
      const el = tileButton(t, {
        extraClass: m.type === 'ankan' && (j === 0 || j === 3) ? 'back' : '',
      });
      el.tabIndex = -1;
      el.setAttribute('aria-hidden', 'true');
      tiles.append(el);
    });
    wrap.append(label, tiles);
    wrap.addEventListener('click', () => {
      state.melds.splice(i, 1);
      render();
    });
    return wrap;
  });
  if (state.pending.length) {
    const wrap = document.createElement('div');
    wrap.className = 'meld pending';
    wrap.innerHTML = `<span class="meld-label">${MELD_NAMES[state.meldType]} 入力中</span>`;
    const tiles = document.createElement('span');
    tiles.className = 'tiles small';
    state.pending.forEach((t, j) => tiles.append(tileButton(t, { onClick: () => removeFrom('pending', j) })));
    wrap.append(tiles);
    meldEls.push(wrap);
  }
  $('melds').replaceChildren(...meldEls);
  $('melds').hidden = meldEls.length === 0;

  renderTiles($('dora'), state.dora, (i) => removeFrom('dora', i));
  renderTiles($('ura'), state.ura, (i) => removeFrom('ura', i));
  if (!state.dora.length) $('dora').innerHTML = '<span class="placeholder">なし</span>';
  if (!state.ura.length) $('ura').innerHTML = '<span class="placeholder">なし</span>';
  $('ura-wrap').hidden = state.riichi === 0;
}

function renderPalette() {
  const rows = [
    ['1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m', '0m'],
    ['1p', '2p', '3p', '4p', '5p', '6p', '7p', '8p', '9p', '0p'],
    ['1s', '2s', '3s', '4s', '5s', '6s', '7s', '8s', '9s', '0s'],
    ['1z', '2z', '3z', '4z', '5z', '6z', '7z'],
  ];
  $('palette').replaceChildren(
    ...rows.map((row) => {
      const r = document.createElement('div');
      r.className = 'palette-row';
      row.forEach((t) =>
        r.append(tileButton(t, { onClick: () => onPaletteTap(t), disabled: usedCount(t) >= 4 })),
      );
      return r;
    }),
  );
}

function renderControls() {
  document.querySelectorAll('#mode-tabs [data-mode]').forEach((b) => {
    const active = b.dataset.mode === state.mode;
    b.setAttribute('aria-selected', String(active));
    b.classList.toggle('active', active);
  });
  $('meld-types').hidden = state.mode !== 'meld';
  document.querySelectorAll('#meld-types [data-meld]').forEach((b) => {
    b.classList.toggle('active', b.dataset.meld === state.meldType);
  });

  let hint = MODE_HINTS[state.mode];
  if (state.mode === 'meld') {
    hint = `${MELD_NAMES[state.meldType]}：${MELD_SIZE[state.meldType]}枚選んでください`;
  }
  $('mode-hint').textContent = state.message || hint;
  $('mode-hint').classList.toggle('warn', Boolean(state.message));

  document.querySelectorAll('.segmented[data-name]').forEach((group) => {
    const value = String(state[group.dataset.name]);
    group.querySelectorAll('button').forEach((b) => {
      const active = b.dataset.value === value;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
  });
  document.querySelectorAll('input[type=checkbox][data-name]').forEach((c) => {
    c.checked = state[c.dataset.name];
  });
  document.querySelectorAll('input[type=number][data-name]').forEach((n) => {
    if (document.activeElement !== n) n.value = state[n.dataset.name];
  });
  $('haitei-label').textContent = state.isTsumo ? '海底摸月' : '河底撈魚';
  $('tenhou-label').textContent = state.seatWind === 0 ? '天和' : '地和';
}

function renderResult() {
  const el = $('result');
  const r = calculate({
    hand: state.hand,
    winTile: state.win,
    melds: state.melds,
    doraIndicators: state.dora,
    uraIndicators: state.ura,
    isTsumo: state.isTsumo,
    roundWind: state.roundWind,
    seatWind: state.seatWind,
    riichi: state.riichi,
    ippatsu: state.ippatsu,
    rinshan: state.rinshan,
    chankan: state.chankan,
    haitei: state.haitei,
    tenhou: state.tenhou,
    honba: state.honba,
    kyoutaku: state.kyoutaku,
  });

  if (!r.ok) {
    el.className = 'card result pending';
    el.innerHTML = `<p class="result-message">${escapeHtml(r.error)}</p>`;
    return;
  }

  el.className = 'card result done';
  const dealer = state.seatWind === 0;
  const who = `${dealer ? '親' : '子'}の${state.isTsumo ? 'ツモ' : 'ロン'}`;
  const p = r.payment;

  let payLines = '';
  if (p.kind === 'tsumo') {
    payLines = p.detail.all !== undefined
      ? `<li>子 各${p.detail.all.toLocaleString()}点</li>`
      : `<li>親 ${p.detail.dealer.toLocaleString()}点</li><li>子 各${p.detail.child.toLocaleString()}点</li>`;
  } else {
    payLines = `<li>放銃者 ${(p.points + 300 * state.honba).toLocaleString()}点</li>`;
  }

  const summary = r.isYakuman
    ? r.limitName
    : `${r.han}翻 ${r.fu}符${r.limitName ? `（${r.limitName}）` : ''}`;

  const yakuRows = r.isYakuman
    ? r.yakuman.map((y) => `<li><span>${y.name}</span><span>${y.mult > 1 ? `${y.mult}倍役満` : '役満'}</span></li>`)
    : [
        ...r.yaku.map((y) => `<li><span>${y.name}</span><span>${y.han}翻</span></li>`),
        r.dora.dora ? `<li><span>ドラ</span><span>${r.dora.dora}翻</span></li>` : '',
        r.dora.aka ? `<li><span>赤ドラ</span><span>${r.dora.aka}翻</span></li>` : '',
        r.dora.ura ? `<li><span>裏ドラ</span><span>${r.dora.ura}翻</span></li>` : '',
      ];

  const fuRows = r.fuDetail.map((f) => `<li><span>${f.label}</span><span>${f.fu}符</span></li>`).join('');
  const extras = [];
  if (state.honba) extras.push(`${state.honba}本場`);
  if (state.kyoutaku) extras.push(`供託${state.kyoutaku}本`);

  el.innerHTML = `
    <div class="result-head">
      <span class="muted">${who}</span>
      <p class="points">${p.text}</p>
      <p class="summary">${summary}</p>
    </div>
    <ul class="list">${yakuRows.join('')}</ul>
    <div class="total">
      <span>受け取り合計${extras.length ? `（${extras.join('・')}込み）` : ''}</span>
      <strong>${p.total.toLocaleString()}点</strong>
    </div>
    <ul class="pay">${payLines}</ul>
    ${r.isYakuman ? '' : `<details><summary>符の内訳${r.wait ? `（${r.wait}）` : ''}</summary><ul class="list">${fuRows}</ul></details>`}
  `;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function render() {
  renderControls();
  renderHand();
  renderPalette();
  renderResult();
}

// ---------- イベント ----------

document.querySelectorAll('#mode-tabs [data-mode]').forEach((b) =>
  b.addEventListener('click', () => {
    state.mode = b.dataset.mode;
    state.pending = [];
    state.message = '';
    render();
  }),
);

document.querySelectorAll('#meld-types [data-meld]').forEach((b) =>
  b.addEventListener('click', () => {
    state.meldType = b.dataset.meld;
    state.pending = [];
    state.message = '';
    render();
  }),
);

document.querySelectorAll('.segmented[data-name]').forEach((group) =>
  group.querySelectorAll('button').forEach((b) =>
    b.addEventListener('click', () => {
      const name = group.dataset.name;
      const v = b.dataset.value;
      state[name] = v === 'true' ? true : v === 'false' ? false : Number(v);
      // 状況に合わない選択を外す
      if (name === 'riichi' && state.riichi === 0) {
        state.ippatsu = false;
        state.ura = [];
      }
      if (name === 'isTsumo') {
        if (state.isTsumo) state.chankan = false;
        else {
          state.rinshan = false;
          state.tenhou = false;
        }
      }
      render();
    }),
  ),
);

document.querySelectorAll('input[type=checkbox][data-name]').forEach((c) =>
  c.addEventListener('change', () => {
    state[c.dataset.name] = c.checked;
    render();
  }),
);

document.querySelectorAll('input[type=number][data-name]').forEach((n) =>
  n.addEventListener('input', () => {
    const v = Math.max(0, Math.min(99, Math.floor(Number(n.value) || 0)));
    state[n.dataset.name] = v;
    render();
  }),
);

$('clear-all').addEventListener('click', () => {
  // 場の状況（場風・自風）は残して、手牌まわりだけ消す
  const keep = { roundWind: state.roundWind, seatWind: state.seatWind };
  state = { ...initialState(), ...keep };
  render();
});

render();
