'use strict';
// Ánh xạ hợp đồng / hoá đơn trong phần mềm sang quy tắc lưu trữ chung với app Doc Vault (docvault-core):
//   PSI_DOCS/Hop_dong_va_hoa_don/<năm>/<Qn>/<yyyymmdd>_<name>-<type>-<loại giấy tờ>.pdf
const core = require('docvault-core');

const TIME_ZONE = 'Asia/Ho_Chi_Minh';
const CONTRACT_DOC_TYPES = ['hop_dong', 'phu_luc_hop_dong'];

// Loại hợp đồng (danh mục trong Thiết lập) → type tag mặc định. Mẫu hợp đồng thuộc loại nào thì
// hợp đồng soạn từ mẫu đó có tag tương ứng (vd. mẫu lao động → lao_dong, mẫu thuê xe → thue_tai_san).
const CATEGORY_TAGS = {
  'lao dong': 'lao_dong',
  'thue tai san': 'thue_tai_san',
  'cho thue xe': 'thue_tai_san',
  'thue xe': 'thue_tai_san',
  'thue van phong': 'thue_tai_san',
  'xang': 'xang',
  'xang dau': 'xang',
  'an uong': 'an_uong',
};

function defaultTagFor(category) {
  return CATEGORY_TAGS[core.slugify(category).replace(/_/g, ' ')] || '';
}

/** Ngày (yyyymmdd, giờ Việt Nam) từ chuỗi ISO / yyyy-mm-dd. */
function ymd(value) {
  if (!value) return core.toYmd(new Date(), TIME_ZONE);
  return core.toYmd(String(value), TIME_ZONE);
}

/** Thời điểm hợp đồng điện tử được ký đủ hai bên (chữ ký sau cùng), hoặc null. */
function completedAt(sigs) {
  const sides = new Set(sigs.map((s) => s.side));
  if (!sides.has('A') || !sides.has('B')) return null;
  return sigs.map((s) => s.signed_at).sort().pop();
}

function contractTag(c) {
  return c.type_tag || defaultTagFor(c.category);
}
function contractName(c) {
  return c.doc_name || c.partner_name || c.title;
}

/**
 * Meta lưu trữ của hợp đồng, hoặc null nếu chưa đến lúc đưa lên Drive:
 * - hợp đồng điện tử: chỉ khi đã ký đủ 2 bên; ngày trong tên file = ngày ký xong
 * - bản scan: ngay khi tải lên; ngày = ngày ký (không có thì ngày tải lên)
 */
function contractDocMeta(c, sigs = []) {
  let date;
  if (c.kind === 'electronic') {
    const done = completedAt(sigs);
    if (!done) return null;
    date = ymd(done);
  } else {
    date = ymd(c.sign_date || c.created_at);
  }
  return {
    category: 'hop_dong_va_hoa_don',
    docType: CONTRACT_DOC_TYPES.includes(c.doc_type) ? c.doc_type : 'hop_dong',
    type: contractTag(c),
    name: contractName(c),
    date,
  };
}

/** Meta lưu trữ của hoá đơn có tệp PDF (lên Drive ngay). Thiếu tag/tên thì lấy theo hợp đồng liên kết. */
function invoiceDocMeta(inv, contract) {
  if (!inv.file_path) return null;
  return {
    category: 'hop_dong_va_hoa_don',
    docType: 'hoa_don',
    type: inv.type_tag || (contract ? contractTag(contract) : ''),
    name: inv.doc_name || (contract ? contractName(contract) : '') || inv.partner_name || inv.number,
    date: ymd(inv.issue_date || inv.created_at),
  };
}

/** Tên file mong muốn và thư mục (mảng đoạn) cho một meta. */
function placement(meta) {
  return { segments: core.folderPath(meta), name: core.buildFileName(meta) };
}

/** "abc_3.pdf" → "abc.pdf": tên gốc trước khi thêm hậu tố chống trùng. */
function stripDupSuffix(name) {
  return name.replace(/_\d+(\.pdf)$/i, '$1');
}

module.exports = {
  TIME_ZONE,
  CONTRACT_DOC_TYPES,
  defaultTagFor,
  completedAt,
  contractTag,
  contractName,
  contractDocMeta,
  invoiceDocMeta,
  placement,
  stripDupSuffix,
  ymd,
  core,
};
