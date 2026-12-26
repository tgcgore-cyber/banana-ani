import test from 'node:test';
import assert from 'node:assert/strict';
import { foldText, highlightParts } from '../../src/shared/highlight.ts';

test('foldText ignora acentos, maiúsculas e espaços das pontas', () => {
  assert.equal(foldText('  Ação Épica  '), 'acao epica');
  assert.equal(foldText('Jujutsu Kaisen'), 'jujutsu kaisen');
  assert.equal(foldText(''), '');
  assert.equal(foldText(null), '');
  assert.equal(foldText(undefined), '');
});

test('highlightParts sem consulta devolve o texto intacto sem destaque', () => {
  assert.deepEqual(highlightParts('Aventura Estelar', ''), [{ text: 'Aventura Estelar', hit: false }]);
  assert.deepEqual(highlightParts('Aventura Estelar', '   '), [{ text: 'Aventura Estelar', hit: false }]);
  assert.deepEqual(highlightParts('', 'aventura'), []);
});

test('highlightParts destaca ignorando acentos e maiúsculas, preservando o original', () => {
  const parts = highlightParts('Ação Estelar', 'acao');
  assert.deepEqual(parts, [
    { text: 'Ação', hit: true },
    { text: ' Estelar', hit: false },
  ]);
  assert.equal(parts.map((p) => p.text).join(''), 'Ação Estelar');
});

test('highlightParts destaca múltiplos termos espalhados e repetidos', () => {
  const parts = highlightParts('Aventura: uma aventura estelar', 'AVENTURA estelar');
  assert.deepEqual(parts, [
    { text: 'Aventura', hit: true },
    { text: ': uma ', hit: false },
    { text: 'aventura', hit: true },
    { text: ' ', hit: false },
    { text: 'estelar', hit: true },
  ]);
  assert.deepEqual(
    parts.filter((p) => p.hit).map((p) => p.text),
    ['Aventura', 'aventura', 'estelar'],
  );
});

test('highlightParts mescla destaques sobrepostos ou adjacentes', () => {
  assert.deepEqual(highlightParts('Anime', 'an ani'), [
    { text: 'Ani', hit: true },
    { text: 'me', hit: false },
  ]);
});

test('highlightParts sem correspondência devolve um único trecho sem destaque', () => {
  assert.deepEqual(highlightParts('Estelar', 'xyz'), [{ text: 'Estelar', hit: false }]);
});
