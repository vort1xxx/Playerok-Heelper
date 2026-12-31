import test from 'node:test';
import assert from 'node:assert/strict';
import { CalculatorView } from './calculator.js';

function fakeNode() {
  const values = new Set();
  return {
    value: '', checked: false, textContent: '', hidden: false,
    classList: {
      remove(name) { values.delete(name); },
      toggle(name, enabled) { enabled ? values.add(name) : values.delete(name); },
      contains(name) { return values.has(name); },
    },
  };
}

function fixture(amount, percent, extra = '') {
  const ids = new Map([
    '#calcAmount', '#extraDeduct',
    '#calcFinal', '#calcRoi', '#calcFinalBox', '#calcHint',
    '#calcReset',
  ].map(id => [id, fakeNode()]));
  const radios = [10, 20].map(value => ({ ...fakeNode(), value: String(value), checked: percent === value }));
  ids.get('#calcAmount').value = String(amount);
  ids.get('#extraDeduct').value = String(extra);
  const view = new CalculatorView({
    root: { querySelector: id => ids.get(id), querySelectorAll: selector => {
      assert.equal(selector, 'input[name="feePercent"]');
      return radios;
    }},
    store: { getSettings: () => { throw Error('recalculation must not read storage'); }},
    toast: null,
  });
  view.cacheDom();
  view.recalculate();
  return view.dom;
}
function money(node) {
  return Number(node.textContent.split('(')[0].replace(/[\s₽−]/gu, '').replace(',', '.'));
}
function rounded(value) { return Math.round((value + Number.EPSILON) * 100) / 100; }

const tierAmounts = [90, 199, 199.99, 200, 499, 499.99, 500, 999, 999.99, 1000, 2499, 2499.99, 2500, 4999, 4999.99, 5000, 9999, 9999.99, 10000, 10000.01, 1000000];
for (const [percent, fees] of [
  [10, [9,9,9,15,15,15,19,19,19,25,25,25,37,37,37,49,49,49,99,99,99]],
  [20, [15,15,15,25,25,25,37,37,37,49,49,49,75,75,75,99,99,99,149,149,149]],
]) {
  for (const [i, amount] of tierAmounts.entries()) {
    test(`Premium publication: ${percent}% at ${amount} ₽`, () => {
      const dom = fixture(amount, percent);
      assert.equal(money(dom.final), rounded(amount * (1-percent/100) * .96 - fees[i]));
      assert.equal(dom.hint.hidden, true);
    });
  }
}
test('10% and 4% follow the initial formula order with purchase cost', () => {
  const d = fixture(845, 10, 500);
  assert.equal(money(d.final), 211.08);
  // Return on purchase cost is net profit divided by purchase cost.
  assert.equal(d.roi.textContent, '42,22%');
});
test('20% commission with decimal amount and Russian input', () => {
  const d=fixture('2 500,01',20,'100,50');
  assert.equal(money(d.final),1744.51);
  assert.equal(d.roi.textContent, '1 735,83%');
});
test('below minimum remains first tier with warning', () => {
  for (const [percent, fee] of [[10,9],[20,15]]) {
    const d=fixture(89.99,percent);
    assert.equal(money(d.final),rounded(89.99*(1-percent/100)*.96-fee));
    assert.equal(d.hint.hidden,false);
  }
});
test('invalid inputs retain clear state', () => {
  for (const input of ['', '0', '-10', 'abc']) {
    const d=fixture(input,10);
    assert.equal(d.final.textContent,'0,00 ₽');
    assert.equal(d.roi.textContent,'—');
    assert.equal(d.hint.hidden,true);
  }
});
test('no valid purchase still suppresses ROI', () => {
  for(const extra of ['', '0', '-5', 'x']) {
    const d=fixture(100, 10, extra);
    assert.equal(d.roi.textContent, '—');
    assert.equal(money(d.final), 77.4);
  }
});
test('negative profit retains indicator', () => {
  const d=fixture(100, 20, 200);
  assert.equal(d.finalBox.classList.contains('is-negative'), true);
  assert.ok(d.final.textContent.includes('-') || d.final.textContent.includes('−'));
  assert.equal(d.roi.textContent, '-69,10%');
});

test('250 ₽ sale, 160 ₽ purchase, 41 ₽ profit → 25.63% return', () => {
  const d=fixture(250,10,160);
  assert.equal(money(d.final),41);
  assert.equal(d.roi.textContent,'25,63%');
});
test('break-even return is zero, not missing', () => {
  const d=fixture(250,10,201);
  assert.equal(money(d.final),0);
  assert.equal(d.roi.textContent,'0,00%');
});
test('sub-kopeck purchase does not divide by zero', () => {
  const d=fixture(250,10,'0,001');
  assert.equal(d.roi.textContent,'—');
});
