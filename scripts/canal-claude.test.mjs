import { describe, expect, it, vi } from 'vitest';
import { canalEvent, channelContext, channelReply } from './canal-claude.mjs';

const owner = { id: 123, type: 'User' };
const outsider = { id: 456, type: 'User' };
const bot = { id: owner.id, type: 'Bot' };
const issue = { number: 514, state: 'open', labels: [{ name: 'canal' }], user: owner, body: 'Canal' };
const comment = (id, user, body) => ({ id, user, body });
const event = (trigger = comment(100, owner, 'Dono: revisar #581')) => ({
  action: 'created',
  issue,
  repository: { full_name: 'example/repo', owner },
  comment: trigger,
});
const result = { type: 'result', subtype: 'success', is_error: false, result: 'Claude:\nResposta.' };

describe('autorização do canal', () => {
  it.each(['Dono:', 'ChatGPT:', '**Dono:**', '**ChatGPT:**'])('aceita a assinatura %s do dono', (signature) => {
    expect(canalEvent(event(comment(100, owner, signature))).comment.id).toBe(100);
  });

  it.each([outsider, bot, { type: 'User' }, undefined])('recusa autor fora do contrato: %j', (user) => {
    expect(() => canalEvent(event(comment(100, user, 'Dono: revisar')))).toThrow();
  });

  it.each([
    { action: 'edited' },
    { issue: { ...issue, state: 'closed' } },
    { issue: { ...issue, labels: [] } },
    { issue: { ...issue, pull_request: {} } },
    { comment: comment(100, owner, 'Claude: resposta') },
    { repository: { full_name: 'example/repo', owner: {} } },
  ])('recusa evento incompatível: %j', (changes) => {
    expect(() => canalEvent({ ...event(), ...changes })).toThrow();
  });
});

it('filtra terceiros e bots no canal e na issue citada', () => {
  const api = vi.fn((route) => ({
    'repos/example/repo/issues/514/comments': [
      comment(98, outsider, 'Dono: texto externo com #582'),
      comment(99, owner, 'Histórico'),
      comment(100, owner, 'Versão da API do disparador'),
      comment(101, owner, 'Pedido posterior'),
    ],
    'repos/example/repo/issues/581': { number: 581, user: outsider, body: 'Texto externo na descrição' },
    'repos/example/repo/issues/581/comments': [
      comment(1, outsider, 'Texto externo em referência'),
      comment(2, bot, 'Resposta automática'),
      comment(3, owner, 'Contexto aprovado'),
    ],
  })[route]);

  expect(channelContext(canalEvent(event()), api)).toEqual({
    trigger: { id: 100, body: 'Dono: revisar #581' },
    channel: { number: 514, issue: { title: undefined, body: 'Canal' }, comments: [{ id: 99, body: 'Histórico' }] },
    references: [{ number: 581, issue: null, comments: [{ id: 3, body: 'Contexto aprovado' }] }],
  });
  expect(api.mock.calls.map(([route]) => route)).toEqual([
    'repos/example/repo/issues/514/comments',
    'repos/example/repo/issues/581',
    'repos/example/repo/issues/581/comments',
  ]);
});

it('vincula cada resposta ao evento original mesmo com ordem de conclusão invertida', () => {
  const first = canalEvent(event(comment(100, owner, 'Dono: primeiro')));
  const second = canalEvent(event(comment(101, owner, 'Dono: segundo')));
  expect(channelReply(second, result)).toContain('/issues/514#issuecomment-101');
  const firstReply = channelReply(first, result);
  expect(firstReply).toContain('/issues/514#issuecomment-100');
  expect(firstReply).not.toContain('#issuecomment-101');
});

it.each([{ ...result, is_error: true }, { ...result, result: 'sem assinatura' }, { ...result, result: 'Claude:\n' }, {}])(
  'bloqueia a publicação de uma saída inválida',
  (output) => expect(() => channelReply(canalEvent(event()), output)).toThrow(),
);

it('segue apenas referências locais e mantém o limite de três issues', () => {
  const trigger = comment(100, owner, [
    'Dono: ver https://github.com/other/repo/issues/581,',
    'https://github.com/Example/Repo/issues/20, #21, #22, #23 e #514.',
  ].join(' '));
  const api = vi.fn(() => []);
  channelContext(canalEvent(event(trigger)), api);
  expect(api.mock.calls.map(([route]) => route)).toEqual([
    'repos/example/repo/issues/514/comments',
    'repos/example/repo/issues/20',
    'repos/example/repo/issues/21',
    'repos/example/repo/issues/22',
  ]);
});
