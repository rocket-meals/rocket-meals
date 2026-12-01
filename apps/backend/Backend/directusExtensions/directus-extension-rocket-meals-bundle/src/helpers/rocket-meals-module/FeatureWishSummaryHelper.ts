/**
 * FeatureWishSummaryHelper.ts – the page "Zusammenfassung" of the feature wishes in the module
 * `Rocket Meals`: the published wishes ranked by likes (duplicates count as likes of their
 * original), and the exports of that list as CSV, JSON and Excel (`.xlsx`). The PDF is drawn on the
 * page itself with `jspdf`.
 *
 * The Excel file is written by hand (a zip without compression around a few XML files), so no
 * spreadsheet library is needed in the bundle.
 *
 * Plain logic without Vue or Directus app imports, so it can be unit tested in Node.
 */

// Not the package index: this file is bundled into the Directus app, see BackendTranslator.ts.
import { FeatureWishStatus } from 'repo-depkit-common/src/FeatureWishHelper';
import { FeatureWishModuleHelper, type FeatureWishListItem } from './FeatureWishModuleHelper';

/** One line of the summary, in the order of the ranking. */
export type FeatureWishSummaryRow = {
  rank: number;
  title: string;
  description: string;
  likes: number;
  progress: string;
  date_created: string;
};

/** The column titles of the exports, in the language of the person exporting. */
export type FeatureWishSummaryHeaders = Record<keyof FeatureWishSummaryRow, string>;

export const FEATURE_WISH_SUMMARY_COLUMNS: readonly (keyof FeatureWishSummaryRow)[] = ['rank', 'title', 'description', 'likes', 'progress', 'date_created'];

export enum FeatureWishSummaryExportFormat {
  PDF = 'pdf',
  JSON = 'json',
  XLSX = 'xlsx',
  CSV = 'csv',
}

export class FeatureWishSummaryHelper {
  static readonly SUMMARY_FIELDS: readonly string[] = ['id', 'title', 'description', 'status', 'progress', 'likes_amount', 'date_created'];

  static readonly EXPORT_FORMATS: readonly FeatureWishSummaryExportFormat[] = [FeatureWishSummaryExportFormat.PDF, FeatureWishSummaryExportFormat.JSON, FeatureWishSummaryExportFormat.XLSX, FeatureWishSummaryExportFormat.CSV];

  static readonly MIME_TYPES: Record<FeatureWishSummaryExportFormat, string> = {
    [FeatureWishSummaryExportFormat.PDF]: 'application/pdf',
    [FeatureWishSummaryExportFormat.JSON]: 'application/json',
    [FeatureWishSummaryExportFormat.XLSX]: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    [FeatureWishSummaryExportFormat.CSV]: 'text/csv;charset=utf-8',
  };

  /** All published wishes, most likes first, ties newest first. */
  static buildSummaryQuery() {
    return {
      fields: FeatureWishSummaryHelper.SUMMARY_FIELDS.join(','),
      filter: JSON.stringify({ status: { _eq: FeatureWishStatus.PUBLISHED } }),
      sort: '-likes_amount,-date_created',
      limit: -1,
    };
  }

  /** The wishes by likes, most first, ties newest first. The order of the query is not trusted. */
  static rank<T extends FeatureWishListItem>(wishes: readonly T[]): T[] {
    return [...wishes].sort((a, b) => {
      const byLikes = FeatureWishModuleHelper.getLikes(b) - FeatureWishModuleHelper.getLikes(a);
      return byLikes !== 0 ? byLikes : (b.date_created ?? '').localeCompare(a.date_created ?? '');
    });
  }

  /** Ranks the wishes (see {@link rank}) and turns them into rows. */
  static buildRows(wishes: readonly FeatureWishListItem[], format: { progressLabel: (progress: string | null | undefined) => string; date: (iso: string | null | undefined) => string }): FeatureWishSummaryRow[] {
    return FeatureWishSummaryHelper.rank(wishes).map((wish, index) => ({
      rank: index + 1,
      title: FeatureWishModuleHelper.getTitle(wish) ?? '',
      description: FeatureWishModuleHelper.getDescription(wish),
      likes: FeatureWishModuleHelper.getLikes(wish),
      progress: format.progressLabel(wish.progress),
      date_created: format.date(wish.date_created),
    }));
  }

  /** File name of an export, e.g. `feature-wishes-summary-2026-12-01.csv`. */
  static getFileName(format: FeatureWishSummaryExportFormat, now: Date): string {
    const pad = (value: number) => String(value).padStart(2, '0');
    const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    return `feature-wishes-summary-${day}.${format}`;
  }

  static toJson(rows: readonly FeatureWishSummaryRow[]): string {
    return JSON.stringify(rows, null, 2);
  }

  /** CSV with a header line, every value quoted, with a byte order mark so Excel reads the umlauts. */
  static toCsv(headers: FeatureWishSummaryHeaders, rows: readonly FeatureWishSummaryRow[]): string {
    const quote = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;
    const lines = [FEATURE_WISH_SUMMARY_COLUMNS.map(column => quote(headers[column]))];
    for (const row of rows) {
      lines.push(FEATURE_WISH_SUMMARY_COLUMNS.map(column => quote(row[column])));
    }
    return '﻿' + lines.map(line => line.join(',')).join('\r\n') + '\r\n';
  }

  /** An Excel workbook (`.xlsx`) with one sheet, the header in bold, likes and rank as numbers. */
  static toXlsx(headers: FeatureWishSummaryHeaders, rows: readonly FeatureWishSummaryRow[], sheetName: string): Uint8Array {
    const escape = (value: string) =>
      value
        // Characters XML 1.0 does not allow.
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '') // NOSONAR S6324 - control characters are matched on purpose to remove them
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    const columnName = (index: number) => String.fromCharCode(65 + index);
    const cell = (value: string | number, column: number, row: number, style?: number) => {
      const reference = `${columnName(column)}${row}`;
      const styleAttribute = style ? ` s="${style}"` : '';
      if (typeof value === 'number') {
        return `<c r="${reference}"${styleAttribute}><v>${value}</v></c>`;
      }
      return `<c r="${reference}" t="inlineStr"${styleAttribute}><is><t xml:space="preserve">${escape(value)}</t></is></c>`;
    };

    const sheetRows = [`<row r="1">${FEATURE_WISH_SUMMARY_COLUMNS.map((column, index) => cell(headers[column], index, 1, 1)).join('')}</row>`];
    rows.forEach((row, rowIndex) => {
      sheetRows.push(`<row r="${rowIndex + 2}">${FEATURE_WISH_SUMMARY_COLUMNS.map((column, index) => cell(row[column], index, rowIndex + 2)).join('')}</row>`);
    });
    const widths = [8, 40, 80, 10, 20, 20];
    const cols = widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('');
    // Excel allows at most 31 characters and no []:*?/\ in a sheet name.
    const safeSheetName = escape(sheetName.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31) || 'Sheet1');

    const files: { name: string; content: string }[] = [
      {
        name: '[Content_Types].xml',
        content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' + '<Default Extension="xml" ContentType="application/xml"/>' + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + '</Types>',
      },
      {
        name: '_rels/.rels',
        content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' + '</Relationships>',
      },
      {
        name: 'xl/workbook.xml',
        content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' + `<sheets><sheet name="${safeSheetName}" sheetId="1" r:id="rId1"/></sheets>` + '</workbook>',
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' + '</Relationships>',
      },
      {
        name: 'xl/styles.xml',
        content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' + '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' + '</styleSheet>',
      },
      {
        name: 'xl/worksheets/sheet1.xml',
        content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' + `<cols>${cols}</cols>` + `<sheetData>${sheetRows.join('')}</sheetData>` + '</worksheet>',
      },
    ];
    return FeatureWishSummaryHelper.zip(files.map(file => ({ name: file.name, data: new TextEncoder().encode(file.content) })));
  }

  /** A zip archive without compression ("stored"), which is all an `.xlsx` needs. */
  static zip(files: readonly { name: string; data: Uint8Array }[]): Uint8Array {
    const encoder = new TextEncoder();
    const localParts: Uint8Array[] = [];
    const centralParts: Uint8Array[] = [];
    let offset = 0;

    for (const file of files) {
      const name = encoder.encode(file.name);
      const crc = FeatureWishSummaryHelper.crc32(file.data);
      const size = file.data.length;

      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true); // version needed
      local.setUint16(6, 0x0800, true); // UTF-8 names
      local.setUint16(8, 0, true); // stored
      local.setUint16(10, 0, true); // time
      local.setUint16(12, 0x21, true); // date 1980-01-01
      local.setUint32(14, crc, true);
      local.setUint32(18, size, true);
      local.setUint32(22, size, true);
      local.setUint16(26, name.length, true);
      local.setUint16(28, 0, true);
      localParts.push(new Uint8Array(local.buffer), name, file.data);

      const central = new DataView(new ArrayBuffer(46));
      central.setUint32(0, 0x02014b50, true);
      central.setUint16(4, 20, true); // version made by
      central.setUint16(6, 20, true); // version needed
      central.setUint16(8, 0x0800, true);
      central.setUint16(10, 0, true);
      central.setUint16(12, 0, true);
      central.setUint16(14, 0x21, true);
      central.setUint32(16, crc, true);
      central.setUint32(20, size, true);
      central.setUint32(24, size, true);
      central.setUint16(28, name.length, true);
      central.setUint32(42, offset, true);
      centralParts.push(new Uint8Array(central.buffer), name);

      offset += 30 + name.length + size;
    }

    const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, centralSize, true);
    end.setUint32(16, offset, true);

    const parts = [...localParts, ...centralParts, new Uint8Array(end.buffer)];
    const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let position = 0;
    for (const part of parts) {
      result.set(part, position);
      position += part.length;
    }
    return result;
  }

  private static crcTable: Uint32Array | undefined;

  static crc32(data: Uint8Array): number {
    if (!FeatureWishSummaryHelper.crcTable) {
      const table = new Uint32Array(256);
      for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) {
          c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        }
        table[n] = c >>> 0;
      }
      FeatureWishSummaryHelper.crcTable = table;
    }
    const table = FeatureWishSummaryHelper.crcTable;
    let crc = 0xffffffff;
    for (const byte of data) {
      crc = table[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }
}
