// ADR 0076: the dependency-free XLSX reader, including hostile archives.
import { parseSizeCharts } from '@stylist/contracts';
import { describe, expect, it } from 'vitest';
import { XLSX_LIMITS, XlsxError, readXlsx } from '../../src/common/xlsx';
import { buildXlsx, zip } from '../helpers/xlsx';

const _ = null;

describe('readXlsx', () => {
  it('reads every sheet: text, numbers and holes, compressed or stored', () => {
    const file = buildXlsx([
      {
        name: 'جدول',
        grid: [
          ['سایز', 'دور سینه'],
          ['M', 88],
          [_, 96.5],
        ],
      },
      { name: 'Sheet2', grid: [[_, _, 'x']] },
    ]);
    expect(readXlsx(file)).toEqual([
      {
        name: 'جدول',
        grid: [
          ['سایز', 'دور سینه'],
          ['M', 88],
          [null, 96.5],
        ],
      },
      { name: 'Sheet2', grid: [[null, null, 'x']] },
    ]);
  });

  it('reads rich-text shared strings and inline strings', () => {
    const file = zip([
      {
        name: 'xl/workbook.xml',
        data: Buffer.from(
          '<workbook xmlns:r="r"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>',
        ),
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        data: Buffer.from(
          '<Relationships><Relationship Id="rId1" Target="/xl/worksheets/s.xml"/></Relationships>',
        ),
      },
      {
        name: 'xl/sharedStrings.xml',
        data: Buffer.from('<sst><si><r><t>کد کار: </t></r><r><t>D274</t></r></si></sst>'),
      },
      {
        name: 'xl/worksheets/s.xml',
        data: Buffer.from(
          '<worksheet><sheetData><row r="2"><c r="A2" t="s"><v>0</v></c><c r="C2" t="inlineStr"><is><t>M</t></is></c></row></sheetData></worksheet>',
        ),
      },
    ]);
    expect(readXlsx(file)).toEqual([
      {
        name: 'S',
        grid: [
          [null, null, null],
          ['کد کار: D274', null, 'M'],
        ],
      },
    ]);
  });

  it('feeds the size-chart parser: a block table round-trips through a real workbook', () => {
    const file = buildXlsx([
      {
        name: 'Sheet1',
        grid: [
          ['کد کار: D274', _, 'نوع کار بالا تنه: سوییشرت زنانه (REGULAR)', _, _],
          ['سایز', 'A', 'B', 'C', _],
          [_, 'دور سینه', 'قد کار', 'عرض سر شانه', _],
          ['M', 108, 53, 46, _],
          ['L', 112, 55, 47, _],
        ],
      },
    ]);
    const { charts, issues } = parseSizeCharts(readXlsx(file));
    expect(issues).toEqual([]);
    expect(charts).toHaveLength(1);
    expect(charts[0]).toMatchObject({ code: 'D274', table: { part: 'TOP', fit: 'REGULAR' } });
  });

  it('refuses what is not a zip, and a zip bomb stops at the cap', () => {
    expect(() => readXlsx(Buffer.from('سایز,دور سینه'))).toThrow(XlsxError);
    const bomb = zip([
      { name: 'xl/workbook.xml', data: Buffer.alloc(XLSX_LIMITS.entryBytes + 1, 0x20) },
      { name: 'xl/_rels/workbook.xml.rels', data: Buffer.from('<Relationships/>') },
    ]);
    expect(bomb.length).toBeLessThan(100_000);
    expect(() => readXlsx(bomb)).toThrow(XlsxError);
  });

  it('caps rows and columns of a sheet', () => {
    const wide = [Array.from({ length: XLSX_LIMITS.columns + 5 }, (_, i) => i)];
    const [sheet] = readXlsx(buildXlsx([{ name: 'S', grid: wide }]));
    expect(sheet?.grid[0]).toHaveLength(XLSX_LIMITS.columns);
  });
});
