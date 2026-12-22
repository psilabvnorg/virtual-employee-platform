import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error hàm Vercel viết bằng JS
import { handle } from '../../../api/extract.js';
import { buildExtractRequest, cashTxRecords, defaultCompany, normalizeExtraction } from '../src/index.ts';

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

const call = async (env: Record<string, string>, email: string, ai = { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(raw) }] }) => {
  let status = 0;
  let body: any;
  let aiCalls = 0;
  const res = { setHeader() {}, status(s: number) { status = s; return { json: (b: unknown) => (body = b), end() {} }; } };
  const fetchImpl = async (url: string) => {
    if (url.includes('tokeninfo')) return Response.json({ aud: '6665982716-rf2fkpiklpfnnr14sdu357it55b4rcob.apps.googleusercontent.com' });
    if (url.includes('/drive/')) return Response.json({ user: { emailAddress: email } });
    aiCalls++;
    return Response.json(ai);
  };
  await handle({ method: 'POST', headers: { authorization: 'Bearer t' }, body: { images: ['AAAA'], flow: 'Chi', tags: ctx.tags } }, res, { env, fetchImpl });
  return { status, body, aiCalls };
};

test('api/extract: chưa cấu hình → 503; email lạ → 403 không gọi AI; đúng → trả trường', async () => {
  const env = { ANTHROPIC_API_KEY: 'k', OCR_ALLOWED_EMAILS: 'a@x.vn,@cty.vn' };
  assert.equal((await call({}, 'a@x.vn')).status, 503);
  const no = await call(env, 'z@x.vn');
  assert.deepEqual([no.status, no.aiCalls], [403, 0]);
  const ok = await call(env, 'b@cty.vn');
  assert.equal(ok.status, 200);
  assert.equal(ok.body.fields.amount, 540000);
  assert.equal((await call(env, 'a@x.vn', { stop_reason: 'max_tokens', content: [] })).status, 502);
});
