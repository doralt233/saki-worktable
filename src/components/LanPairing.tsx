import { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, ScanLine } from 'lucide-react';
import { pairingText, parsePairing, type Pairing } from '@/services/lanPairing';
import { GlassDialog } from './GlassDialog';

export function PairingQR({ ip, code }: Pairing) {
  const [image, setImage] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    import('qrcode')
      .then(({ default: qr }) =>
        qr.toDataURL(pairingText({ ip, code }), {
          errorCorrectionLevel: 'M',
          margin: 4,
          scale: 8,
        }),
      )
      .then((src) => {
        if (active) setImage(src);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [ip, code]);
  return (
    <div className="flex flex-wrap items-center gap-4">
      {image && (
        <img
          alt="本次局域网配对二维码"
          className="rounded-xl w-56 max-w-full"
          src={image}
          draggable={false}
        />
      )}
      <div className="flex-1 min-w-0 space-y-2">
        <p className="font-semibold">
          {failed
            ? '二维码生成失败，请手动配对'
            : '用手机打开「设置 → 局域网直连 → 扫码配对」'}
        </p>
        <p className="text-xs opacity-80">
          仅限本次直连使用，请勿分享二维码或配对码。
        </p>
        <p>手动配对码</p>
        <strong className="select-all font-mono break-all text-base">
          {code.match(/.{4}/g)?.join(' ')}
        </strong>
      </div>
    </div>
  );
}

const invalid = '没有识别到有效的配对码，请对准电脑「局域网直连」中的二维码。';

function Scanner({
  onPair,
  close,
}: {
  onPair: (pair: Pairing) => void;
  close: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  const [hint, setHint] = useState('正在启动相机…');
  const finished = useRef(false);
  const onResult = useRef(onPair);
  onResult.current = onPair;
  const fromFile = useRef<(image: File) => void>();
  useEffect(() => {
    let disposed = false;
    let stream: MediaStream | undefined;
    let timer: number | undefined;
    const player = video.current!;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const decoder = import('jsqr').then((m) => m.default).catch(() => null);
    const stopCamera = () => {
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      stream = undefined;
      player.srcObject = null;
    };
    let cameraActive = true;
    const fail = (message: string) => {
      cameraActive = false;
      stopCamera();
      if (!disposed) setError(message);
    };
    const read = async (
      source: CanvasImageSource,
      width: number,
      height: number,
      max: number,
    ) => {
      const decode = await decoder;
      if (disposed || finished.current) return false;
      if (!ctx || !decode) throw Error('decoder');
      const scale = Math.min(1, max / Math.max(width, height));
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const result = decode(pixels.data, pixels.width, pixels.height, {
        inversionAttempts: 'dontInvert',
      });
      if (!result) return false;
      const pair = parsePairing(result.data);
      if (!pair) {
        setHint(invalid);
        return false;
      }
      finished.current = true;
      cameraActive = false;
      stopCamera();
      onResult.current(pair);
      return true;
    };
    const frame = async () => {
      if (disposed || !cameraActive) return;
      try {
        if (player.readyState >= 2 && player.videoWidth && player.videoHeight) {
          if (await read(player, player.videoWidth, player.videoHeight, 800))
            return;
        }
        if (!disposed && cameraActive) timer = window.setTimeout(frame, 220);
      } catch {
        fail('无法识别相机画面，请选择图片或手动配对。');
      }
    };
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia)
        return fail('此设备无法调用相机，请从相册选图或手动配对。');
      try {
        const capture = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        });
        if (disposed || !cameraActive || document.hidden) {
          capture.getTracks().forEach((t) => t.stop());
          if (!disposed && cameraActive) fail('相机已暂停，点击重新扫码。');
          return;
        }
        stream = capture;
        player.srcObject = capture;
        await player.play();
        if (disposed || !cameraActive) return;
        setHint('将电脑上的二维码完整放入画面');
        void frame();
      } catch (e) {
        if (!disposed && cameraActive)
          fail(
            (e as Error).name === 'NotAllowedError'
              ? '相机权限未开启。可在系统设置中允许使用相机，或直接从相册选图。'
              : '相机不可用，请关闭其他占用相机的应用后重试。',
          );
      }
    };
    const pause = () => {
      if (document.hidden && cameraActive && stream)
        fail('相机已暂停，点击重新扫码。');
    };
    fromFile.current = async (image) => {
      cameraActive = false;
      stopCamera();
      const src = URL.createObjectURL(image);
      try {
        const photo = new Image();
        photo.src = src;
        await photo.decode();
        if (
          !disposed &&
          !(await read(photo, photo.naturalWidth, photo.naturalHeight, 1600))
        )
          fail(invalid);
      } catch {
        fail('无法读取图片，请换一张清晰的二维码图片。');
      } finally {
        URL.revokeObjectURL(src);
      }
    };
    document.addEventListener('visibilitychange', pause);
    // Schedule once after mount so a development-mode remount cannot request the camera twice.
    timer = window.setTimeout(start, 0);
    return () => {
      disposed = true;
      fromFile.current = undefined;
      document.removeEventListener('visibilitychange', pause);
      stopCamera();
    };
  }, [attempt]);
  return (
    <GlassDialog open title="扫码配对" onClose={close}>
      <div className="space-y-3">
        <div className="relative overflow-hidden rounded-2xl bg-black">
          <video
            ref={video}
            muted
            playsInline
            className={error ? 'hidden' : 'w-full max-h-[50vh] object-contain'}
          />
        </div>
        <p role="status" className="text-sm">
          {error || hint}
        </p>
        <p className="text-xs opacity-80">
          仅扫描自己电脑上的配对码。扫码成功后自动连接，画面只在手机上识别。
        </p>
        <div className="flex flex-wrap gap-2">
          {error && (
            <button
              type="button"
              onClick={() => {
                setError('');
                setHint('正在启动相机…');
                setAttempt((v) => v + 1);
              }}
              className="glass-pill px-3 py-2 inline-flex items-center gap-1"
            >
              <Camera size={16} />
              重新扫码
            </button>
          )}
          <button
            type="button"
            className="glass-pill px-3 py-2 inline-flex items-center gap-1"
            onClick={() => file.current?.click()}
          >
            <ImagePlus size={16} />
            从相册选图
          </button>
          <input
            type="file"
            accept="image/*"
            ref={file}
            hidden
            onChange={(e) => {
              const image = e.target.files?.[0];
              e.target.value = '';
              if (image) fromFile.current?.(image);
            }}
          />
          <button
            type="button"
            className="glass-pill px-3 py-2"
            onClick={close}
          >
            取消
          </button>
        </div>
      </div>
    </GlassDialog>
  );
}

export function ScanPairing({
  busy,
  connect,
}: {
  busy: boolean;
  connect: (ip: string, code: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        disabled={busy}
        className="w-full inline-flex justify-center items-center gap-2 rounded-xl bg-blue-600 text-white px-4 py-3 font-semibold disabled:opacity-50"
        onClick={() => setOpen(true)}
      >
        <ScanLine size={18} />
        扫码配对
      </button>
      {open && (
        <Scanner
          close={() => setOpen(false)}
          onPair={({ ip, code }) => {
            setOpen(false);
            connect(ip, code);
          }}
        />
      )}
    </>
  );
}
