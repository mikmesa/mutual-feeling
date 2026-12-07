import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'zlib';
import {
  readZip,
  openWorkbook,
  parseNipponSheet,
  nipponSmallCap,
  parseHdfcSheet,
  hdfcWorkbook,
  parseFranklinSheet,
  parseUtiSheet,
  utiScheme,
} from '../../scripts/seed-exposure';
import type { SheetRow } from '../../scripts/seed-exposure';
import { must } from '../helpers';

// Tiny zip writer (deflate) so the reader is tested without a binary fixture.
function makeZip(files: readonly (readonly [string, string, number?])[]): Buffer {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, content, method = 8] of files) {
    const raw = Buffer.from(content);
    const data = method === 8 ? zlib.deflateRawSync(raw) : raw;
    const nameBuf = Buffer.from(name);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(data.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    chunks.push(lh, nameBuf, data);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(data.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    central.push(ch, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, cd, end]);
}

const cell = (ref: string, v: string | number, s?: number): string =>
  s !== undefined && s !== 0 ? `<c r="${ref}" t="s"><v>${v}</v></c>` : `<c r="${ref}"><v>${v}</v></c>`;
const STRINGS = [
  'NIPPON INDIA SMALL CAP FUND (An Open-Ended Equity Scheme)', // 0
  'Monthly Portfolio Statement as on September 30,2026', // 1
  'ISIN', // 2
  'Name of the Instrument', // 3
  'Industry / Rating', // 4
  '% to NAV', // 5
  'INE040A01034', // 6
  'HDFC Bank Limited', // 7
  'Banks', // 8
  'INE420Z01011', // 9
  'Chemicals &amp; Petrochemicals Co', // 10
  'Chemicals &amp; Petrochemicals', // 11
  'Cash', // 12
];
const sheetXml = `<worksheet><sheetData>
<row r="1">${cell('A1', 0, 1)}</row>
<row r="2">${cell('B2', 1, 1)}</row>
<row r="4">${cell('B4', 2, 1)}${cell('C4', 3, 1)}${cell('D4', 4, 1)}${cell('G4', 5, 1)}</row>
<row r="5">${cell('B5', 6, 1)}${cell('C5', 7, 1)}${cell('D5', 8, 1)}${cell('G5', '1.7500000000000002E-2')}</row>
<row r="6">${cell('B6', 9, 1)}${cell('C6', 10, 1)}${cell('D6', 11, 1)}${cell('G6', '0.005')}</row>
<row r="7">${cell('C7', 12, 1)}${cell('G7', '0.02')}</row>
</sheetData></worksheet>`;
const zip = (): Buffer =>
  makeZip([
    ['[Content_Types].xml', '<Types/>', 0],
    [
      'xl/workbook.xml',
      '<workbook><sheets><sheet name="Index" sheetId="1" r:id="rId1"/><sheet name="SC" sheetId="2" r:id="rId2"/></sheets></workbook>',
    ],
    [
      'xl/_rels/workbook.xml.rels',
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
    ],
    ['xl/sharedStrings.xml', `<sst>${STRINGS.map((s) => `<si><t>${s}</t></si>`).join('')}</sst>`],
    [
      'xl/worksheets/sheet1.xml',
      '<worksheet><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>',
    ],
    ['xl/worksheets/sheet2.xml', sheetXml],
  ]);

test('zip and workbook reader returns sheets and decodes shared strings', () => {
  const z = readZip(zip());
  assert.equal(must(z.get('[Content_Types].xml'))().toString(), '<Types/>');
  const wb = openWorkbook(zip());
  assert.deepEqual(
    wb.map((s) => s.name),
    ['Index', 'SC'],
  );
  assert.equal(must(must(wb[1]).rows()[1]).B, 'Monthly Portfolio Statement as on September 30,2026');
});

test('parseNipponSheet: date, equity rows only, fractions become percent, entities decoded', () => {
  const wb = openWorkbook(zip());
  const r = parseNipponSheet(must(wb[1]).rows());
  if (!('as_of' in r)) assert.fail(r.error);
  assert.equal(r.as_of, '2026-09-30');
  assert.deepEqual(r.rows, [
    { name: 'HDFC Bank Limited', sector: 'Banks', weight: 1.75 },
    { name: 'Chemicals & Petrochemicals Co', sector: 'Chemicals & Petrochemicals', weight: 0.5 },
  ]);
});

test('parseNipponSheet refuses sheets it cannot read instead of guessing', () => {
  assert.match(must(parseNipponSheet([{ B: 'nothing' }]).error), /date/);
  assert.match(
    must(parseNipponSheet([{ B: 'Monthly Portfolio Statement as on September 30,2026' }]).error),
    /header/,
  );
  const rows: SheetRow[] = [
    { B: 'Monthly Portfolio Statement as on March 31,2026' },
    { B: 'ISIN', G: '% to NAV' },
    { B: 'INE040A01034', C: 'A', D: 'Banks', G: '70' },
    { B: 'INE420Z01011', C: 'B', D: 'Banks', G: '45' },
  ];
  assert.match(must(parseNipponSheet(rows).error), /refusing/);
});

test('nipponSmallCap picks the newest monthly link and returns source_url with the rows', async () => {
  const page =
    '<a href="/InvestorServices/FactsheetsDocuments/NIMF-MONTHLY-PORTFOLIO-30-Sep-26.xls">x</a><a href="/InvestorServices/FactsheetsDocuments/NIMF-MONTHLY-PORTFOLIO-31-Aug-26.xls">y</a>';
  const seen = [];
  const fetchImpl = async (
    url: string,
  ): Promise<{ ok: boolean; status: number; arrayBuffer: () => Promise<ArrayBufferLike> }> => {
    seen.push(url);
    const body = url.endsWith('.xls') ? zip() : Buffer.from(page);
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length),
    };
  };
  const r = await nipponSmallCap({ fetchImpl });
  assert.equal(r.as_of, '2026-09-30');
  assert.equal(
    r.source_url,
    'https://mf.nipponindiaim.com/InvestorServices/FactsheetsDocuments/NIMF-MONTHLY-PORTFOLIO-30-Sep-26.xls',
  );
  assert.equal(r.rows.length, 2);
  assert.equal(seen.length, 2);
  await assert.rejects(
    nipponSmallCap({
      fetchImpl: async () => ({ ok: false, status: 403, arrayBuffer: async () => new ArrayBuffer(0) }),
    }),
    /HTTP 403/,
  );
});

const HDFC_HEAD = {
  B: 'ISIN',
  C: 'Coupon (%)',
  D: 'Name Of the Instrument',
  E: 'Industry+ /Rating',
  F: 'Quantity',
  G: 'Market/ Fair Value (Rs. in Lacs.)',
  H: '% to NAV',
};

test('parseHdfcSheet: date, ISIN rows only, percent kept, cash lines left out', () => {
  const r = parseHdfcSheet([
    { A: 'HDFC Mid Cap Fund (An open ended equity scheme)' },
    { A: 'Portfolio as on 30-Sep-2026' },
    HDFC_HEAD,
    { B: 'EQUITY & EQUITY RELATED' },
    { A: '|', B: 'INE171A01029', D: 'The Federal Bank Ltd.', E: 'Banks', H: '3.98' },
    {
      A: '|',
      B: 'INE571A01038',
      D: 'Ipca Laboratories Ltd.',
      E: 'Pharmaceuticals & Biotechnology',
      H: '3.43',
    },
    { B: 'IN0020180041', C: '6.64', D: '6.64% GOI MAT 071231^', E: 'Sovereign', H: '1.0900000000000001' },
    { D: 'TREPS - Tri-party Repo', H: '2.10' },
    { D: 'Net Current Assets', H: '-0.4' },
  ]);
  assert.equal(r.error, undefined);
  assert.equal(r.as_of, '2026-09-30');
  assert.deepEqual(r.rows, [
    { name: 'The Federal Bank Ltd.', sector: 'Banks', weight: 3.98 },
    { name: 'Ipca Laboratories Ltd.', sector: 'Pharmaceuticals & Biotechnology', weight: 3.43 },
    { name: '6.64% GOI MAT 071231^', sector: 'Sovereign', weight: 1.09 },
  ]);
});

test('parseHdfcSheet: bonds that share an issuer name keep one row each, named with their ISIN', () => {
  const r = parseHdfcSheet([
    { A: 'Portfolio as on 30-Sep-2026' },
    HDFC_HEAD,
    { B: 'INE020B08EA5', D: 'REC Limited.^', E: 'CRISIL - AAA', H: '1.37' },
    { B: 'INE020B08FR6', D: 'REC Limited.^', E: 'CRISIL - AAA', H: '1.05' },
    { B: 'INE002A08567', D: 'Reliance Industries Ltd.^', E: 'CRISIL - AAA', H: '0.36' },
  ]);
  if (r.error !== undefined) assert.fail(r.error);
  assert.deepEqual(
    r.rows.map((h) => h.name),
    ['REC Limited.^ (INE020B08EA5)', 'REC Limited.^ (INE020B08FR6)', 'Reliance Industries Ltd.^'],
  );
});

test('parseHdfcSheet refuses sheets it cannot read instead of guessing', () => {
  assert.match(must(parseHdfcSheet([{ A: 'nothing' }]).error), /date/);
  assert.match(must(parseHdfcSheet([{ A: 'Portfolio as on 30-Sep-2026' }]).error), /header/);
  assert.match(
    must(parseHdfcSheet([{ A: 'Portfolio as on 30-Sep-2026' }, HDFC_HEAD, { B: 'x' }]).error),
    /no holdings/,
  );
  const over = parseHdfcSheet([
    { A: 'Portfolio as on 30-Sep-2026' },
    HDFC_HEAD,
    { B: 'INE171A01029', D: 'A', E: 'Banks', H: '70' },
    { B: 'INE571A01038', D: 'B', E: 'Banks', H: '40' },
  ]);
  assert.match(must(over.error), /refusing/);
});

test('hdfcWorkbook only fetches files.hdfcfund.com links', async () => {
  await assert.rejects(hdfcWorkbook({ url: 'https://evil.test/x.xlsx', fund: /x/ }), /files\.hdfcfund\.com/);
});

test('parseFranklinSheet: one overseas fund line under its category, cash and totals left out', () => {
  const r = parseFranklinSheet([
    { A: 'Franklin U.S. Opportunities Equity Active Fund of Funds' },
    { A: 'Portfolio Statement as on September 30, 2026' },
    { A: 'ISIN Number', B: 'Name of the Instrument', C: 'Quantity', D: 'Market Value', E: '% to Net Assets' },
    { A: 'Foreign Mutual Fund Units' },
    {
      A: 'LU0195948665',
      B: 'Franklin U.S. Opportunities Fund, Class I (Acc)',
      D: '592716.5',
      E: '95.831355',
    },
    { A: 'Sub Total', D: '592716.5', E: '95.831355' },
    { A: 'Call, Cash & Other Assets', D: '25783.0', E: '4.168644' },
    { A: 'Net Assets', D: '618499.5', E: '100' },
    { A: 'LU0000000000', B: 'after net assets, never read', E: '1' },
  ]);
  assert.equal(r.error, undefined);
  assert.equal(r.as_of, '2026-09-30');
  assert.deepEqual(r.rows, [
    {
      name: 'Franklin U.S. Opportunities Fund, Class I (Acc)',
      sector: 'Foreign Mutual Fund Units',
      weight: 95.83,
    },
  ]);
  assert.match(
    must(parseFranklinSheet([{ A: 'Portfolio Statement as on September 30, 2026' }]).error),
    /header/,
  );
});

const UTI_ROWS: SheetRow[] = [
  { A: 'UTI MUTUAL FUND' },
  { A: 'UTI Nifty 50 Index Fund' },
  { A: 'PROVISIONAL AND UNAUDITED PORTFOLIO DISCLOSURE AS OF 30/09/2026 (Market value in Lacs)' },
  {
    A: 'NAME OF THE INSTRUMENT',
    B: 'RATING/INDUSTRY',
    C: 'QUANTITY',
    D: 'MARKET-VALUE',
    E: '% TO NAV',
    H: 'ISIN',
  },
  { A: 'EQUITY AND EQUITY RELATED' },
  { A: 'EQ - HDFC BANK LIMITED', B: 'Banks', D: '291362.88', E: '10.38', H: 'INE040A01034' },
  { A: 'EQ - ICICI BANK LTD', B: 'Banks', D: '254097.27', E: '9.050000000000001', H: 'INE090A01021' },
  { A: 'TOTAL:  EQUITY AND EQUITY RELATED', D: '545460.15' },
  { A: 'NET CURRENT ASSETS', D: '-1170.77', E: '*' },
];

test('parseUtiSheet: dd/mm/yyyy date, ISIN in column H, EQ marker dropped, totals and cash left out', () => {
  const r = parseUtiSheet(UTI_ROWS);
  if (r.error !== undefined) assert.fail(r.error);
  assert.equal(r.as_of, '2026-09-30');
  assert.deepEqual(r.rows, [
    { name: 'HDFC BANK LIMITED', sector: 'Banks', weight: 10.38 },
    { name: 'ICICI BANK LTD', sector: 'Banks', weight: 9.05 },
  ]);
  assert.match(must(parseUtiSheet([{ A: 'nothing' }]).error), /date/);
  assert.match(must(parseUtiSheet(UTI_ROWS.slice(0, 3)).error), /header/);
});

test('utiScheme tries last month first, then the month before, and names the file it used', async () => {
  const seen: string[] = [];
  const book = (): Buffer => {
    const strings = UTI_ROWS.flatMap((r) => Object.values(r));
    const idx = (v: string): number => strings.indexOf(v);
    const rowsXml = UTI_ROWS.map(
      (r, i) =>
        `<row r="${i + 1}">${Object.entries(r)
          .map(([col, v]) => cell(`${col}${i + 1}`, idx(v), 1))
          .join('')}</row>`,
    ).join('');
    return makeZip([
      ['[Content_Types].xml', '<Types/>', 0],
      [
        'xl/workbook.xml',
        '<workbook><sheets><sheet name="Portfolio" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ],
      [
        'xl/_rels/workbook.xml.rels',
        '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      ],
      ['xl/sharedStrings.xml', `<sst>${strings.map((s) => `<si><t>${s}</t></si>`).join('')}</sst>`],
      ['xl/worksheets/sheet1.xml', `<worksheet><sheetData>${rowsXml}</sheetData></worksheet>`],
    ]);
  };
  const fetchImpl = async (
    url: string,
  ): Promise<{ ok: boolean; status: number; arrayBuffer: () => Promise<ArrayBufferLike> }> => {
    seen.push(url);
    if (url.includes('September_2026'))
      return { ok: false, status: 403, arrayBuffer: async () => new ArrayBuffer(0) };
    const b = book();
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length),
    };
  };
  const r = await utiScheme({ code: 'NI', now: new Date('2026-10-17T00:00:00Z'), fetchImpl });
  assert.deepEqual(seen, [
    'https://d3ce1o48hc5oli.cloudfront.net/utimf-job/portfolio/monthly-schemewise/NI_September_2026.xlsx',
    'https://d3ce1o48hc5oli.cloudfront.net/utimf-job/portfolio/monthly-schemewise/NI_August_2026.xlsx',
  ]);
  assert.equal(r.source_url, must(seen[1]));
  assert.equal(r.rows.length, 2);
});
