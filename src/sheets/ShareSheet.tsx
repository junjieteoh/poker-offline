import { useEffect, useState } from 'react'
import { Check, Copy, LoaderCircle, Share2 } from 'lucide-react'
import QRCode from 'qrcode'
import type { RoomState } from '../../shared/types'
import { Sheet } from '../components/Sheet'
import { InlineError } from '../components/form'

export function ShareSheet({ state, onClose }: { state: RoomState; onClose: () => void }) {
  const url = `${location.origin}/room/${state.code}`
  const [qr, setQr] = useState('')
  const [copied, setCopied] = useState(false)
  const [shareError, setShareError] = useState('')
  useEffect(() => {
    void QRCode.toDataURL(url, { width: 280, margin: 1, color: { dark: '#071c17', light: '#ffffff' } }).then(
      setQr,
    )
  }, [url])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setShareError('')
      setCopied(true)
    } catch {
      setShareError('Copy is unavailable. Share the room code above instead.')
    }
  }
  const share = async () => {
    try {
      if (navigator.share)
        await navigator.share({ title: 'Join my poker table', text: `Join room ${state.code}`, url })
      else await copy()
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError'))
        setShareError('Sharing is unavailable. Use the room code instead.')
    }
  }
  return (
    <Sheet
      title="Invite your friends"
      subtitle={
        state.joinsLocked
          ? 'Joining is locked. The host can reopen it in Table menu.'
          : 'Scan the QR or share the private room link.'
      }
      onClose={onClose}
    >
      <div className="qr-wrap">
        {qr ? <img src={qr} alt={`QR code for room ${state.code}`} /> : <LoaderCircle className="spin" />}
      </div>
      <div className="share-code">
        <span>Room code</span>
        <strong>{state.code}</strong>
      </div>
      {shareError && <InlineError>{shareError}</InlineError>}
      <div className="share-actions">
        <button className="secondary-button" onClick={copy}>
          {copied ? <Check size={18} /> : <Copy size={18} />}
          {copied ? 'Copied' : 'Copy link'}
        </button>
        <button className="primary-button" onClick={share}>
          <Share2 size={18} /> Share
        </button>
      </div>
    </Sheet>
  )
}
