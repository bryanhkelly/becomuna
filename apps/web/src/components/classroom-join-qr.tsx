import { QRCodePanel, type QRCodeState } from '@becomuna/brentwood';
import qrcode from 'qrcode-generator';
import { useMemo } from 'react';
import { classroomJoinUrl } from '../lib/classroom-code.js';

/** Encode the join secret locally as a PNG for Brentwood QR surfaces. No QR
 * service, fetch, or persistent cache. Dark-on-light modules are the QR
 * encoding itself, not application styling. */
export function useClassroomJoinQr(code: string | undefined): QRCodeState {
  return useMemo<QRCodeState>(() => {
    if (!code) return { kind: 'idle' };
    try {
      const qr = qrcode(0, 'M');
      qr.addData(classroomJoinUrl(window.location.origin, code), 'Byte');
      qr.make();
      const count = qr.getModuleCount();
      const scale = 6;
      const quiet = 4;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = (count + quiet * 2) * scale;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas unavailable');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = '#000';
      for (let row = 0; row < count; row += 1) {
        for (let col = 0; col < count; col += 1) {
          if (qr.isDark(row, col)) {
            context.fillRect(
              (col + quiet) * scale,
              (row + quiet) * scale,
              scale,
              scale,
            );
          }
        }
      }
      return { kind: 'ready', imageSrc: canvas.toDataURL('image/png') };
    } catch {
      return {
        kind: 'failed',
        detail: 'QR encoding unavailable. Enter the classroom code manually.',
      };
    }
  }, [code]);
}

export function ClassroomJoinQr({ code }: { code: string }) {
  const state = useClassroomJoinQr(code);
  return (
    <QRCodePanel
      title="Classroom join link"
      state={state}
      downloadName="classroom-join-qr.png"
    />
  );
}
