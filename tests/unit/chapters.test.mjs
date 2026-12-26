import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chapterNumberValue,
  filterChapters,
  findNewChapters,
  pickLatestChapter,
  sortChapters,
} from '../../src/shared/chapters.ts';

const ch = (id, title, number, scanlator) => ({ id, title, number, scanlator });

test('chapterNumberValue extrai o número do campo number ou do título', () => {
  assert.equal(chapterNumberValue({ number: '12.5', title: 'Capítulo 12' }), 12.5);
  assert.equal(chapterNumberValue({ number: '', title: 'Capítulo 7 — Reencontro' }), 7);
  assert.equal(chapterNumberValue({ title: 'Cap. 3,5' }), 3.5);
  assert.equal(chapterNumberValue({ number: '0' }), 0);
  assert.equal(chapterNumberValue({ title: 'Extra de verão' }), null);
  assert.equal(chapterNumberValue({ id: 'ch-042' }), null);
});

test('filterChapters busca por título, número e scanlator sem diferenciar acentos', () => {
  const list = [
    ch('c1', 'Capítulo 1 — Ação', '1', 'Scan Ação'),
    ch('c2', 'Capítulo 2 — Romance', '2', 'Scan Sol'),
    ch('c10', 'Capítulo 10 — Final', '10', 'Scan Sol'),
  ];
  assert.deepEqual(filterChapters(list, 'acao').map((c) => c.id), ['c1']);
  assert.deepEqual(filterChapters(list, 'CAPITULO 2').map((c) => c.id), ['c2']);
  assert.deepEqual(filterChapters(list, 'capitulo scan sol').map((c) => c.id), ['c2', 'c10']);
  assert.deepEqual(filterChapters(list, 'inexistente'), []);
  const all = filterChapters(list, '   ');
  assert.deepEqual(all.map((c) => c.id), ['c1', 'c2', 'c10']);
  assert.notEqual(all, list, 'devolve uma cópia');
});

test('sortChapters ordena por número em asc/desc e mantém capítulos sem número no final', () => {
  const list = [
    ch('c10', 'Capítulo 10'),
    ch('c2', 'Capítulo 2'),
    ch('extra', 'Extra'),
    ch('c1', 'Capítulo 1'),
    ch('c3a', 'Capítulo 3'),
    ch('c3b', 'Capítulo 3 — bônus'),
  ];
  assert.deepEqual(sortChapters(list, 'asc').map((c) => c.id), ['c1', 'c2', 'c3a', 'c3b', 'c10', 'extra']);
  assert.deepEqual(sortChapters(list, 'desc').map((c) => c.id), ['c10', 'c3a', 'c3b', 'c2', 'c1', 'extra']);
  assert.equal(sortChapters(list, 'asc')[0], list[3], 'não muta os itens originais');
  assert.deepEqual(list.map((c) => c.id), ['c10', 'c2', 'extra', 'c1', 'c3a', 'c3b'], 'não muta a lista');
});

test('pickLatestChapter escolhe o maior número; sem números usa o primeiro', () => {
  assert.equal(pickLatestChapter([]), null);
  const list = [ch('a', 'Capítulo 1'), ch('c', 'Capítulo 10'), ch('b', 'Capítulo 2')];
  assert.equal(pickLatestChapter(list).id, 'c');
  assert.equal(pickLatestChapter([ch('x', 'Extra A'), ch('y', 'Extra B')]).id, 'x');
  assert.equal(pickLatestChapter([ch('n', 'Capítulo 2'), ch('m', 'Extra')]).id, 'n');
});

test('findNewChapters usa a linha de base e lista capítulos mais novos em ordem decrescente', () => {
  const desc = [ch('3', 'Capítulo 3'), ch('2', 'Capítulo 2'), ch('1', 'Capítulo 1')];
  assert.deepEqual(findNewChapters(desc, null), []);
  assert.deepEqual(findNewChapters(desc, undefined), []);
  assert.deepEqual(findNewChapters(desc, ''), []);
  assert.deepEqual(findNewChapters(desc, '3'), []);
  assert.deepEqual(findNewChapters(desc, '2').map((c) => c.id), ['3']);
  assert.deepEqual(findNewChapters(desc, '1').map((c) => c.id), ['3', '2']);
  const asc = [ch('1', 'Capítulo 1'), ch('2', 'Capítulo 2'), ch('3', 'Capítulo 3')];
  assert.deepEqual(findNewChapters(asc, '1').map((c) => c.id), ['3', '2']);
  assert.deepEqual(findNewChapters(asc, 'desconhecido').map((c) => c.id), ['3']);
});

test('findNewChapters sem número assume a ordem da fonte (mais recente primeiro)', () => {
  const list = [ch('a', 'Extra A'), ch('b', 'Extra B'), ch('c', 'Extra C')];
  assert.deepEqual(findNewChapters(list, 'a'), []);
  assert.deepEqual(findNewChapters(list, 'c').map((c) => c.id), ['a', 'b']);
});
