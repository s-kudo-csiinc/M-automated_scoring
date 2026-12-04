// 点数計算エンジンのテスト
// 実行方法: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculate, doraFromIndicator, tileId, idToStr } from '../js/mahjong.js';

// "123m456p" のような表記を牌の配列に変換する
function t(str) {
  const out = [];
  for (const m of str.matchAll(/(\d+)([mpsz])/g)) {
    for (const d of m[1]) out.push(`${d}${m[2]}`);
  }
  return out;
}

const names = (r) => [...r.yaku, ...r.yakuman].map((y) => y.name).sort();

test('ドラ表示牌の次の牌がドラになる', () => {
  assert.equal(idToStr(doraFromIndicator(tileId('9m'))), '1m');
  assert.equal(idToStr(doraFromIndicator(tileId('4z'))), '1z'); // 北→東
  assert.equal(idToStr(doraFromIndicator(tileId('7z'))), '5z'); // 中→白
  assert.equal(idToStr(doraFromIndicator(tileId('0p'))), '6p'); // 赤5→6
});

test('平和ツモ 20符2翻 子 400・700', () => {
  const r = calculate({ hand: t('123m456p789s23s55p'), winTile: '4s', isTsumo: true, seatWind: 1 });
  assert.ok(r.ok, r.error);
  assert.deepEqual(names(r), ['平和', '門前清自摸和'].sort());
  assert.equal(r.fu, 20);
  assert.equal(r.han, 2);
  assert.deepEqual(r.payment.detail, { child: 400, dealer: 700 });
  assert.equal(r.payment.total, 1500);
});

test('立直・平和・断么九 ロン 30符3翻 子 3900', () => {
  const r = calculate({ hand: t('234m345p567s67s88p'), winTile: '8s', riichi: 1, seatWind: 1 });
  assert.ok(r.ok, r.error);
  assert.deepEqual(names(r), ['平和', '断么九', '立直'].sort());
  assert.equal(r.fu, 30);
  assert.equal(r.payment.points, 3900);
});

test('七対子 立直ツモ 25符4翻 子 1600・3200', () => {
  const r = calculate({ hand: t('11m55m22p99p33s77s1z'), winTile: '1z', isTsumo: true, riichi: 1, seatWind: 1 });
  assert.ok(r.ok, r.error);
  assert.equal(r.shape, '七対子');
  assert.equal(r.fu, 25);
  assert.equal(r.han, 4);
  assert.deepEqual(r.payment.detail, { child: 1600, dealer: 3200 });
});

test('中ポンのみ ロン 30符1翻 子 1000', () => {
  const r = calculate({
    hand: t('234m567p78s11p'),
    winTile: '9s',
    melds: [{ type: 'pon', tiles: t('777z') }],
    seatWind: 1,
  });
  assert.ok(r.ok, r.error);
  assert.deepEqual(names(r), ['役牌 中']);
  assert.equal(r.fu, 30);
  assert.equal(r.payment.points, 1000);
});

test('親のロンは1.5倍（30符3翻 親 5800）', () => {
  const r = calculate({ hand: t('234m345p567s67s88p'), winTile: '8s', riichi: 1, seatWind: 0 });
  assert.equal(r.payment.points, 5800);
});

test('役がない副露手はエラー', () => {
  const r = calculate({
    hand: t('234m567p78s11p'),
    winTile: '9s',
    melds: [{ type: 'pon', tiles: t('999m') }],
  });
  assert.equal(r.ok, false);
  assert.match(r.error, /役がありません/);
});

test('四暗刻（ツモ） 子 8000・16000', () => {
  const r = calculate({ hand: t('111m222p333s44s77z'), winTile: '7z', isTsumo: true, seatWind: 1 });
  assert.ok(r.ok, r.error);
  assert.deepEqual(names(r), ['四暗刻']);
  assert.equal(r.payment.total, 32000);
});

test('同じ形でもロンなら三暗刻・対々和・役牌 → 満貫', () => {
  const r = calculate({ hand: t('111m222p333s44s77z'), winTile: '7z', seatWind: 1 });
  assert.ok(r.ok, r.error);
  assert.deepEqual(names(r), ['三暗刻', '対々和', '役牌 中'].sort());
  assert.equal(r.limitName, '満貫');
  assert.equal(r.payment.points, 8000);
});

test('四暗刻単騎はダブル役満', () => {
  const r = calculate({ hand: t('111m222p333s444s7z'), winTile: '7z', seatWind: 1 });
  assert.equal(r.limitName, '2倍役満');
  assert.equal(r.payment.points, 64000);
});

test('国士無双 / 十三面待ち', () => {
  const single = calculate({ hand: t('19m19p19s1234566z'), winTile: '7z', seatWind: 1 });
  assert.equal(single.limitName, '役満');
  assert.equal(single.payment.points, 32000);
  const thirteen = calculate({ hand: t('19m19p19s1234567z'), winTile: '1m', seatWind: 1 });
  assert.equal(thirteen.limitName, '2倍役満');
});

test('純正九蓮宝燈', () => {
  const r = calculate({ hand: t('1112345678999m'), winTile: '5m', seatWind: 1 });
  assert.deepEqual(names(r), ['純正九蓮宝燈']);
});

test('ドラ・赤ドラ・裏ドラを数える', () => {
  const r = calculate({
    hand: t('234m340p567s67s88p'),
    winTile: '8s',
    riichi: 1,
    seatWind: 1,
    doraIndicators: ['7p'],
    uraIndicators: ['1m'],
  });
  assert.ok(r.ok, r.error);
  assert.deepEqual(r.dora, { dora: 2, ura: 1, aka: 1 });
  assert.equal(r.han, 3 + 4);
  assert.equal(r.limitName, '跳満');
  assert.equal(r.payment.points, 12000);
});

test('高目を選ぶ：一盃口より二盃口、平和形より有利な解釈', () => {
  const r = calculate({ hand: t('223344m556677p8s'), winTile: '8s', riichi: 1, seatWind: 1 });
  assert.ok(r.ok, r.error);
  assert.ok(names(r).includes('二盃口'));
  assert.ok(!names(r).includes('一盃口'));
});

test('嵌張・暗刻の符計算（40符）', () => {
  // 門前ロン30 + 暗刻(中張)4 + 嵌張2 = 36 → 40符
  const r = calculate({ hand: t('555m13p234s678s99s'), winTile: '2p', riichi: 1, seatWind: 1 });
  assert.ok(r.ok, r.error);
  assert.equal(r.fu, 40);
  assert.equal(r.payment.points, 1300);
});

test('清一色・一気通貫（門前）', () => {
  const r = calculate({ hand: t('1234567892345m'), winTile: '2m', seatWind: 1 });
  assert.ok(r.ok, r.error);
  assert.ok(names(r).includes('清一色'));
  assert.ok(names(r).includes('一気通貫'));
  assert.equal(r.limitName, '倍満'); // 清一色6 + 一気通貫2 = 8翻
});

test('本場と供託を受け取り合計に加える', () => {
  const r = calculate({ hand: t('234m345p567s67s88p'), winTile: '8s', riichi: 1, seatWind: 1, honba: 2, kyoutaku: 1 });
  assert.equal(r.payment.points, 3900);
  assert.equal(r.payment.total, 3900 + 600 + 1000);
});

test('入力チェック', () => {
  assert.match(calculate({ hand: t('123m'), winTile: '1m' }).error, /手牌があと/);
  assert.match(calculate({ hand: t('123m456p789s23s55p') }).error, /和了牌/);
  assert.match(
    calculate({ hand: t('11112345678m99p'), winTile: '1m' }).error,
    /5枚以上/,
  );
  assert.match(calculate({ hand: t('123m456p789s23s55p'), winTile: '4s', ippatsu: true }).error, /一発/);
  assert.match(calculate({ hand: t('123m456p789s23s56p'), winTile: '9s' }).error, /和了形/);
});
