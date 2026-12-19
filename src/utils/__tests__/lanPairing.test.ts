import { describe, it, expect } from 'vitest';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { pairingText, parsePairing } from '@/services/lanPairing';

const pair = { ip: '192.168.43.215:65535', code: 'ABCDEFGHJKLMNPQR2345' };
describe('局域网扫码配对', () => {
  it('电脑生成的二维码能用手机端解码器还原，不携带其他字段', () => {
    const text = pairingText({
      ...pair,
      ...{ mode: 'pc', tasks: ['private'] },
    });
    const matrix = QRCode.create(text, { errorCorrectionLevel: 'M' }).modules;
    const width = (matrix.size + 8) * 6;
    const pixels = new Uint8ClampedArray(width * width * 4).fill(255);
    for (let i = 0; i < width * width; i++) {
      const x = Math.floor((i % width) / 6) - 4;
      const y = Math.floor(i / width / 6) - 4;
      if (
        x >= 0 &&
        y >= 0 &&
        x < matrix.size &&
        y < matrix.size &&
        matrix.get(y, x)
      )
        pixels.fill(0, i * 4, i * 4 + 3);
    }
    const decoded = jsQR(pixels, width, width);
    expect(parsePairing(decoded!.data)).toEqual(pair);
  });
  it('不接受网页、外网地址、未知协议、错误配对码或附带的覆盖指令', () => {
    const text = pairingText(pair);
    for (const raw of [
      'https://example.org/',
      text.replace('192.168.43.215', '8.8.8.8'),
      text.replace('65535', '65536'),
      text.replace(':1:', ':2:'),
      text.replace('ABC', 'ABC@'),
      text.slice(0, -1),
      text + ':pc',
      text + '\n',
      text.replace('65535', '65535/path'),
    ])
      expect(parsePairing(raw)).toBeNull();
  });
});
