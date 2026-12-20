import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import type { SupabaseServerClient } from '@/lib/api-helpers';
import type { Database } from '@/lib/supabase/database.types';
import type { SalesUploadResult } from '@/lib/types';
import { getMenuCategory } from '@/lib/menu-categories';
import { runDailyProcessing } from '@/lib/services/cron.service';

export type UploadDetail = {
  field?: string;
  message: string;
};

export class UploadServiceError extends Error {
  code: 'CONFLICT' | 'VALIDATION_ERROR' | 'INTERNAL_ERROR';
  status: 409 | 422 | 500;
  details?: UploadDetail[];

  constructor(
    code: 'CONFLICT' | 'VALIDATION_ERROR' | 'INTERNAL_ERROR',
    message: string,
    status: 409 | 422 | 500,
    details?: UploadDetail[],
  ) {
    super(message);
    this.name = 'UploadServiceError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

class FileParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FileParseError';
  }
}

type MenuRecord = {
  id: string;
  code: string;
  name: string;
  is_active: boolean;
};

type ValidatedSaleRow = {
  menu_id: string;
  sale_date: string;
  quantity: number;
  revenue: number;
  status: 'sale' | 'refund';
  refund_reason: string | null;
  payment_method: string;
  sales_channel: string;
  visit_hour: number;
};

type ParsedPendingSaleRow = {
  matchedMenu?: MenuRecord;
  pendingMenuKey?: string;
  sale_date: string;
  quantity: number;
  revenue: number;
  status: 'sale' | 'refund';
  refund_reason: string | null;
  payment_method: string;
  sales_channel: string;
  visit_hour: number;
};

const MENU_NAME_HEADERS = [
  'nama_menu',
  'menu_name',
  'menuname',
  'menu',
  'nama_item',
  'item_name',
  'items',
  'item',
  'produk',
  'nama_produk',
] as const;

const MENU_CODE_HEADERS = [
  'kode_menu',
  'menu_code',
  'menucode',
  'code',
  'kode',
  'sku',
] as const;

const QUANTITY_HEADERS = [
  'quantity',
  'qty',
  'jumlah',
  'jumlah_porsi',
  'porsi',
  'terjual',
] as const;

const REVENUE_HEADERS = [
  'revenue',
  'pendapatan',
  'omzet',
  'net_sales',
  'total_sales',
  'total_penjualan',
  'total_harga',
  'gross_sales',
  'total',
  'subtotal',
  'amount',
] as const;

const DATE_HEADERS = [
  'sale_date',
  'transaction_date',
  'date',
  'datetime',
  'tanggal_transaksi',
  'tanggal',
  'tgl',
] as const;

const IS_REFUND_HEADERS = ['is_refund', 'isrefund'] as const;

const EVENT_TYPE_HEADERS = [
  'event_type',
  'eventtype',
  'transaction_type',
  'tipe_transaksi',
] as const;

const REFUND_REASON_HEADERS = [
  'reason_of_refund',
  'reason_raw',
  'refund_reason',
  'reason',
  'alasan_refund',
  'alasan',
] as const;

const PAYMENT_METHOD_HEADERS = [
  'payment_method',
  'paymentmethod',
  'metode_pembayaran',
] as const;

const SALES_CHANNEL_HEADERS = [
  'sales_type',
  'salestype',
  'sales_channel',
  'saleschannel',
  'channel',
  'saluran_penjualan',
] as const;

const HOUR_HEADERS = ['hour', 'jam', 'visit_hour'] as const;

const TIME_HEADERS = [
  'time',
  'waktu',
  'transaction_time',
  'jam_transaksi',
] as const;

const DATETIME_HEADERS = [
  'datetime',
  'date_time',
  'transaction_datetime',
] as const;

// Indeks posisi standar untuk format 26 kolom tanpa header
const HEADERLESS_MENU_NAME_IDX = 2;
const HEADERLESS_QTY_IDX = 16;
const HEADERLESS_REVENUE_IDX = 20;
const HEADERLESS_SUBTOTAL_IDX = 17;
const HEADERLESS_DATE_IDX = 9;
const HEADERLESS_IS_REFUND_IDX = 14;
const HEADERLESS_REFUND_REASON_IDX = 15;
const HEADERLESS_PAYMENT_METHOD_IDX = 6;
const HEADERLESS_SALES_CHANNEL_IDX = 5;
const HEADERLESS_HOUR_IDX = 12;

function findHeaderIndex(
  headerRow: string[],
  candidates: readonly string[],
): number {
  for (const candidate of candidates) {
    const idx = headerRow.indexOf(candidate);
    if (idx !== -1) return idx;
  }
  return -1;
}

function normalizeHeader(value: string): string {
  return value
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[\s.-]+/g, '_')
    .replace(/[^a-z0-9_]/g, '');
}

function normalizeMenuText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function isIgnorableCell(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return (
    normalized === '' ||
    normalized === '-' ||
    normalized === 'nan' ||
    normalized === 'null' ||
    normalized === 'undefined'
  );
}

function isIgnorableMenuName(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return (
    isIgnorableCell(value) ||
    normalized === 'custom amount' ||
    normalized === 'refund'
  );
}

function extractOptionalText(raw: string, fallback: string): string {
  return isIgnorableCell(raw) ? fallback : raw.trim();
}

function parseHourNumber(raw: string): number {
  const value = Number.parseInt(raw, 10);
  return Number.isInteger(value) && value >= 0 && value <= 23 ? value : -1;
}

function extractVisitHour(
  rawHour: string,
  rawTime: string,
  rawDatetime: string,
): number {
  const trimmedHour = rawHour.trim();
  if (trimmedHour) {
    if (/^\d{1,2}$/.test(trimmedHour)) {
      const parsed = parseHourNumber(trimmedHour);
      if (parsed !== -1) return parsed;
    }
    const hourFromColon = /^(\d{1,2})[:.]\d{2}/.exec(trimmedHour);
    if (hourFromColon) {
      const parsed = parseHourNumber(hourFromColon[1]);
      if (parsed !== -1) return parsed;
    }
  }

  const trimmedTime = rawTime.trim();
  if (trimmedTime) {
    // Excel time serial fraction (0 <= n < 1, mis. 0.520833 => jam 12)
    if (/^0?\.\d+$/.test(trimmedTime)) {
      const frac = Number(trimmedTime);
      if (Number.isFinite(frac) && frac >= 0 && frac < 1) {
        return Math.min(23, Math.floor(frac * 24));
      }
    }
    const timeMatch = /(\d{1,2})[:.]\d{2}(?::\d{2})?\s*(am|pm)?/i.exec(trimmedTime);
    if (timeMatch) {
      let hour = Number.parseInt(timeMatch[1], 10);
      const meridiem = timeMatch[2]?.toLowerCase();
      if (meridiem === 'pm' && hour >= 1 && hour <= 11) hour += 12;
      if (meridiem === 'am' && hour === 12) hour = 0;
      if (Number.isInteger(hour) && hour >= 0 && hour <= 23) return hour;
    }
    if (/^\d{1,2}$/.test(trimmedTime)) {
      const parsed = parseHourNumber(trimmedTime);
      if (parsed !== -1) return parsed;
    }
  }

  const trimmedDatetime = rawDatetime.trim();
  if (trimmedDatetime) {
    const dtMatch = /(?:[T\s])(\d{1,2})[:.]\d{2}/.exec(trimmedDatetime);
    if (dtMatch) {
      const parsed = parseHourNumber(dtMatch[1]);
      if (parsed !== -1) return parsed;
    }
  }

  return -1;
}

function parseRefundMenuValue(rawName: string): {
  menuName: string;
  refundReason: string | null;
  isRefund: boolean;
} {
  const match =
    /^(full|partial)\s+refund\s+for:\s*(.+?)\s+-\s*(.+)$/i.exec(
      rawName.trim(),
    );

  if (!match) {
    return {
      menuName: rawName.trim(),
      refundReason: null,
      isRefund: false,
    };
  }

  const refundType =
    match[1].toLowerCase() === 'full'
      ? 'Full Refund'
      : 'Partial Refund';

  return {
    menuName: match[3].trim(),
    refundReason: `${refundType} for: ${match[2].trim()}`,
    isRefund: true,
  };
}

function mapCategoryForDatabase(
  menuName: string,
): 'bakso' | 'pelengkap' | 'minuman' | null {
  const category = getMenuCategory(menuName);

  if (category === 'bakso') return 'bakso';
  if (category === 'minuman') return 'minuman';
  if (category === 'uncategorized') return null;
  return 'pelengkap';
}

function createMenuCode(menuName: string): string {
  const hash = createHash('sha256')
    .update(normalizeMenuText(menuName))
    .digest('hex')
    .slice(0, 12)
    .toUpperCase();

  return `AUTO-${hash}`;
}

function detectCsvDelimiter(firstLine: string): ',' | ';' | '\t' {
  let commaCount = 0;
  let semicolonCount = 0;
  let tabCount = 0;
  let inQuotes = false;

  for (let i = 0; i < firstLine.length; i += 1) {
    const ch = firstLine[i];
    if (ch === '"') {
      if (inQuotes && firstLine[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes) {
      if (ch === ',') commaCount += 1;
      else if (ch === ';') semicolonCount += 1;
      else if (ch === '\t') tabCount += 1;
    }
  }

  if (tabCount > commaCount && tabCount > semicolonCount) return '\t';
  return semicolonCount > commaCount ? ';' : ',';
}

// Hapus spasi dan tanda ; di akhir nilai (sisa export APOS).
function cleanCsvCell(value: string): string {
  return value.trim().replace(/;+$/, '').trim();
}

function splitIfSingleCommaJoinedRow(rows: string[][]): string[][] {
  return rows.map((row) => {
    if (row.length === 1 && row[0].includes(',')) {
      return row[0].split(',').map((cell) => cleanCsvCell(cell));
    }
    return row;
  });
}

function looksLikeHeaderRow(row: string[]): boolean {
  if (row.length === 0) return false;

  const firstCell = (row[0] ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(firstCell) || /^\d+(\.\d+)?$/.test(firstCell)) {
    return false;
  }

  const normalized = row.map(normalizeHeader);
  const allCandidates: readonly string[] = [
    ...MENU_NAME_HEADERS,
    ...MENU_CODE_HEADERS,
    ...QUANTITY_HEADERS,
    ...REVENUE_HEADERS,
    ...DATE_HEADERS,
    ...PAYMENT_METHOD_HEADERS,
    ...SALES_CHANNEL_HEADERS,
    ...HOUR_HEADERS,
  ];

  const matchCount = normalized.filter((col) =>
    allCandidates.includes(col),
  ).length;

  return matchCount >= 2;
}

function parseCsvRows(buffer: Buffer): string[][] {
  const text = buffer
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const firstNonEmptyLine =
    text.split('\n').find((line) => line.trim().length > 0) ?? '';

  if (!firstNonEmptyLine) {
    return [];
  }

  const delimiter = detectCsvDelimiter(firstNonEmptyLine);
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(cleanCsvCell(currentField));
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(cleanCsvCell(currentField));
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (inQuotes) {
    throw new FileParseError('Format CSV tidak valid (tanda kutip tidak tertutup).');
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(cleanCsvCell(currentField));
    if (currentRow.some((cell) => cell.length > 0)) {
      rows.push(currentRow);
    }
  }

  return rows;
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCodePoint(Number.parseInt(dec, 10)),
    )
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    );
}

function extractZipEntries(buffer: Buffer): Map<string, Buffer> {
  // Cari End of Central Directory (0x06054b50) dari bagian akhir file ZIP.
  const minOffset = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;

  for (let i = buffer.length - 22; i >= minOffset; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) {
    throw new FileParseError('File XLSX rusak atau bukan arsip ZIP yang valid.');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (centralDirOffset >= buffer.length) {
    throw new FileParseError('Struktur direktori file XLSX tidak valid.');
  }

  const entries = new Map<string, Buffer>();
  let cursor = centralDirOffset;

  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new FileParseError('Header direktori file XLSX rusak.');
    }

    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const fileNameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

    const fileName = buffer
      .subarray(cursor + 46, cursor + 46 + fileNameLen)
      .toString('utf8');

    cursor += 46 + fileNameLen + extraLen + commentLen;

    if (
      localHeaderOffset + 30 > buffer.length ||
      buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50
    ) {
      throw new FileParseError('Header file lokal XLSX tidak valid.');
    }

    const localFileNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localFileNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;

    if (dataEnd > buffer.length) {
      throw new FileParseError('Data terkompresi pada file XLSX terpotong.');
    }

    const rawData = buffer.subarray(dataStart, dataEnd);

    if (compressionMethod === 0) {
      entries.set(fileName, rawData);
    } else if (compressionMethod === 8) {
      try {
        entries.set(fileName, inflateRawSync(rawData));
      } catch {
        throw new FileParseError('Gagal mendekompresi isi file XLSX.');
      }
    }
  }

  return entries;
}

function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;

  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRegex.exec(xml)) !== null) {
    const siBody = siMatch[1];
    let combined = '';
    let tMatch: RegExpExecArray | null;
    tRegex.lastIndex = 0;

    while ((tMatch = tRegex.exec(siBody)) !== null) {
      combined += decodeXmlEntities(tMatch[1]);
    }

    strings.push(combined.trim());
  }

  return strings;
}

function columnLettersToIndex(ref: string): number {
  const letters = ref.replace(/[^A-Za-z]/g, '').toUpperCase();
  let index = 0;
  for (let i = 0; i < letters.length; i += 1) {
    index = index * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, index - 1);
}

function resolveFirstWorksheetPath(entries: Map<string, Buffer>): string | null {
  const workbookBuf = entries.get('xl/workbook.xml');
  const relsBuf = entries.get('xl/_rels/workbook.xml.rels');

  if (workbookBuf && relsBuf) {
    const workbookXml = workbookBuf.toString('utf8');
    const relsXml = relsBuf.toString('utf8');

    const sheetMatch = /<sheet\b[^>]*r:id="([^"]+)"/i.exec(workbookXml);
    if (sheetMatch) {
      const relId = sheetMatch[1];
      const relRegex = new RegExp(
        `<Relationship\\b[^>]*Id="${relId}"[^>]*Target="([^"]+)"`,
        'i',
      );
      const relMatch = relRegex.exec(relsXml);
      if (relMatch) {
        const target = relMatch[1].replace(/^\/+/, '');
        const resolved = target.startsWith('xl/') ? target : `xl/${target}`;
        if (entries.has(resolved)) {
          return resolved;
        }
      }
    }
  }

  if (entries.has('xl/worksheets/sheet1.xml')) {
    return 'xl/worksheets/sheet1.xml';
  }

  for (const key of entries.keys()) {
    if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(key)) {
      return key;
    }
  }

  return null;
}

function parseXlsxRows(buffer: Buffer): string[][] {
  const entries = extractZipEntries(buffer);
  const sheetPath = resolveFirstWorksheetPath(entries);

  if (!sheetPath) {
    throw new FileParseError('Worksheet tidak ditemukan di dalam file XLSX.');
  }

  const sheetXml = entries.get(sheetPath)?.toString('utf8') ?? '';
  if (!sheetXml) {
    throw new FileParseError('Isi worksheet XLSX kosong atau rusak.');
  }

  const sharedStringsBuf = entries.get('xl/sharedStrings.xml');
  const sharedStrings = sharedStringsBuf
    ? parseSharedStrings(sharedStringsBuf.toString('utf8'))
    : [];

  const rows: string[][] = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;

  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
    const rowBody = rowMatch[1];
    const rowValues: string[] = [];
    let fallbackColIndex = 0;

    let cellMatch: RegExpExecArray | null;
    cellRegex.lastIndex = 0;

    while ((cellMatch = cellRegex.exec(rowBody)) !== null) {
      const attrs = cellMatch[1];
      const cellBody = cellMatch[2];

      const refMatch = /\br="([^"]+)"/.exec(attrs);
      const colIndex = refMatch
        ? columnLettersToIndex(refMatch[1])
        : fallbackColIndex;
      fallbackColIndex = colIndex + 1;

      const typeMatch = /\bt="([^"]+)"/.exec(attrs);
      const cellType = typeMatch ? typeMatch[1] : '';

      let cellValue = '';

      if (cellType === 'inlineStr') {
        const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tMatch: RegExpExecArray | null;
        while ((tMatch = tRegex.exec(cellBody)) !== null) {
          cellValue += decodeXmlEntities(tMatch[1]);
        }
      } else {
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(cellBody);
        const rawVal = vMatch ? decodeXmlEntities(vMatch[1]).trim() : '';

        if (cellType === 's') {
          const strIndex = Number.parseInt(rawVal, 10);
          cellValue = Number.isNaN(strIndex) ? '' : (sharedStrings[strIndex] ?? '');
        } else if (cellType === 'e') {
          cellValue = '';
        } else {
          cellValue = rawVal;
        }
      }

      rowValues[colIndex] = cellValue.trim();
    }

    for (let i = 0; i < rowValues.length; i += 1) {
      if (rowValues[i] === undefined) rowValues[i] = '';
    }

    if (rowValues.some((cell) => cell.length > 0)) {
      rows.push(rowValues);
    }
  }

  return rows;
}

function parseNumericValue(raw: string): number {
  let cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return Number.NaN;

  let sign = 1;
  if (cleaned.startsWith('-')) {
    sign = -1;
    cleaned = cleaned.slice(1);
  } else if (cleaned.startsWith('+')) {
    cleaned = cleaned.slice(1);
  }

  cleaned = cleaned.replace(/^(rp|idr)/i, '');

  if (cleaned.startsWith('-')) {
    sign *= -1;
    cleaned = cleaned.slice(1);
  }

  if (!cleaned) return Number.NaN;

  // Format angka ribuan dengan desimal: US (1,300,000.00) atau ID (1.300.000,00)
  if (/^\d{1,3}(,\d{3})+\.\d+$/.test(cleaned)) {
    cleaned = cleaned.replace(/,/g, '');
  } else if (/^\d{1,3}(\.\d{3})+,\d+$/.test(cleaned)) {
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
    cleaned = cleaned.replace(/\./g, '');
  } else if (/^\d{1,3}(,\d{3})+$/.test(cleaned)) {
    cleaned = cleaned.replace(/,/g, '');
  } else if (/^\d+,\d+$/.test(cleaned)) {
    cleaned = cleaned.replace(',', '.');
  }

  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? sign * parsed : Number.NaN;
}

function isTruthyRefundFlag(raw: string): boolean {
  const normalized = raw.trim().toLowerCase();
  return normalized === 'true' || normalized === '1';
}

function parseRefundReason(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'tidak ada') {
    return null;
  }
  return trimmed;
}

const MONTH_NAME_MAP: Record<string, string> = {
  jan: '01', january: '01', januari: '01',
  feb: '02', february: '02', februari: '02',
  mar: '03', march: '03', maret: '03',
  apr: '04', april: '04',
  may: '05', mei: '05',
  jun: '06', june: '06', juni: '06',
  jul: '07', july: '07', juli: '07',
  aug: '08', august: '08', agu: '08', agustus: '08',
  sep: '09', sept: '09', september: '09',
  oct: '10', october: '10', okt: '10', oktober: '10',
  nov: '11', november: '11',
  dec: '12', december: '12', des: '12', desember: '12',
};

function excelSerialToIsoDate(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 20000 || serial > 80000) return null;
  const utcMs = Date.UTC(1899, 11, 30) + Math.floor(serial) * 86_400_000;
  const date = new Date(utcMs);
  if (Number.isNaN(date.getTime())) return null;
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function extractIsoDate(rawValue: string): string {
  const trimmed = rawValue.trim();

  // Excel serial date (mis. 46306 atau 46306.52 dari export XLSX Moka)
  if (/^\d{5}(?:\.\d+)?$/.test(trimmed)) {
    const converted = excelSerialToIsoDate(Number(trimmed));
    if (converted) return converted;
  }

  // YYYY-MM-DD atau YYYY/MM/DD (boleh diikuti jam)
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/.exec(trimmed);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  }

  // DD-MM-YYYY atau DD/MM/YYYY (boleh diikuti jam)
  const dmy = /^(\d{1,2})([-/])(\d{1,2})\2(\d{2,4})(?:[T\s].*)?$/.exec(trimmed);
  if (dmy) {
    const [, day, , month, rawYear] = dmy;
    const year = rawYear.length === 2 ? `20${rawYear}` : rawYear;
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }

  // DD Mon YYYY / DD-Mon-YYYY (mis. "11 Oct 2026" atau "11-Oct-2026" dari Moka POS)
  const dMonY = /^(\d{1,2})[\s-]+([a-zA-Z]+)[\s,-]+(\d{2,4})(?:[T\s].*)?$/.exec(trimmed);
  if (dMonY) {
    const month = MONTH_NAME_MAP[dMonY[2].toLowerCase()];
    if (month) {
      const year = dMonY[3].length === 2 ? `20${dMonY[3]}` : dMonY[3];
      return `${year}-${month}-${dMonY[1].padStart(2, '0')}`;
    }
  }

  // Mon DD, YYYY (mis. "Oct 11, 2026")
  const monDY = /^([a-zA-Z]+)[\s-]+(\d{1,2})[\s,]+(\d{2,4})(?:[T\s].*)?$/.exec(trimmed);
  if (monDY) {
    const month = MONTH_NAME_MAP[monDY[1].toLowerCase()];
    if (month) {
      const year = monDY[3].length === 2 ? `20${monDY[3]}` : monDY[3];
      return `${year}-${month}-${monDY[2].padStart(2, '0')}`;
    }
  }

  return trimmed;
}

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    !Number.isNaN(date.getTime()) &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export interface ProcessSalesUploadInput {
  supabase: SupabaseServerClient;
  userId: string;
  file: File;
  reportDate: string;
}

export async function processSalesUpload({
  supabase,
  userId,
  file,
  reportDate,
}: ProcessSalesUploadInput): Promise<SalesUploadResult> {
  const extension = file.name.split('.').pop()?.toLowerCase();
  const format: 'csv' | 'xlsx' = extension === 'xlsx' ? 'xlsx' : 'csv';

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const fileHash = createHash('sha256').update(buffer).digest('hex');

  // 1. Cek duplikat file_hash pada upload_batches (hanya tolak jika batch sebelumnya sukses/completed)
  const { data: existingBatches, error: duplicateCheckError } = await supabase
    .from('upload_batches')
    .select('id, validation_status')
    .eq('file_hash', fileHash);

  if (duplicateCheckError) {
    console.error('[processSalesUpload] Duplicate check error:', duplicateCheckError);
    throw new UploadServiceError(
      'INTERNAL_ERROR',
      'Gagal memeriksa riwayat file unggahan.',
      500,
    );
  }

  const hasSuccessfulBatch = (existingBatches ?? []).some(
    (batch) => (batch.validation_status ?? '').toLowerCase() !== 'failed',
  );

  if (hasSuccessfulBatch) {
    throw new UploadServiceError(
      'CONFLICT',
      'File laporan APOS ini sudah pernah diunggah sebelumnya (duplikat file_hash).',
      409,
    );
  }

  const failedBatchIds = (existingBatches ?? [])
    .filter((batch) => (batch.validation_status ?? '').toLowerCase() === 'failed')
    .map((batch) => batch.id);

  // 2. Parse file CSV / XLSX terlebih dahulu sebelum membuat record di upload_batches
  let rawRows: string[][];
  try {
    const parsed =
      format === 'xlsx' ? parseXlsxRows(buffer) : parseCsvRows(buffer);
    rawRows = splitIfSingleCommaJoinedRow(parsed);
  } catch (error) {
    const parseMessage =
      error instanceof FileParseError
        ? error.message
        : 'Format file CSV/XLSX rusak atau tidak dapat dibaca.';

    throw new UploadServiceError('VALIDATION_ERROR', parseMessage, 422, [
      { field: 'file', message: parseMessage },
    ]);
  }

  if (rawRows.length === 0) {
    const emptyMsg =
      'File laporan tidak memiliki baris data penjualan untuk diproses.';

    throw new UploadServiceError('VALIDATION_ERROR', emptyMsg, 422, [
      { field: 'file', message: emptyMsg },
    ]);
  }

  // 3. Deteksi otomatis baris header (scan hingga 15 baris awal untuk format raw POS yang punya baris judul/metadata)
  const maxHeaderScan = Math.min(rawRows.length, 15);
  let headerRowIndex = -1;
  for (let idx = 0; idx < maxHeaderScan; idx += 1) {
    if (looksLikeHeaderRow(rawRows[idx])) {
      headerRowIndex = idx;
      break;
    }
  }

  const hasHeader = headerRowIndex !== -1;
  const headerRow = hasHeader ? rawRows[headerRowIndex].map(normalizeHeader) : [];
  const dataRows = hasHeader ? rawRows.slice(headerRowIndex + 1) : rawRows;

  if (dataRows.length === 0) {
    const emptyMsg =
      'File laporan tidak memiliki baris data penjualan untuk diproses.';

    throw new UploadServiceError('VALIDATION_ERROR', emptyMsg, 422, [
      { field: 'file', message: emptyMsg },
    ]);
  }

  const totalRows = dataRows.length;
  const maxRowLength = Math.max(...dataRows.map((r) => r.length), 0);

  let menuNameIdx = hasHeader
    ? findHeaderIndex(headerRow, MENU_NAME_HEADERS)
    : HEADERLESS_MENU_NAME_IDX;
  const menuCodeIdx = hasHeader
    ? findHeaderIndex(headerRow, MENU_CODE_HEADERS)
    : -1;
  let quantityIdx = hasHeader
    ? findHeaderIndex(headerRow, QUANTITY_HEADERS)
    : HEADERLESS_QTY_IDX;
  let revenueIdx = hasHeader
    ? findHeaderIndex(headerRow, REVENUE_HEADERS)
    : HEADERLESS_REVENUE_IDX;
  let dateIdx = hasHeader
    ? findHeaderIndex(headerRow, DATE_HEADERS)
    : HEADERLESS_DATE_IDX;
  let isRefundIdx = hasHeader
    ? findHeaderIndex(headerRow, IS_REFUND_HEADERS)
    : HEADERLESS_IS_REFUND_IDX;
  const eventTypeIdx = hasHeader
    ? findHeaderIndex(headerRow, EVENT_TYPE_HEADERS)
    : -1;
  let refundReasonIdx = hasHeader
    ? findHeaderIndex(headerRow, REFUND_REASON_HEADERS)
    : HEADERLESS_REFUND_REASON_IDX;
  let paymentMethodIdx = hasHeader
    ? findHeaderIndex(headerRow, PAYMENT_METHOD_HEADERS)
    : HEADERLESS_PAYMENT_METHOD_IDX;
  let salesChannelIdx = hasHeader
    ? findHeaderIndex(headerRow, SALES_CHANNEL_HEADERS)
    : HEADERLESS_SALES_CHANNEL_IDX;
  let hourIdx = hasHeader
    ? findHeaderIndex(headerRow, HOUR_HEADERS)
    : HEADERLESS_HOUR_IDX;
  const timeIdx = hasHeader
    ? findHeaderIndex(headerRow, TIME_HEADERS)
    : -1;
  const datetimeIdx = hasHeader
    ? findHeaderIndex(headerRow, DATETIME_HEADERS)
    : -1;

  // Fallback otomatis ke struktur posisi 26 kolom jika header tidak sesuai nama standar APOS
  if (
    hasHeader &&
    (menuNameIdx === -1 || quantityIdx === -1 || revenueIdx === -1) &&
    maxRowLength >= 21
  ) {
    menuNameIdx = menuNameIdx !== -1 ? menuNameIdx : HEADERLESS_MENU_NAME_IDX;
    quantityIdx = quantityIdx !== -1 ? quantityIdx : HEADERLESS_QTY_IDX;
    revenueIdx = revenueIdx !== -1 ? revenueIdx : HEADERLESS_REVENUE_IDX;
    dateIdx = dateIdx !== -1 ? dateIdx : HEADERLESS_DATE_IDX;
    isRefundIdx = isRefundIdx !== -1 ? isRefundIdx : HEADERLESS_IS_REFUND_IDX;
    refundReasonIdx =
      refundReasonIdx !== -1 ? refundReasonIdx : HEADERLESS_REFUND_REASON_IDX;
    paymentMethodIdx =
      paymentMethodIdx !== -1
        ? paymentMethodIdx
        : HEADERLESS_PAYMENT_METHOD_IDX;
    salesChannelIdx =
      salesChannelIdx !== -1
        ? salesChannelIdx
        : HEADERLESS_SALES_CHANNEL_IDX;
    hourIdx = hourIdx !== -1 ? hourIdx : HEADERLESS_HOUR_IDX;
  }

  const missingColumns: UploadDetail[] = [];

  if (menuNameIdx === -1 && menuCodeIdx === -1) {
    missingColumns.push({
      field: 'header',
      message: 'Kolom nama menu atau kode menu tidak ditemukan.',
    });
  }
  if (quantityIdx === -1) {
    missingColumns.push({
      field: 'header',
      message: 'Kolom jumlah/quantity tidak ditemukan.',
    });
  }
  if (revenueIdx === -1) {
    missingColumns.push({
      field: 'header',
      message: 'Kolom pendapatan/revenue tidak ditemukan.',
    });
  }

  if (missingColumns.length > 0) {
    throw new UploadServiceError(
      'VALIDATION_ERROR',
      'Struktur kolom file CSV/XLSX tidak sesuai format laporan APOS.',
      422,
      missingColumns,
    );
  }

  // 4. Ambil seluruh master menus SEKALI di awal fungsi ke Map<string, MenuRecord>
  const { data: menuRecords, error: menusError } = await supabase
    .from('menus')
    .select('id, code, name, is_active');

  if (menusError || !menuRecords) {
    console.error('[processSalesUpload] Menus fetch error:', menusError);
    throw new UploadServiceError(
      'INTERNAL_ERROR',
      'Gagal memuat master menu untuk validasi data penjualan.',
      500,
    );
  }

  const menuByCode = new Map<string, MenuRecord>();
  const menuByName = new Map<string, MenuRecord>();

  for (const menu of menuRecords) {
    if (menu.code) {
      menuByCode.set(menu.code.trim().toLowerCase(), menu);
    }
    if (menu.name) {
      menuByName.set(menu.name.trim().toLowerCase(), menu);
    }
  }

  // 5. Parse & validasi seluruh baris di memory tanpa query DB di dalam loop
  const rowErrors: UploadDetail[] = [];
  const parsedEntries: ParsedPendingSaleRow[] = [];
  const pendingNewMenus = new Map<
    string,
    Database['public']['Tables']['menus']['Insert']
  >();
  let invalidRowCount = 0;

  for (let i = 0; i < dataRows.length; i += 1) {
    const row = dataRows[i];
    const rowNumber = hasHeader ? i + 2 : i + 1;
    const rowField = `row_${rowNumber}`;

    const rawCode = menuCodeIdx !== -1 ? (row[menuCodeIdx] ?? '').trim() : '';
    const rawName = menuNameIdx !== -1 ? (row[menuNameIdx] ?? '').trim() : '';
    const rawQty = (row[quantityIdx] ?? '').trim();

    const primaryRevenue = (row[revenueIdx] ?? '').trim();
    const fallbackSubtotal =
      !hasHeader && maxRowLength > HEADERLESS_SUBTOTAL_IDX
        ? (row[HEADERLESS_SUBTOTAL_IDX] ?? '').trim()
        : '';
    const rawRevenue =
      !isIgnorableCell(primaryRevenue) || isIgnorableCell(fallbackSubtotal)
        ? primaryRevenue
        : fallbackSubtotal;

    const rawDate = dateIdx !== -1 ? (row[dateIdx] ?? '').trim() : '';
    const rawIsRefund = isRefundIdx !== -1 ? (row[isRefundIdx] ?? '').trim() : '';
    const rawEventType =
      eventTypeIdx !== -1 ? (row[eventTypeIdx] ?? '').trim().toLowerCase() : '';
    const rawRefundReason =
      refundReasonIdx !== -1 ? (row[refundReasonIdx] ?? '') : '';
    const rawPaymentMethod =
      paymentMethodIdx !== -1 ? (row[paymentMethodIdx] ?? '') : '';
    const rawSalesChannel =
      salesChannelIdx !== -1 ? (row[salesChannelIdx] ?? '') : '';
    const rawHour = hourIdx !== -1 ? (row[hourIdx] ?? '') : '';
    const rawTime = timeIdx !== -1 ? (row[timeIdx] ?? '') : '';
    const rawDatetime =
      (datetimeIdx !== -1 ? (row[datetimeIdx] ?? '') : '') || rawDate;

    if (isIgnorableMenuName(rawName) && isIgnorableCell(rawCode)) {
      continue;
    }

    if (isIgnorableCell(rawQty) || isIgnorableCell(rawRevenue)) {
      continue;
    }

    const parsedRefundMenu = parseRefundMenuValue(rawName);
    const menuNameForMatch = parsedRefundMenu.menuName;

    if (isIgnorableMenuName(menuNameForMatch) && isIgnorableCell(rawCode)) {
      continue;
    }

    const normalizedNameKey = menuNameForMatch.trim().toLowerCase();
    let matchedMenu: MenuRecord | undefined;
    if (rawCode) {
      matchedMenu = menuByCode.get(rawCode.trim().toLowerCase());
    }
    if (!matchedMenu && normalizedNameKey) {
      matchedMenu = menuByName.get(normalizedNameKey);
    }

    if (!matchedMenu && !normalizedNameKey) {
      invalidRowCount += 1;
      rowErrors.push({
        field: rowField,
        message: `Baris ${rowNumber}: Menu "${menuNameForMatch || rawCode || '-'}" tidak ditemukan di master menu.`,
      });
      continue;
    }

    const parsedQuantity = parseNumericValue(rawQty);
    if (!Number.isInteger(parsedQuantity) || parsedQuantity === 0) {
      invalidRowCount += 1;
      rowErrors.push({
        field: rowField,
        message: `Baris ${rowNumber}: Jumlah porsi (${rawQty || '-'}) harus bilangan bulat bukan nol.`,
      });
      continue;
    }

    const isRefund =
      parsedRefundMenu.isRefund ||
      parsedQuantity < 0 ||
      isTruthyRefundFlag(rawIsRefund) ||
      rawEventType === 'refund';

    const parsedRevenue = parseNumericValue(rawRevenue);
    if (!Number.isFinite(parsedRevenue) || (!isRefund && parsedRevenue < 0)) {
      invalidRowCount += 1;
      rowErrors.push({
        field: rowField,
        message: `Baris ${rowNumber}: Pendapatan (${rawRevenue || '-'}) tidak valid.`,
      });
      continue;
    }

    const saleDate = rawDate ? extractIsoDate(rawDate) : reportDate;
    if (!isValidIsoDate(saleDate)) {
      invalidRowCount += 1;
      rowErrors.push({
        field: rowField,
        message: `Baris ${rowNumber}: Format tanggal (${rawDate || saleDate}) tidak valid (gunakan YYYY-MM-DD, DD-MM-YYYY, atau DD/MM/YYYY).`,
      });
      continue;
    }

    const status: 'sale' | 'refund' = isRefund ? 'refund' : 'sale';
    const quantity = Math.abs(parsedQuantity);
    const revenue = Math.abs(parsedRevenue);
    const refundReason = isRefund
      ? parsedRefundMenu.refundReason ?? parseRefundReason(rawRefundReason)
      : null;
    const paymentMethod = extractOptionalText(
      rawPaymentMethod,
      'Tidak Diketahui',
    );
    const salesChannel = extractOptionalText(
      rawSalesChannel,
      'Tidak Diketahui',
    );
    const visitHour = extractVisitHour(rawHour, rawTime, rawDatetime);

    let pendingMenuKey: string | undefined;
    if (!matchedMenu) {
      const candidateCode = createMenuCode(menuNameForMatch);
      const existingByGeneratedCode = menuByCode.get(
        candidateCode.trim().toLowerCase(),
      );
      if (existingByGeneratedCode) {
        matchedMenu = existingByGeneratedCode;
      } else {
        pendingMenuKey = normalizedNameKey;
        if (!pendingNewMenus.has(pendingMenuKey)) {
          pendingNewMenus.set(pendingMenuKey, {
            code: candidateCode,
            name: menuNameForMatch.trim(),
            category: mapCategoryForDatabase(menuNameForMatch),
            price: 0,
            is_active: true,
          });
        }
      }
    }

    parsedEntries.push({
      matchedMenu,
      pendingMenuKey,
      sale_date: saleDate,
      quantity,
      revenue,
      status,
      refund_reason: refundReason,
      payment_method: paymentMethod,
      sales_channel: salesChannel,
      visit_hour: visitHour,
    });
  }

  // 6. Jangan membuat batch jika tidak ada baris valid.
  if (parsedEntries.length === 0) {
    throw new UploadServiceError(
      'VALIDATION_ERROR',
      'Seluruh baris pada file laporan APOS gagal divalidasi.',
      422,
      rowErrors.slice(0, 50),
    );
  }

  // 7. Satu kali bulk insert untuk menu baru yang belum ada di Map
  if (pendingNewMenus.size > 0) {
    const newMenuPayloads = Array.from(pendingNewMenus.values());
    const { data: insertedMenus, error: menuBulkInsertError } = await supabase
      .from('menus')
      .insert(newMenuPayloads)
      .select('id, code, name, is_active');

    if (menuBulkInsertError || !insertedMenus) {
      console.error(
        '[processSalesUpload] Bulk menu insert error:',
        menuBulkInsertError,
      );
      throw new UploadServiceError(
        'INTERNAL_ERROR',
        `Gagal menambahkan menu baru ke master menu: ${menuBulkInsertError?.message ?? 'Unknown error'}`,
        500,
      );
    }

    for (const inserted of insertedMenus as MenuRecord[]) {
      if (inserted.code) {
        menuByCode.set(inserted.code.trim().toLowerCase(), inserted);
      }
      if (inserted.name) {
        menuByName.set(inserted.name.trim().toLowerCase(), inserted);
      }
    }
  }

  // 8. Agregasi quantity dan revenue di memory per (sale_date, menu_id, status, payment_method, sales_channel, visit_hour)
  // 8. Agregasi quantity dan revenue di memory sesuai breakdown kolom daily_sales
  const aggregatedSales = new Map<string, ValidatedSaleRow>();

  for (const entry of parsedEntries) {
    const resolvedMenu =
      entry.matchedMenu ??
      (entry.pendingMenuKey
        ? menuByName.get(entry.pendingMenuKey)
        : undefined);

    if (!resolvedMenu) {
      continue;
    }

    const normalizedReason = entry.refund_reason ?? '';
    const key = [
      entry.sale_date,
      resolvedMenu.id,
      entry.status,
      normalizedReason,
      entry.payment_method,
      entry.sales_channel,
      String(entry.visit_hour),
    ].join('::');

    const existing = aggregatedSales.get(key);

    if (existing) {
      existing.quantity += entry.quantity;
      existing.revenue += entry.revenue;
      if (entry.status === 'refund' && entry.refund_reason) {
        if (!existing.refund_reason) {
          existing.refund_reason = entry.refund_reason;
        } else if (
          !existing.refund_reason.split('; ').includes(entry.refund_reason)
        ) {
          existing.refund_reason = `${existing.refund_reason}; ${entry.refund_reason}`;
        }
      }
    } else {
      aggregatedSales.set(key, {
        menu_id: resolvedMenu.id,
        sale_date: entry.sale_date,
        quantity: entry.quantity,
        revenue: entry.revenue,
        status: entry.status,
        refund_reason: entry.refund_reason,
        payment_method: entry.payment_method,
        sales_channel: entry.sales_channel,
        visit_hour: entry.visit_hour,
      });
    }
  }

  const validRows = Array.from(aggregatedSales.values());

  if (validRows.length === 0) {
    throw new UploadServiceError(
      'VALIDATION_ERROR',
      'Seluruh baris pada file laporan APOS gagal divalidasi.',
      422,
      rowErrors.slice(0, 50),
    );
  }

  // 9. Bersihkan record upload_batches lama yang berstatus failed (jika ada) agar upload ulang tidak bentrok
  if (failedBatchIds.length > 0) {
    const { error: cleanupError } = await supabase
      .from('upload_batches')
      .delete()
      .in('id', failedBatchIds);

    if (cleanupError) {
      console.warn('[processSalesUpload] Failed batch cleanup warning:', cleanupError);
    }
  }

const batchPayload: Database['public']['Tables']['upload_batches']['Insert'] = {
    uploaded_by: userId,
    file_name: file.name,
    file_hash: fileHash,
    format,
    validation_status: invalidRowCount === 0 ? 'valid' : 'partial',
    validation_message:
      invalidRowCount > 0
        ? `${invalidRowCount} baris gagal divalidasi (tanggal laporan: ${reportDate}).`
        : null,
    total_rows: totalRows,
    error_rows: invalidRowCount,
  };

  const { data: createdBatch, error: batchInsertError } = await supabase
    .from('upload_batches')
    .insert(batchPayload)
    .select('*')
    .single();

  if (batchInsertError || !createdBatch) {
    console.error('[processSalesUpload] Batch insert error:', batchInsertError);
    throw new UploadServiceError(
      'INTERNAL_ERROR',
      batchInsertError?.message
        ? `Gagal menyimpan batch unggahan data penjualan: ${batchInsertError.message}`
        : 'Gagal menyimpan batch unggahan data penjualan.',
      500,
    );
  }

const salesInsertPayload: Database['public']['Tables']['daily_sales']['Insert'][] =
    validRows.map((item) => ({
      upload_id: createdBatch.id,
      menu_id: item.menu_id,
      sale_date: item.sale_date,
      quantity: item.quantity,
      revenue: item.revenue,
      status: item.status,
      refund_reason: item.refund_reason,
      payment_method: item.payment_method,
      sales_channel: item.sales_channel,
      visit_hour:
        Number.isInteger(item.visit_hour) &&
        item.visit_hour >= 0 &&
        item.visit_hour <= 23
          ? item.visit_hour
          : null,
    }));

  const { error: salesInsertError } = await supabase
    .from('daily_sales')
    .insert(salesInsertPayload);

  if (salesInsertError) {
    console.error('[processSalesUpload] Sales insert error:', salesInsertError);
    await supabase
      .from('upload_batches')
      .update({ validation_status: 'failed' })
      .eq('id', createdBatch.id);

    throw new UploadServiceError(
      'INTERNAL_ERROR',
      salesInsertError.message
        ? `Gagal menyimpan detail transaksi penjualan: ${salesInsertError.message}`
        : 'Gagal menyimpan detail transaksi penjualan.',
      500,
    );
  }

  const uploadedMaxSaleDate = validRows.reduce(
    (latest, item) => (item.sale_date > latest ? item.sale_date : latest),
    validRows[0]?.sale_date ?? reportDate,
  );

  // Gunakan tanggal penjualan aktual paling baru di seluruh database (bukan hanya file yang baru di-upload)
  // agar upload data bulan/minggu lama tidak menimpa forecast terbaru dengan tanggal di masa lalu.
  const { data: latestDbSale } = await supabase
    .from('daily_sales')
    .select('sale_date')
    .eq('status', 'sale')
    .order('sale_date', { ascending: false })
    .limit(1)
    .maybeSingle();

  const dbMaxSaleDate = latestDbSale?.sale_date?.slice(0, 10) ?? '';
  const maxSaleDate =
    dbMaxSaleDate && dbMaxSaleDate > uploadedMaxSaleDate
      ? dbMaxSaleDate
      : uploadedMaxSaleDate;

  const [y, m, d] = maxSaleDate.split('-').map(Number);
  const nextUtc = new Date(Date.UTC(y, m - 1, d + 1));
  const targetForecastDate = nextUtc.toISOString().slice(0, 10);

  try {
    await runDailyProcessing(targetForecastDate, true);
  } catch (cronError) {
    console.warn(
      '[processSalesUpload] Auto runDailyProcessing warning:',
      cronError,
    );
  }

  return {
    ...createdBatch,
    uploadedBy: createdBatch.uploaded_by ?? 'Pengguna Terhapus',
    processed_rows: validRows.length,
    errors: rowErrors,
  } as unknown as SalesUploadResult;
}