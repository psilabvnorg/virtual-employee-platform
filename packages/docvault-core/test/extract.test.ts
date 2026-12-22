import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildExtractRequest, cashTxRecords, defaultCompany, looksLikeApiKey, normalizeExtraction, requestExtraction } from '../src/index.ts';

const ctx = { flow: 'Chi' as const, today: '20261222', tags: [{ id: 'xang', label: 'Xăng' }], company: { name: 'Công ty Tôi', taxCode: '0101' } };
const raw = {
  date: '2026-12-20', sellerName: 'Cây xăng A', sellerTaxCode: '0202', buyerName: 'Công ty Tôi', buyerTaxCode: '0101',
  total: 540000, netAmount: 500000, vatAmount: 40000, vatRate: '8%', invoiceSeries: '1C26TAA', invoiceNumber: '123',
  summary: 'Xăng RON95', tag: 'xang', currency: 'VND', isVatInvoice: true,
};

test('normalizeExtraction: điền đúng trường, đối tác là bên còn lại', () => {
  const f = normalizeExtraction(raw, ctx);
  assert.equal(f.date, '20261220');
  assert.equal(f.party, 'Cây xăng A');
  assert.equal(f.vatRate, '8');
  assert.equal(f.vatAmount, 40000);
  assert.equal(f.tag, 'xang');
  assert.deepEqual(f.warnings, []);
  assert.equal(normalizeExtraction(raw, { ...ctx, flow: 'Thu' }).party, 'Cây xăng A');
});

test('normalizeExtraction: ngày tương lai, ngoại tệ, tag lạ, tổng không khớp', () => {
  const f = normalizeExtraction({ ...raw, date: '2027-01-01', tag: 'la', total: 600000 }, ctx);
  assert.equal(f.date, undefined);
  assert.equal(f.tag, undefined);
  assert.equal(f.vatAmount, undefined);
  assert.equal(f.warnings.length, 3);
  assert.equal(normalizeExtraction({ ...raw, currency: 'USD' }, ctx).amount, undefined);
});

test('thuế in trên hoá đơn và số hoá đơn được lưu vào sổ', () => {
  const r = cashTxRecords(defaultCompany({ name: 'A' }), { id: 'o1', flow: 'Chi', kind: 'inv', date: '20261220', amount: 540000, memo: 'x', vatRate: '8', vatAmount: 40001, invoiceNumber: '123' });
  assert.equal(r.purchases[0].vat, 40001);
  assert.equal(r.purchases[0].number, '123');
  assert.ok(buildExtractRequest(['AAAA'], ctx).output_config);
});

const run = (status: number, body: unknown) => {
  let seen: any;
  const fetchImpl = (async (url: string, init: any) => {
    seen = { url, ...init };
    return Response.json(body, { status });
  }) as typeof fetch;
  const result = requestExtraction({ apiKey: ' sk-ant-test ', fetch: fetchImpl, now: new Date('2026-12-22T00:00:00Z') }, { images: ['A', 'B', 'C', 'D'], flow: 'Chi', tags: ctx.tags });
  return { result, seen: () => seen };
};

test('requestExtraction: gọi thẳng Claude bằng key của người dùng, tối đa 3 ảnh', async () => {
  const ok = run(200, { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(raw) }] });
  assert.equal((await ok.result).amount, 540000);
  assert.equal(ok.seen().url, 'https://api.anthropic.com/v1/messages');
  assert.equal(ok.seen().headers['x-api-key'], 'sk-ant-test');
  assert.equal(JSON.parse(ok.seen().body).messages[0].content.filter((c: any) => c.type === 'image').length, 3);
  await assert.rejects(run(401, {}).result, /API key không đúng/);
  await assert.rejects(run(200, { stop_reason: 'max_tokens', content: [] }).result, /Không đọc được/);
  assert.equal(looksLikeApiKey('abc'), false);
  assert.equal(looksLikeApiKey(`sk-ant-${'x'.repeat(30)}`), true);
});
