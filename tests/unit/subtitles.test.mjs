import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSubtitleFilename,
  isVttContent,
  srtToVtt,
  subtitleTextToVtt,
} from '../../src/shared/subtitles.ts';

const SRT = '\uFEFF1\r\n00:00:01,000 --> 00:00:03,500\r\nOlá\r\n\r\n2\r\n00:01:02,250 --> 00:01:04,000\r\nLinha 1\r\nLinha 2\r\n';

test('srtToVtt converte timestamps, remove BOM/CRLF e numeração de cue', () => {
  const vtt = srtToVtt(SRT);
  assert.ok(vtt.startsWith('WEBVTT\n\n'));
  assert.ok(vtt.includes('00:00:01.000 --> 00:00:03.500\nOlá'));
  assert.ok(vtt.includes('00:01:02.250 --> 00:01:04.000\nLinha 1\nLinha 2'));
  assert.ok(!vtt.includes('\r'));
  assert.ok(!vtt.includes('\uFEFF'));
  assert.ok(!vtt.includes(',000'));
  // Nenhum bloco de cue começa com o índice numérico original
  const blocks = vtt.split(/\n{2,}/).slice(1);
  assert.equal(blocks.length, 2);
  assert.ok(blocks.every((b) => !/^\d+\n/.test(b)));
});

test('srtToVtt aceita timestamps curtos mm:ss,ms', () => {
  const vtt = srtToVtt('1\n00:05,000 --> 00:07,500\nOi\n');
  assert.ok(vtt.includes('00:00:05.000 --> 00:00:07.500\nOi'));
});

test('srtToVtt devolve WebVTT existente sem alterar', () => {
  const vtt = 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nOi\n';
  assert.equal(srtToVtt(vtt), vtt);
  assert.equal(srtToVtt('\uFEFFWEBVTT\n\n00:00:01.000 --> 00:00:02.000\nOi\n'), vtt);
});

test('srtToVtt lida com texto vazio ou sem timestamps', () => {
  assert.ok(srtToVtt('').startsWith('WEBVTT'));
  assert.ok(srtToVtt('texto sem tempos').startsWith('WEBVTT'));
  assert.equal(srtToVtt(null), 'WEBVTT\n\n\n');
});

test('isSubtitleFilename aceita apenas .srt e .vtt (sem diferenciar maiúsculas)', () => {
  for (const name of ['legenda.srt', 'LEGENDA.VTT', ' filme.pt-br.srt ', 'a.b.vtt']) {
    assert.equal(isSubtitleFilename(name), true, name);
  }
  for (const name of ['legenda.ass', 'legenda.ssa', 'srt', 'video.mp4', 'legenda.srt.bak', '', null, undefined]) {
    assert.equal(isSubtitleFilename(name), false, String(name));
  }
});

test('subtitleTextToVtt e isVttContent reconhecem SRT e WebVTT', () => {
  const srtVtt = subtitleTextToVtt('episodio.srt', SRT);
  assert.ok(srtVtt.startsWith('WEBVTT\n\n'));
  assert.ok(srtVtt.includes('00:00:01.000 --> 00:00:03.500'));
  const webVtt = 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nOi\n';
  assert.equal(subtitleTextToVtt('episodio.vtt', webVtt), webVtt);
  assert.equal(isVttContent(webVtt), true);
  assert.equal(isVttContent('\uFEFF  WEBVTT\n\n'), true);
  assert.equal(isVttContent(SRT), false);
  assert.equal(isVttContent(''), false);
});
