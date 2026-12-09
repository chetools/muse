import { useEffect, useState } from 'react';
import { NativeDialog } from './NativeDialog';
import { generateQrDataUrl } from '../webrtc/qrCodec';

export interface PhoneConnectModalProps {
  open: boolean;
  onClose: () => void;
  peerUrl: string | null;
  peerStatus: string;
  onStartPeerJs: () => void;
}

export function PhoneConnectModal({
  open,
  onClose,
  peerUrl,
  peerStatus,
  onStartPeerJs,
}: PhoneConnectModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState('');

  useEffect(() => {
    if (!open) return;
    onStartPeerJs();
    // Start PeerJS once per modal opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open ]);

  useEffect(() => {
    let cancelled = false;
    if (peerUrl) {
      generateQrDataUrl(peerUrl)
        .then((url) => {
          if (!cancelled) setQrDataUrl(url);
        })
        .catch(() => {
          if (!cancelled) setQrDataUrl('');
        });
    } else {
      setQrDataUrl('');
    }
    return () => {
      cancelled = true;
    };
  }, [peerUrl]);

  if (!open) return null;

  return (
    <NativeDialog open={open} onClose={onClose} title="Connect Phone Camera">
      <div className="flex flex-col items-center gap-3">
        <p className="text-center text-sm text-[var(--text-secondary)]">
          Scan this QR code with your phone to open and connect the camera page. Status:{' '}
          {peerStatus}
        </p>
        {peerUrl && qrDataUrl ? (
          <img
            src={qrDataUrl}
            alt="QR code for phone camera link"
            data-testid="phone-qr-code"
            className="h-64 w-64 rounded-lg bg-white p-2"
          />
        ) : (
          <p className="text-sm text-[var(--text-secondary)]">
            Creating pairing link…
          </p>
        )}
        {peerUrl && (
          <div className="flex w-full flex-col gap-1">
            <label htmlFor="phone-connect-url" className="text-sm font-medium">
              Phone link
            </label>
            <input
              id="phone-connect-url"
              type="text"
              readOnly
              value={peerUrl}
              onFocus={(event) => event.target.select()}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-2 text-xs"
            />
          </div>
        )}
      </div>
    </NativeDialog>
  );
}
