import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBytes, detectEncoding } from '../../src/core/encoding';
import { loadCsvBytes } from '../../src/core/load';

const bytesOf = (f: string) => new Uint8Array(readFileSync(new URL(`../../examples/${f}`, import.meta.url)));
const utf8 = (s: string) => new TextEncoder().encode(s);
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};
function utf16(s: string, le: boolean, bom: boolean): Uint8Array {
  const out = new Uint8Array((bom ? 2 : 0) + s.length * 2);
  let o = 0;
  if (bom) {
    out[0] = le ? 0xff : 0xfe;
    out[1] = le ? 0xfe : 0xff;
    o = 2;
  }
  for (let i = 0; i < s.length; i++, o += 2) {
    const c = s.charCodeAt(i);
    out[o + (le ? 0 : 1)] = c & 0xff;
    out[o + (le ? 1 : 0)] = c >> 8;
  }
  return out;
}

describe('encoding detection', () => {
  it('plain ASCII -> utf-8', () => {
    expect(detectEncoding(utf8('a,b\n1,2\n')).encoding).toBe('utf-8');
  });

  it('UTF-8 with BOM: detected, BOM stripped from first header', () => {
    const bytes = concat(new Uint8Array([0xef, 0xbb, 0xbf]), utf8('名字,city\n张三,Zürich\n'));
    const g = detectEncoding(bytes);
    expect(g).toMatchObject({ encoding: 'utf-8', bomLength: 3, confidence: 'bom' });
    const r = loadCsvBytes(bytes);
    expect(r.table.headers).toEqual(['名字', 'city']);
    expect(r.table.headers[0].charCodeAt(0)).not.toBe(0xfeff);
    expect(r.table.rows).toEqual([['张三', 'Zürich']]);
  });

  it('UTF-8 without BOM containing multibyte characters', () => {
    expect(detectEncoding(utf8('name\nJosé\n東京\n')).encoding).toBe('utf-8');
  });

  it('UTF-16 LE and BE with BOM', () => {
    const text = 'a\tb\nÄ\t日本\n';
    for (const le of [true, false]) {
      const bytes = utf16(text, le, true);
      const g = detectEncoding(bytes);
      expect(g.encoding).toBe(le ? 'utf-16le' : 'utf-16be');
      const r = loadCsvBytes(bytes);
      expect(r.delimiter).toBe('\t');
      expect(r.table.headers).toEqual(['a', 'b']);
      expect(r.table.rows).toEqual([['Ä', '日本']]);
    }
  });

  it('UTF-16 LE without BOM is recognised from NUL pattern', () => {
    const g = detectEncoding(utf16('id,name\n1,Ada\n2,Grace\n', true, false));
    expect(g.encoding).toBe('utf-16le');
  });

  it('example utf16le-bom.txt (Excel "Unicode text")', () => {
    const r = loadCsvBytes(bytesOf('utf16le-bom.txt'));
    expect(r.encoding).toBe('utf-16le');
    expect(r.delimiter).toBe('\t');
    expect(r.table.headers).toEqual(['名前', 'city', 'score']);
    expect(r.table.rows[1]).toEqual(['José Álvarez', 'Madrid', '92']);
  });

  it('GBK bytes (中文) are detected as GB18030 and decoded', () => {
    // "编号,姓名\n1,张三\n" in GBK
    const gbk = new Uint8Array([0xb1, 0xe0, 0xba, 0xc5, 0x2c, 0xd0, 0xd5, 0xc3, 0xfb, 0x0a, 0x31, 0x2c, 0xd5, 0xc5, 0xc8, 0xfd, 0x0a]);
    const g = detectEncoding(gbk);
    expect(g.encoding).toBe('gb18030');
    const r = loadCsvBytes(gbk);
    expect(r.table.headers).toEqual(['编号', '姓名']);
    expect(r.table.rows).toEqual([['1', '张三']]);
    expect(r.replacementChars).toBe(0);
  });

  it('example gbk-chinese.csv', () => {
    const r = loadCsvBytes(bytesOf('gbk-chinese.csv'));
    expect(r.encoding).toBe('gb18030');
    expect(r.table.headers).toEqual(['编号', '姓名', '城市', '手机号', '备注']);
    expect(r.table.rows[0]).toEqual(['1', '张三', '北京', '13800000001', 'VIP客户']);
    expect(r.table.rows[6][4]).toBe('“引号”与，全角逗号');
    expect(r.replacementChars).toBe(0);
  });

  it('Windows-1252 Western text', () => {
    const r = loadCsvBytes(bytesOf('latin1-windows1252.csv'));
    expect(r.encoding).toBe('windows-1252');
    expect(r.table.rows[0]).toEqual(['José', 'São Paulo', 'café crème']);
    expect(r.table.rows[2][2]).toBe('€ 12 – déjà vu');
  });

  it('Latin-1 text that happens to be valid GBK still resolves to windows-1252', () => {
    // "Müller,Göteborg" : every high byte is isolated between ASCII letters
    const bytes = new Uint8Array(
      [...'name,city\nM']
        .map((c) => c.charCodeAt(0))
        .concat(
          [0xfc],
          [...'ller,G'].map((c) => c.charCodeAt(0)),
          [0xf6],
          [...'teborg\n'].map((c) => c.charCodeAt(0)),
        ),
    );
    expect(detectEncoding(bytes).encoding).toBe('windows-1252');
    expect(loadCsvBytes(bytes).table.rows[0]).toEqual(['Müller', 'Göteborg']);
  });

  it('user override of encoding is honoured', () => {
    const bytes = bytesOf('gbk-chinese.csv');
    const r = loadCsvBytes(bytes, { encoding: 'windows-1252' });
    expect(r.encoding).toBe('windows-1252');
    expect(r.encodingOverridden).toBe(true);
    expect(r.table.headers[1]).not.toBe('姓名'); // mojibake, but no crash
  });

  it('invalid bytes never throw: they become U+FFFD and are counted', () => {
    const bytes = concat(utf8('a,b\n'), new Uint8Array([0x31, 0x2c, 0xff, 0xfe, 0xfd, 0x0a]));
    const r = loadCsvBytes(bytes, { encoding: 'utf-8' });
    expect(r.replacementChars).toBe(3);
    expect(r.table.rows[0][0]).toBe('1');
    expect(r.table.rows[0][1]).toContain('\uFFFD');
  });

  it('auto-detect on garbage bytes falls back gracefully', () => {
    const bytes = new Uint8Array(2000);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 7919) % 256;
    expect(() => loadCsvBytes(bytes)).not.toThrow();
  });

  it('chunked decoding does not break multi-byte characters across chunk boundaries', () => {
    const text = '名,值\n' + '张三,数据\n'.repeat(1000);
    const bytes = utf8(text);
    const r = decodeBytes(bytes, 'utf-8', { chunkSize: 7 });
    expect(r.text).toBe(text);
    expect(r.replacementChars).toBe(0);
    const gb = bytesOf('gbk-chinese.csv');
    expect(decodeBytes(gb, 'gb18030', { chunkSize: 3 }).text).toBe(new TextDecoder('gb18030').decode(gb));
  });

  it('empty input', () => {
    const r = loadCsvBytes(new Uint8Array(0));
    expect(r.table.rows).toEqual([]);
    expect(r.encoding).toBe('utf-8');
  });
});
